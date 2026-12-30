-- Independent adaptive risk state and equity high-water marks per engine.
create table if not exists public.virtual_portfolio_equity_snapshots (
  id bigint generated always as identity primary key,
  engine_id text not null check (engine_id in ('DERIV','QUANT_1')),
  captured_minute timestamptz not null,
  currency text not null check (currency in ('XOF','EUR','USD')),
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
create index if not exists virtual_portfolio_equity_snapshots_latest
  on public.virtual_portfolio_equity_snapshots(engine_id,captured_minute desc);
alter table public.virtual_portfolio_equity_snapshots enable row level security;
revoke all on public.virtual_portfolio_equity_snapshots from public,anon,authenticated;
grant select,insert,update on public.virtual_portfolio_equity_snapshots to service_role;

create or replace function public.record_virtual_portfolio_equity_snapshot(p_engine_id text)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare
 v_portfolio public.virtual_portfolios%rowtype;
 v_floating numeric:=0;v_open_risk numeric:=0;v_open_count integer:=0;
 v_cash numeric;v_equity numeric;v_previous_peak numeric:=0;v_peak numeric;v_drawdown numeric;
 v_minute timestamptz:=date_trunc('minute',now());
begin
 if p_engine_id not in ('DERIV','QUANT_1') then raise exception 'Moteur invalide'; end if;
 select * into v_portfolio from public.virtual_portfolios where engine_id=p_engine_id;
 if not found then return null; end if;
 select coalesce(sum(floating_pnl),0),coalesce(sum(risk_budget),0),count(*)
 into v_floating,v_open_risk,v_open_count
 from public.virtual_positions where engine_id=p_engine_id and status='OPEN';
 select coalesce(settings,'{}'::jsonb) into v_engine_settings from public.autonomous_engine_state where engine_id=p_engine_id;
 if coalesce(v_engine_settings#>>'{risk,max_aggregate_open_risk_pct}','') ~ '^[0-9]+(\.[0-9]+)?
 v_equity:=v_cash+v_floating;
 select coalesce(max(peak_equity),v_equity) into v_previous_peak
 from public.virtual_portfolio_equity_snapshots where engine_id=p_engine_id;
 v_peak:=greatest(v_previous_peak,v_equity);
 v_drawdown:=case when v_peak>0 then greatest(0,(v_peak-v_equity)/v_peak*100) else 100 end;
 insert into public.virtual_portfolio_equity_snapshots(engine_id,captured_minute,currency,cash_balance,floating_pnl,equity,peak_equity,drawdown_percent,open_risk,open_positions,risk_limit_percent)
 values(p_engine_id,v_minute,v_portfolio.currency,v_cash,v_floating,v_equity,v_peak,v_drawdown,v_open_risk,v_open_count,v_risk_limit)
 on conflict(engine_id,captured_minute) do update set
  currency=excluded.currency,cash_balance=excluded.cash_balance,floating_pnl=excluded.floating_pnl,
  equity=excluded.equity,peak_equity=greatest(public.virtual_portfolio_equity_snapshots.peak_equity,excluded.peak_equity),
  drawdown_percent=case when greatest(public.virtual_portfolio_equity_snapshots.peak_equity,excluded.peak_equity)>0
    then greatest(0,(greatest(public.virtual_portfolio_equity_snapshots.peak_equity,excluded.peak_equity)-excluded.equity)/greatest(public.virtual_portfolio_equity_snapshots.peak_equity,excluded.peak_equity)*100) else 100 end,
  open_risk=excluded.open_risk,open_positions=excluded.open_positions,risk_limit_percent=excluded.risk_limit_percent;
 return jsonb_build_object('engine_id',p_engine_id,'currency',v_portfolio.currency,'cash_balance',v_cash,'floating_pnl',v_floating,'equity',v_equity,'peak_equity',v_peak,'drawdown_percent',v_drawdown,'open_risk',v_open_risk,'open_positions',v_open_count,'risk_limit_percent',v_risk_limit);
end;
$function$;
revoke all on function public.record_virtual_portfolio_equity_snapshot(text) from public,anon,authenticated;
grant execute on function public.record_virtual_portfolio_equity_snapshot(text) to service_role;

alter table public.engine_confirmed_signals drop constraint if exists engine_confirmed_signals_portfolio_status_check;
alter table public.engine_confirmed_signals add constraint engine_confirmed_signals_portfolio_status_check
 check (portfolio_status in ('PENDING','OPENED','SKIPPED_INVALID','SKIPPED_RISK','SKIPPED_DUPLICATE'));

create or replace function public.allocate_confirmed_virtual_signals(p_engine_id text)
returns integer language plpgsql security definer set search_path=''
as $function$
declare
 v_signal public.engine_confirmed_signals%rowtype;
 v_portfolio public.virtual_portfolios%rowtype;
 v_strategy public.autonomous_strategies%rowtype;
 v_settings jsonb:='{}'::jsonb;
 v_snapshot public.virtual_portfolio_equity_snapshots%rowtype;
 v_equity numeric;v_floating numeric;v_open_risk numeric;v_risk_budget numeric;v_open_count integer:=0;
 v_cap numeric;v_distance numeric;v_quantity numeric;v_count integer:=0;
 v_base_pct numeric:=0.5;v_portfolio_cap_pct numeric:=2;v_max_positions integer:=4;
 v_drawdown_factor numeric:=1;v_quality_factor numeric:=0.25;v_drawdown numeric:=0;
 v_pf numeric:=0;v_expectancy numeric:=0;v_paper_trades integer:=0;
 v_snapshot_age numeric;v_risk_limit numeric:=2;v_engine_settings jsonb:='{}'::jsonb;
begin
 if p_engine_id not in ('DERIV','QUANT_1') then raise exception 'Moteur invalide'; end if;
 select * into v_portfolio from public.virtual_portfolios where engine_id=p_engine_id for update;
 if not found then raise exception 'Portefeuille introuvable'; end if;
 select coalesce(settings,'{}'::jsonb) into v_settings from public.autonomous_engine_state where engine_id=p_engine_id;
 if v_settings ? 'risk' then v_settings:=v_settings->'risk'; else v_settings:='{}'::jsonb; end if;
 if coalesce(v_settings->>'max_risk_per_position_pct','') ~ '^[0-9]+(\.[0-9]+)?$' then
   v_base_pct:=greatest(0.05,least(1.0,(v_settings->>'max_risk_per_position_pct')::numeric));
 end if;
 if coalesce(v_settings->>'max_aggregate_open_risk_pct','') ~ '^[0-9]+(\.[0-9]+)?$' then
   v_portfolio_cap_pct:=greatest(v_base_pct,least(5.0,(v_settings->>'max_aggregate_open_risk_pct')::numeric));
 end if;
 if coalesce(v_settings->>'max_open_positions','') ~ '^[0-9]+$' then
   v_max_positions:=greatest(1,least(10,(v_settings->>'max_open_positions')::integer));
 end if;
 select * into v_snapshot from public.virtual_portfolio_equity_snapshots
 where engine_id=p_engine_id order by captured_minute desc limit 1;
 if not found then return 0; end if;
 v_snapshot_age:=extract(epoch from (now()-v_snapshot.captured_minute))/60;
 if v_snapshot_age>5 then return 0; end if;
 v_drawdown:=greatest(0,coalesce(v_snapshot.drawdown_percent,0));
 v_drawdown_factor:=greatest(0,1-v_drawdown/10);
 update public.engine_confirmed_signals set status='EXPIRED'
 where engine_id=p_engine_id and status='CONFIRMED' and portfolio_status='PENDING' and expires_at<=now();

 for v_signal in
   select * from public.engine_confirmed_signals
   where engine_id=p_engine_id and status='CONFIRMED' and portfolio_status='PENDING'
     and (expires_at is null or expires_at>now())
   order by confirmed_at,id for update skip locked
 loop
   if (v_signal.side='BUY' and not (v_signal.stop_loss<v_signal.entry and v_signal.take_profit>v_signal.entry))
     or (v_signal.side='SELL' and not (v_signal.stop_loss>v_signal.entry and v_signal.take_profit<v_signal.entry)) then
     update public.engine_confirmed_signals set portfolio_status='SKIPPED_INVALID' where id=v_signal.id; continue;
   end if;
   if exists(select 1 from public.virtual_positions where engine_id=p_engine_id and symbol=v_signal.symbol and status='OPEN') then
     update public.engine_confirmed_signals set portfolio_status='SKIPPED_DUPLICATE' where id=v_signal.id; continue;
   end if;
   select * into v_strategy from public.autonomous_strategies
   where engine_id=p_engine_id and strategy_key=v_signal.strategy_key and version=v_signal.strategy_version and status='active'
   limit 1;
   if not found then
     update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=v_signal.id; continue;
   end if;
   v_paper_trades:=case when coalesce(v_strategy.paper_metrics->>'trades','') ~ '^[0-9]+$' then (v_strategy.paper_metrics->>'trades')::integer else 0 end;
   v_pf:=case when coalesce(v_strategy.paper_metrics->>'profitFactor','') ~ '^[0-9]+(\.[0-9]+)?$' then (v_strategy.paper_metrics->>'profitFactor')::numeric else 0 end;
   v_expectancy:=case when coalesce(v_strategy.paper_metrics->>'expectancyR','') ~ '^-?[0-9]+(\.[0-9]+)?$' then (v_strategy.paper_metrics->>'expectancyR')::numeric else 0 end;
   if v_paper_trades<30 or v_pf<1.15 or v_expectancy<=0 or
      coalesce((v_strategy.paper_metrics->>'dataQualityPass')::boolean,false)=false or
      coalesce((v_strategy.paper_metrics->>'executionModelPass')::boolean,false)=false then
     update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=v_signal.id; continue;
   end if;
   v_quality_factor:=greatest(0.25,least(1.0,least(v_pf/1.5,v_expectancy/0.15)));
   select coalesce(sum(floating_pnl),0) into v_floating from public.virtual_positions where engine_id=p_engine_id and status='OPEN';
   v_equity:=v_portfolio.initial_capital+v_portfolio.realized_pnl+v_floating;
   select coalesce(sum(risk_budget),0) into v_open_risk from public.virtual_positions where engine_id=p_engine_id and status='OPEN';
   select count(*) into v_open_count from public.virtual_positions where engine_id=p_engine_id and status='OPEN';
   if v_equity<=0 or v_drawdown_factor<=0 or v_open_count>=v_max_positions then
     update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=v_signal.id; continue;
   end if;
   v_cap:=greatest(0,v_equity*v_portfolio_cap_pct/100-v_open_risk);
   v_risk_budget:=least(v_equity*v_base_pct/100*v_quality_factor*v_drawdown_factor,v_cap);
   if v_risk_budget<=0 then update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=v_signal.id; continue; end if;
   v_distance:=abs(v_signal.entry-v_signal.stop_loss);
   if v_distance<=0 then update public.engine_confirmed_signals set portfolio_status='SKIPPED_INVALID' where id=v_signal.id; continue; end if;
   v_quantity:=v_risk_budget/v_distance;
   insert into public.virtual_positions(engine_id,signal_id,symbol,side,entry,stop_loss,take_profit,current_price,quantity,risk_budget,risk_percent,point_value,risk_metadata)
   values(p_engine_id,v_signal.signal_key,v_signal.symbol,v_signal.side,v_signal.entry,v_signal.stop_loss,v_signal.take_profit,v_signal.entry,
     v_quantity,v_risk_budget,v_risk_budget/v_equity*100,1,
     jsonb_build_object('sizing_model','engine_adaptive_normalized_virtual_units','risk_base_percent_cap',v_base_pct,
       'aggregate_risk_cap_percent',v_portfolio_cap_pct,'strategy_quality_factor',v_quality_factor,
       'drawdown_factor',v_drawdown_factor,'drawdown_percent',v_drawdown,'snapshot_at',v_snapshot.captured_minute,
       'max_open_positions',v_max_positions,'open_positions_before_allocation',v_open_count,'point_value_basis','normalized_price_unit',
       'strategy_key',v_signal.strategy_key,'strategy_version',v_signal.strategy_version))
   on conflict(engine_id,signal_id) do nothing returning id into v_signal.portfolio_position_id;
   if v_signal.portfolio_position_id is null then
     select id into v_signal.portfolio_position_id from public.virtual_positions where engine_id=p_engine_id and signal_id=v_signal.signal_key;
   else v_count:=v_count+1; end if;
   update public.engine_confirmed_signals set portfolio_status='OPENED',portfolio_position_id=v_signal.portfolio_position_id where id=v_signal.id;
 end loop;
 return v_count;
end;
$function$;
revoke all on function public.allocate_confirmed_virtual_signals(text) from public,anon,authenticated;
grant execute on function public.allocate_confirmed_virtual_signals(text) to service_role;
 then v_risk_limit:=greatest(0.25,least(5.0,(v_engine_settings#>>'{risk,max_aggregate_open_risk_pct}')::numeric)); end if;
 v_cash:=v_portfolio.initial_capital+v_portfolio.realized_pnl;
 v_equity:=v_cash+v_floating;
 select coalesce(max(peak_equity),v_equity) into v_previous_peak
 from public.virtual_portfolio_equity_snapshots where engine_id=p_engine_id;
 v_peak:=greatest(v_previous_peak,v_equity);
 v_drawdown:=case when v_peak>0 then greatest(0,(v_peak-v_equity)/v_peak*100) else 100 end;
 insert into public.virtual_portfolio_equity_snapshots(engine_id,captured_minute,currency,cash_balance,floating_pnl,equity,peak_equity,drawdown_percent,open_risk,open_positions)
 values(p_engine_id,v_minute,v_portfolio.currency,v_cash,v_floating,v_equity,v_peak,v_drawdown,v_open_risk,v_open_count)
 on conflict(engine_id,captured_minute) do update set
  currency=excluded.currency,cash_balance=excluded.cash_balance,floating_pnl=excluded.floating_pnl,
  equity=excluded.equity,peak_equity=greatest(public.virtual_portfolio_equity_snapshots.peak_equity,excluded.peak_equity),
  drawdown_percent=case when greatest(public.virtual_portfolio_equity_snapshots.peak_equity,excluded.peak_equity)>0
    then greatest(0,(greatest(public.virtual_portfolio_equity_snapshots.peak_equity,excluded.peak_equity)-excluded.equity)/greatest(public.virtual_portfolio_equity_snapshots.peak_equity,excluded.peak_equity)*100) else 100 end,
  open_risk=excluded.open_risk,open_positions=excluded.open_positions;
 return jsonb_build_object('engine_id',p_engine_id,'currency',v_portfolio.currency,'cash_balance',v_cash,'floating_pnl',v_floating,'equity',v_equity,'peak_equity',v_peak,'drawdown_percent',v_drawdown,'open_risk',v_open_risk,'open_positions',v_open_count);
end;
$function$;
revoke all on function public.record_virtual_portfolio_equity_snapshot(text) from public,anon,authenticated;
grant execute on function public.record_virtual_portfolio_equity_snapshot(text) to service_role;

alter table public.engine_confirmed_signals drop constraint if exists engine_confirmed_signals_portfolio_status_check;
alter table public.engine_confirmed_signals add constraint engine_confirmed_signals_portfolio_status_check
 check (portfolio_status in ('PENDING','OPENED','SKIPPED_INVALID','SKIPPED_RISK','SKIPPED_DUPLICATE'));

create or replace function public.allocate_confirmed_virtual_signals(p_engine_id text)
returns integer language plpgsql security definer set search_path=''
as $function$
declare
 v_signal public.engine_confirmed_signals%rowtype;
 v_portfolio public.virtual_portfolios%rowtype;
 v_strategy public.autonomous_strategies%rowtype;
 v_settings jsonb:='{}'::jsonb;
 v_snapshot public.virtual_portfolio_equity_snapshots%rowtype;
 v_equity numeric;v_floating numeric;v_open_risk numeric;v_risk_budget numeric;v_open_count integer:=0;
 v_cap numeric;v_distance numeric;v_quantity numeric;v_count integer:=0;
 v_base_pct numeric:=0.5;v_portfolio_cap_pct numeric:=2;v_max_positions integer:=4;
 v_drawdown_factor numeric:=1;v_quality_factor numeric:=0.25;v_drawdown numeric:=0;
 v_pf numeric:=0;v_expectancy numeric:=0;v_paper_trades integer:=0;
 v_snapshot_age numeric;v_risk_limit numeric:=2;v_engine_settings jsonb:='{}'::jsonb;
begin
 if p_engine_id not in ('DERIV','QUANT_1') then raise exception 'Moteur invalide'; end if;
 select * into v_portfolio from public.virtual_portfolios where engine_id=p_engine_id for update;
 if not found then raise exception 'Portefeuille introuvable'; end if;
 select coalesce(settings,'{}'::jsonb) into v_settings from public.autonomous_engine_state where engine_id=p_engine_id;
 if v_settings ? 'risk' then v_settings:=v_settings->'risk'; else v_settings:='{}'::jsonb; end if;
 if coalesce(v_settings->>'max_risk_per_position_pct','') ~ '^[0-9]+(\.[0-9]+)?$' then
   v_base_pct:=greatest(0.05,least(1.0,(v_settings->>'max_risk_per_position_pct')::numeric));
 end if;
 if coalesce(v_settings->>'max_aggregate_open_risk_pct','') ~ '^[0-9]+(\.[0-9]+)?$' then
   v_portfolio_cap_pct:=greatest(v_base_pct,least(5.0,(v_settings->>'max_aggregate_open_risk_pct')::numeric));
 end if;
 if coalesce(v_settings->>'max_open_positions','') ~ '^[0-9]+$' then
   v_max_positions:=greatest(1,least(10,(v_settings->>'max_open_positions')::integer));
 end if;
 select * into v_snapshot from public.virtual_portfolio_equity_snapshots
 where engine_id=p_engine_id order by captured_minute desc limit 1;
 if not found then return 0; end if;
 v_snapshot_age:=extract(epoch from (now()-v_snapshot.captured_minute))/60;
 if v_snapshot_age>5 then return 0; end if;
 v_drawdown:=greatest(0,coalesce(v_snapshot.drawdown_percent,0));
 v_drawdown_factor:=greatest(0,1-v_drawdown/10);
 update public.engine_confirmed_signals set status='EXPIRED'
 where engine_id=p_engine_id and status='CONFIRMED' and portfolio_status='PENDING' and expires_at<=now();

 for v_signal in
   select * from public.engine_confirmed_signals
   where engine_id=p_engine_id and status='CONFIRMED' and portfolio_status='PENDING'
     and (expires_at is null or expires_at>now())
   order by confirmed_at,id for update skip locked
 loop
   if (v_signal.side='BUY' and not (v_signal.stop_loss<v_signal.entry and v_signal.take_profit>v_signal.entry))
     or (v_signal.side='SELL' and not (v_signal.stop_loss>v_signal.entry and v_signal.take_profit<v_signal.entry)) then
     update public.engine_confirmed_signals set portfolio_status='SKIPPED_INVALID' where id=v_signal.id; continue;
   end if;
   if exists(select 1 from public.virtual_positions where engine_id=p_engine_id and symbol=v_signal.symbol and status='OPEN') then
     update public.engine_confirmed_signals set portfolio_status='SKIPPED_DUPLICATE' where id=v_signal.id; continue;
   end if;
   select * into v_strategy from public.autonomous_strategies
   where engine_id=p_engine_id and strategy_key=v_signal.strategy_key and version=v_signal.strategy_version and status='active'
   limit 1;
   if not found then
     update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=v_signal.id; continue;
   end if;
   v_paper_trades:=case when coalesce(v_strategy.paper_metrics->>'trades','') ~ '^[0-9]+$' then (v_strategy.paper_metrics->>'trades')::integer else 0 end;
   v_pf:=case when coalesce(v_strategy.paper_metrics->>'profitFactor','') ~ '^[0-9]+(\.[0-9]+)?$' then (v_strategy.paper_metrics->>'profitFactor')::numeric else 0 end;
   v_expectancy:=case when coalesce(v_strategy.paper_metrics->>'expectancyR','') ~ '^-?[0-9]+(\.[0-9]+)?$' then (v_strategy.paper_metrics->>'expectancyR')::numeric else 0 end;
   if v_paper_trades<30 or v_pf<1.15 or v_expectancy<=0 or
      coalesce((v_strategy.paper_metrics->>'dataQualityPass')::boolean,false)=false or
      coalesce((v_strategy.paper_metrics->>'executionModelPass')::boolean,false)=false then
     update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=v_signal.id; continue;
   end if;
   v_quality_factor:=greatest(0.25,least(1.0,least(v_pf/1.5,v_expectancy/0.15)));
   select coalesce(sum(floating_pnl),0) into v_floating from public.virtual_positions where engine_id=p_engine_id and status='OPEN';
   v_equity:=v_portfolio.initial_capital+v_portfolio.realized_pnl+v_floating;
   select coalesce(sum(risk_budget),0) into v_open_risk from public.virtual_positions where engine_id=p_engine_id and status='OPEN';
   select count(*) into v_open_count from public.virtual_positions where engine_id=p_engine_id and status='OPEN';
   if v_equity<=0 or v_drawdown_factor<=0 or v_open_count>=v_max_positions then
     update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=v_signal.id; continue;
   end if;
   v_cap:=greatest(0,v_equity*v_portfolio_cap_pct/100-v_open_risk);
   v_risk_budget:=least(v_equity*v_base_pct/100*v_quality_factor*v_drawdown_factor,v_cap);
   if v_risk_budget<=0 then update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=v_signal.id; continue; end if;
   v_distance:=abs(v_signal.entry-v_signal.stop_loss);
   if v_distance<=0 then update public.engine_confirmed_signals set portfolio_status='SKIPPED_INVALID' where id=v_signal.id; continue; end if;
   v_quantity:=v_risk_budget/v_distance;
   insert into public.virtual_positions(engine_id,signal_id,symbol,side,entry,stop_loss,take_profit,current_price,quantity,risk_budget,risk_percent,point_value,risk_metadata)
   values(p_engine_id,v_signal.signal_key,v_signal.symbol,v_signal.side,v_signal.entry,v_signal.stop_loss,v_signal.take_profit,v_signal.entry,
     v_quantity,v_risk_budget,v_risk_budget/v_equity*100,1,
     jsonb_build_object('sizing_model','engine_adaptive_normalized_virtual_units','risk_base_percent_cap',v_base_pct,
       'aggregate_risk_cap_percent',v_portfolio_cap_pct,'strategy_quality_factor',v_quality_factor,
       'drawdown_factor',v_drawdown_factor,'drawdown_percent',v_drawdown,'snapshot_at',v_snapshot.captured_minute,
       'max_open_positions',v_max_positions,'open_positions_before_allocation',v_open_count,'point_value_basis','normalized_price_unit',
       'strategy_key',v_signal.strategy_key,'strategy_version',v_signal.strategy_version))
   on conflict(engine_id,signal_id) do nothing returning id into v_signal.portfolio_position_id;
   if v_signal.portfolio_position_id is null then
     select id into v_signal.portfolio_position_id from public.virtual_positions where engine_id=p_engine_id and signal_id=v_signal.signal_key;
   else v_count:=v_count+1; end if;
   update public.engine_confirmed_signals set portfolio_status='OPENED',portfolio_position_id=v_signal.portfolio_position_id where id=v_signal.id;
 end loop;
 return v_count;
end;
$function$;
revoke all on function public.allocate_confirmed_virtual_signals(text) from public,anon,authenticated;
grant execute on function public.allocate_confirmed_virtual_signals(text) to service_role;


-- Owner-only portfolio read includes the latest verified equity/risk snapshot.
create or replace function public.get_public_virtual_portfolio(p_engine_id text)
returns jsonb language sql stable security definer set search_path=''
as $function$
 select jsonb_build_object(
  'portfolio',(
   select jsonb_build_object(
    'engine_id',p.engine_id,'initial_capital',p.initial_capital,'currency',p.currency,
    'realized_pnl',p.realized_pnl,'updated_at',p.updated_at,
    'equity',coalesce(s.equity,p.initial_capital+p.realized_pnl),
    'peak_equity',coalesce(s.peak_equity,p.initial_capital+p.realized_pnl),
    'drawdown_percent',coalesce(s.drawdown_percent,0),
    'open_risk',coalesce(s.open_risk,0),
    'open_positions',coalesce(s.open_positions,0),
    'risk_limit_percent',coalesce(s.risk_limit_percent,2),
    'snapshot_at',s.captured_minute
   )
   from public.virtual_portfolios p
   left join lateral (
    select * from public.virtual_portfolio_equity_snapshots x
    where x.engine_id=p.engine_id order by x.captured_minute desc limit 1
   ) s on true
   where p.engine_id=p_engine_id limit 1
  ),
  'positions',coalesce((
   select jsonb_agg(jsonb_build_object(
    'id',v.id,'symbol',v.symbol,'side',v.side,'entry',v.entry,'stop_loss',v.stop_loss,
    'take_profit',v.take_profit,'current_price',v.current_price,'floating_pnl',v.floating_pnl,
    'realized_pnl',v.realized_pnl,'exposure_value',abs(v.entry*v.quantity*v.point_value),
    'risk_to_stop',abs(v.entry-v.stop_loss)*v.quantity*v.point_value,'status',v.status,
    'opened_at',v.opened_at,'closed_at',v.closed_at,'close_price',v.close_price,'close_reason',v.close_reason
   ) order by v.opened_at desc)
   from public.virtual_positions v
   where v.engine_id=p_engine_id and v.status in ('OPEN','CLOSED_TP','CLOSED_SL')
  ),'[]'::jsonb)
 )
 where p_engine_id in ('DERIV','QUANT_1') and private.is_virtual_portfolio_owner(p_engine_id);
$function$;
revoke all on function public.get_public_virtual_portfolio(text) from public,anon,authenticated;
grant execute on function public.get_public_virtual_portfolio(text) to authenticated;
