-- Per-engine equity high-water marks and adaptive virtual risk allocation.
create table if not exists public.virtual_portfolio_equity_snapshots (
 id bigint generated always as identity primary key,
 engine_id text not null check(engine_id in ('DERIV','QUANT_1')),
 captured_minute timestamptz not null,
 currency text not null check(currency in ('XOF','EUR','USD')),
 cash_balance numeric(24,8) not null,
 floating_pnl numeric(24,8) not null,
 equity numeric(24,8) not null,
 peak_equity numeric(24,8) not null,
 drawdown_percent numeric(12,6) not null,
 open_risk numeric(24,8) not null,
 open_positions integer not null,
 risk_limit_percent numeric(12,6) not null default 2,
 created_at timestamptz not null default now(),
 unique(engine_id,captured_minute)
);
create index if not exists virtual_portfolio_equity_snapshots_latest on public.virtual_portfolio_equity_snapshots(engine_id,captured_minute desc);
alter table public.virtual_portfolio_equity_snapshots enable row level security;
revoke all on public.virtual_portfolio_equity_snapshots from public,anon,authenticated;
grant select,insert,update on public.virtual_portfolio_equity_snapshots to service_role;

create or replace function public.record_virtual_portfolio_equity_snapshot(p_engine_id text)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare
 p public.virtual_portfolios%rowtype;
 floating numeric:=0; open_risk numeric:=0; open_count integer:=0;
 cash numeric; equity_value numeric; previous_peak numeric:=0; peak numeric; dd numeric;
 risk_limit numeric:=2; settings_json jsonb:='{}'::jsonb; minute_at timestamptz:=date_trunc('minute',now());
begin
 if p_engine_id not in ('DERIV','QUANT_1') then raise exception 'Moteur invalide'; end if;
 select * into p from public.virtual_portfolios where engine_id=p_engine_id;
 if not found then return null; end if;
 select coalesce(sum(floating_pnl),0),coalesce(sum(risk_budget),0),count(*)
 into floating,open_risk,open_count from public.virtual_positions where engine_id=p_engine_id and status='OPEN';
 select coalesce(settings,'{}'::jsonb) into settings_json from public.autonomous_engine_state where engine_id=p_engine_id;
 if coalesce(settings_json#>>'{risk,max_aggregate_open_risk_pct}','') ~ '^[0-9]+(\.[0-9]+)?$' then
  risk_limit:=greatest(0.25,least(5.0,(settings_json#>>'{risk,max_aggregate_open_risk_pct}')::numeric));
 end if;
 cash:=p.initial_capital+p.realized_pnl; equity_value:=cash+floating;
 select coalesce(max(peak_equity),equity_value) into previous_peak from public.virtual_portfolio_equity_snapshots where engine_id=p_engine_id;
 peak:=greatest(previous_peak,equity_value);
 dd:=case when peak>0 then greatest(0,(peak-equity_value)/peak*100) else 100 end;
 insert into public.virtual_portfolio_equity_snapshots(engine_id,captured_minute,currency,cash_balance,floating_pnl,equity,peak_equity,drawdown_percent,open_risk,open_positions,risk_limit_percent)
 values(p_engine_id,minute_at,p.currency,cash,floating,equity_value,peak,dd,open_risk,open_count,risk_limit)
 on conflict(engine_id,captured_minute) do update set
  currency=excluded.currency,cash_balance=excluded.cash_balance,floating_pnl=excluded.floating_pnl,
  equity=excluded.equity,
  peak_equity=greatest(public.virtual_portfolio_equity_snapshots.peak_equity,excluded.peak_equity),
  drawdown_percent=case when greatest(public.virtual_portfolio_equity_snapshots.peak_equity,excluded.peak_equity)>0
   then greatest(0,(greatest(public.virtual_portfolio_equity_snapshots.peak_equity,excluded.peak_equity)-excluded.equity)
   /greatest(public.virtual_portfolio_equity_snapshots.peak_equity,excluded.peak_equity)*100) else 100 end,
  open_risk=excluded.open_risk,open_positions=excluded.open_positions,risk_limit_percent=excluded.risk_limit_percent;
 return jsonb_build_object('engine_id',p_engine_id,'currency',p.currency,'cash_balance',cash,'floating_pnl',floating,
  'equity',equity_value,'peak_equity',peak,'drawdown_percent',dd,'open_risk',open_risk,
  'open_positions',open_count,'risk_limit_percent',risk_limit);
end;
$function$;
revoke all on function public.record_virtual_portfolio_equity_snapshot(text) from public,anon,authenticated;
grant execute on function public.record_virtual_portfolio_equity_snapshot(text) to service_role;

alter table public.engine_confirmed_signals drop constraint if exists engine_confirmed_signals_portfolio_status_check;
alter table public.engine_confirmed_signals add constraint engine_confirmed_signals_portfolio_status_check
 check(portfolio_status in ('PENDING','OPENED','SKIPPED_INVALID','SKIPPED_RISK','SKIPPED_DUPLICATE'));

create or replace function public.allocate_confirmed_virtual_signals(p_engine_id text)
returns integer language plpgsql security definer set search_path=''
as $function$
declare
 sig public.engine_confirmed_signals%rowtype;
 port public.virtual_portfolios%rowtype;
 strat public.autonomous_strategies%rowtype;
 cfg jsonb:='{}'::jsonb;
 snap public.virtual_portfolio_equity_snapshots%rowtype;
 eq numeric; floating numeric; open_risk numeric; cap numeric; budget numeric; distance numeric; qty numeric;
 opened integer:=0; open_count integer:=0; max_positions integer:=4;
 base_pct numeric:=0.5; max_total_pct numeric:=2; dd_factor numeric:=1; quality_factor numeric:=0.25;
 dd numeric:=0; pf numeric:=0; expectancy numeric:=0; paper_trades integer:=0; snapshot_age numeric;
begin
 if p_engine_id not in ('DERIV','QUANT_1') then raise exception 'Moteur invalide'; end if;
 select * into port from public.virtual_portfolios where engine_id=p_engine_id for update;
 if not found then raise exception 'Portefeuille introuvable'; end if;
 select coalesce(settings,'{}'::jsonb) into cfg from public.autonomous_engine_state where engine_id=p_engine_id;
 cfg:=coalesce(cfg->'risk','{}'::jsonb);
 if coalesce(cfg->>'max_risk_per_position_pct','') ~ '^[0-9]+(\.[0-9]+)?$' then base_pct:=greatest(0.05,least(1.0,(cfg->>'max_risk_per_position_pct')::numeric)); end if;
 if coalesce(cfg->>'max_aggregate_open_risk_pct','') ~ '^[0-9]+(\.[0-9]+)?$' then max_total_pct:=greatest(base_pct,least(5.0,(cfg->>'max_aggregate_open_risk_pct')::numeric)); end if;
 if coalesce(cfg->>'max_open_positions','') ~ '^[0-9]+$' then max_positions:=greatest(1,least(10,(cfg->>'max_open_positions')::integer)); end if;
 select * into snap from public.virtual_portfolio_equity_snapshots where engine_id=p_engine_id order by captured_minute desc limit 1;
 if not found then return 0; end if;
 snapshot_age:=extract(epoch from(now()-snap.captured_minute))/60;
 if snapshot_age>5 then return 0; end if;
 dd:=greatest(0,coalesce(snap.drawdown_percent,0)); dd_factor:=greatest(0,1-dd/10);
 update public.engine_confirmed_signals set status='EXPIRED'
 where engine_id=p_engine_id and status='CONFIRMED' and portfolio_status='PENDING' and expires_at<=now();
 for sig in select * from public.engine_confirmed_signals
  where engine_id=p_engine_id and status='CONFIRMED' and portfolio_status='PENDING'
   and (expires_at is null or expires_at>now()) order by confirmed_at,id for update skip locked
 loop
  if (sig.side='BUY' and not(sig.stop_loss<sig.entry and sig.take_profit>sig.entry))
   or (sig.side='SELL' and not(sig.stop_loss>sig.entry and sig.take_profit<sig.entry)) then
   update public.engine_confirmed_signals set portfolio_status='SKIPPED_INVALID' where id=sig.id; continue;
  end if;
  if exists(select 1 from public.virtual_positions where engine_id=p_engine_id and symbol=sig.symbol and status='OPEN') then
   update public.engine_confirmed_signals set portfolio_status='SKIPPED_DUPLICATE' where id=sig.id; continue;
  end if;
  select * into strat from public.autonomous_strategies
   where engine_id=p_engine_id and strategy_key=sig.strategy_key and version=sig.strategy_version and status='active' limit 1;
  if not found then update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=sig.id; continue; end if;
  paper_trades:=case when coalesce(strat.paper_metrics->>'trades','') ~ '^[0-9]+$' then (strat.paper_metrics->>'trades')::integer else 0 end;
  pf:=case when coalesce(strat.paper_metrics->>'profitFactor','') ~ '^[0-9]+(\.[0-9]+)?$' then (strat.paper_metrics->>'profitFactor')::numeric else 0 end;
  expectancy:=case when coalesce(strat.paper_metrics->>'expectancyR','') ~ '^-?[0-9]+(\.[0-9]+)?$' then (strat.paper_metrics->>'expectancyR')::numeric else 0 end;
  if paper_trades<30 or pf<1.15 or expectancy<=0
   or coalesce(strat.paper_metrics->>'dataQualityPass','false')<>'true'
   or coalesce(strat.paper_metrics->>'executionModelPass','false')<>'true' then
   update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=sig.id; continue;
  end if;
  quality_factor:=greatest(0.25,least(1.0,least(pf/1.5,expectancy/0.15)));
  select coalesce(sum(floating_pnl),0) into floating from public.virtual_positions where engine_id=p_engine_id and status='OPEN';
  eq:=port.initial_capital+port.realized_pnl+floating;
  select coalesce(sum(risk_budget),0),count(*) into open_risk,open_count
   from public.virtual_positions where engine_id=p_engine_id and status='OPEN';
  if eq<=0 or dd_factor<=0 or open_count>=max_positions then
   update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=sig.id; continue;
  end if;
  cap:=greatest(0,eq*max_total_pct/100-open_risk);
  budget:=least(eq*base_pct/100*quality_factor*dd_factor,cap);
  if budget<=0 then update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=sig.id; continue; end if;
  distance:=abs(sig.entry-sig.stop_loss);
  if distance<=0 then update public.engine_confirmed_signals set portfolio_status='SKIPPED_INVALID' where id=sig.id; continue; end if;
  qty:=budget/distance;
  insert into public.virtual_positions(engine_id,signal_id,symbol,side,entry,stop_loss,take_profit,current_price,quantity,risk_budget,risk_percent,point_value,risk_metadata)
  values(p_engine_id,sig.signal_key,sig.symbol,sig.side,sig.entry,sig.stop_loss,sig.take_profit,sig.entry,qty,budget,budget/eq*100,1,
   jsonb_build_object('sizing_model','engine_adaptive_normalized_virtual_units','risk_base_percent_cap',base_pct,
    'aggregate_risk_cap_percent',max_total_pct,'strategy_quality_factor',quality_factor,'drawdown_factor',dd_factor,
    'drawdown_percent',dd,'snapshot_at',snap.captured_minute,'max_open_positions',max_positions,
    'open_positions_before_allocation',open_count,'point_value_basis','normalized_price_unit',
    'strategy_key',sig.strategy_key,'strategy_version',sig.strategy_version))
  on conflict(engine_id,signal_id) do nothing returning id into sig.portfolio_position_id;
  if sig.portfolio_position_id is null then
   select id into sig.portfolio_position_id from public.virtual_positions where engine_id=p_engine_id and signal_id=sig.signal_key;
  else opened:=opened+1; end if;
  update public.engine_confirmed_signals set portfolio_status='OPENED',portfolio_position_id=sig.portfolio_position_id where id=sig.id;
 end loop;
 return opened;
end;
$function$;
revoke all on function public.allocate_confirmed_virtual_signals(text) from public,anon,authenticated;
grant execute on function public.allocate_confirmed_virtual_signals(text) to service_role;

create or replace function public.get_public_virtual_portfolio(p_engine_id text)
returns jsonb language sql stable security definer set search_path=''
as $function$
 select jsonb_build_object(
  'portfolio',(select jsonb_build_object('engine_id',p.engine_id,'initial_capital',p.initial_capital,'currency',p.currency,
   'realized_pnl',p.realized_pnl,'updated_at',p.updated_at,'equity',coalesce(s.equity,p.initial_capital+p.realized_pnl),
   'peak_equity',coalesce(s.peak_equity,p.initial_capital+p.realized_pnl),'drawdown_percent',coalesce(s.drawdown_percent,0),
   'open_risk',coalesce(s.open_risk,0),'open_positions',coalesce(s.open_positions,0),
   'risk_limit_percent',coalesce(s.risk_limit_percent,2),'snapshot_at',s.captured_minute)
   from public.virtual_portfolios p left join lateral
    (select * from public.virtual_portfolio_equity_snapshots x where x.engine_id=p.engine_id order by x.captured_minute desc limit 1) s on true
   where p.engine_id=p_engine_id limit 1),
  'positions',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'symbol',v.symbol,'side',v.side,'entry',v.entry,
   'stop_loss',v.stop_loss,'take_profit',v.take_profit,'current_price',v.current_price,'floating_pnl',v.floating_pnl,
   'realized_pnl',v.realized_pnl,'exposure_value',abs(v.entry*v.quantity*v.point_value),
   'risk_to_stop',abs(v.entry-v.stop_loss)*v.quantity*v.point_value,'status',v.status,
   'opened_at',v.opened_at,'closed_at',v.closed_at,'close_price',v.close_price,'close_reason',v.close_reason)
   order by v.opened_at desc) from public.virtual_positions v
   where v.engine_id=p_engine_id and v.status in ('OPEN','CLOSED_TP','CLOSED_SL','CLOSED_OTHER')),'[]'::jsonb)
 )
 where p_engine_id in ('DERIV','QUANT_1') and private.is_virtual_portfolio_owner(p_engine_id);
$function$;
revoke all on function public.get_public_virtual_portfolio(text) from public,anon,authenticated;
grant execute on function public.get_public_virtual_portfolio(text) to authenticated;

-- Currency conversion also converts all stored equity high-water marks atomically.
create or replace function public.convert_virtual_portfolio_currency(
 p_engine_id text,p_target_currency text,p_fx_rate numeric,p_fx_date date,p_fx_source text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare p public.virtual_portfolios%rowtype; user_id uuid:=auth.uid(); source_currency text;
begin
 if user_id is null or not private.is_virtual_portfolio_owner(p_engine_id) then raise exception 'Accès propriétaire requis' using errcode='42501'; end if;
 if p_engine_id not in ('DERIV','QUANT_1') or p_target_currency not in ('XOF','EUR','USD') then raise exception 'Moteur ou devise invalide'; end if;
 if p_fx_rate is null or p_fx_rate<=0 or p_fx_rate>1000000 or p_fx_date is null or p_fx_date>current_date or p_fx_date<current_date-7 or p_fx_source is null or length(trim(p_fx_source))<5 then
  raise exception 'Cours de change invalide ou périmé';
 end if;
 select * into p from public.virtual_portfolios where engine_id=p_engine_id for update;
 if not found then raise exception 'Portefeuille introuvable'; end if;
 source_currency:=p.currency;
 if source_currency=p_target_currency then return jsonb_build_object('engine_id',p_engine_id,'from_currency',source_currency,'to_currency',p_target_currency,'fx_rate',1,'fx_date',p_fx_date,'changed',false); end if;
 update public.virtual_portfolios set initial_capital=round(initial_capital*p_fx_rate,8),realized_pnl=round(realized_pnl*p_fx_rate,8),currency=p_target_currency,updated_at=now() where engine_id=p_engine_id;
 update public.virtual_positions set risk_budget=round(risk_budget*p_fx_rate,8),point_value=round(point_value*p_fx_rate,12),
  floating_pnl=round(floating_pnl*p_fx_rate,8),realized_pnl=case when realized_pnl is null then null else round(realized_pnl*p_fx_rate,8) end
 where engine_id=p_engine_id;
 update public.virtual_portfolio_equity_snapshots set currency=p_target_currency,cash_balance=round(cash_balance*p_fx_rate,8),
  floating_pnl=round(floating_pnl*p_fx_rate,8),equity=round(equity*p_fx_rate,8),peak_equity=round(peak_equity*p_fx_rate,8),
  open_risk=round(open_risk*p_fx_rate,8) where engine_id=p_engine_id;
 insert into public.virtual_portfolio_currency_events(engine_id,user_id,from_currency,to_currency,fx_rate,fx_date,fx_source)
 values(p_engine_id,user_id,source_currency,p_target_currency,p_fx_rate,p_fx_date,p_fx_source);
 return jsonb_build_object('engine_id',p_engine_id,'from_currency',source_currency,'to_currency',p_target_currency,
  'fx_rate',p_fx_rate,'fx_date',p_fx_date,'fx_source',p_fx_source,'changed',true);
end;
$function$;
revoke all on function public.convert_virtual_portfolio_currency(text,text,numeric,date,text) from public,anon;
grant execute on function public.convert_virtual_portfolio_currency(text,text,numeric,date,text) to authenticated;
