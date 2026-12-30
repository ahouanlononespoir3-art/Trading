create or replace function public.allocate_confirmed_virtual_signals(p_engine_id text)
returns integer language plpgsql security definer set search_path=''
as $function$
declare
 sig public.engine_confirmed_signals%rowtype;
 port public.virtual_portfolios%rowtype;
 strat public.autonomous_strategies%rowtype;
 cfg jsonb:='{}'::jsonb;
 snap public.virtual_portfolio_equity_snapshots%rowtype;
 regime_stats jsonb:='{}'::jsonb; market_stats jsonb:='{}'::jsonb;
 eq numeric; floating numeric; open_risk numeric; cap numeric; budget numeric; distance numeric; qty numeric;
 opened integer:=0; open_count integer:=0; max_positions integer:=4;
 base_pct numeric:=0.5; max_total_pct numeric:=2; dd_factor numeric:=1; quality_factor numeric:=0.25; regime_factor numeric:=0.5; market_factor numeric:=0.5;
 dd numeric:=0; pf numeric:=0; expectancy numeric:=0; paper_trades integer:=0;
 regime_trades integer:=0; regime_pf numeric:=0; regime_expectancy numeric:=0; market_trades integer:=0; market_pf numeric:=0; market_expectancy numeric:=0; snapshot_age numeric;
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
   update public.engine_confirmed_signals set portfolio_status='SKIPPED_INVALID' where id=sig.id;continue;
  end if;
  if exists(select 1 from public.virtual_positions where engine_id=p_engine_id and symbol=sig.symbol and status='OPEN') then
   update public.engine_confirmed_signals set portfolio_status='SKIPPED_DUPLICATE' where id=sig.id;continue;
  end if;
  if sig.market_regime is null or sig.market_regime in ('HIGH_VOLATILITY','TRANSITION','INSUFFICIENT_DATA') or coalesce(sig.regime_confidence,0)<0.5 then
   update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=sig.id;continue;
  end if;
  select * into strat from public.autonomous_strategies
   where engine_id=p_engine_id and strategy_key=sig.strategy_key and version=sig.strategy_version and status='active' limit 1;
  if not found then update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=sig.id;continue;end if;
  paper_trades:=case when coalesce(strat.paper_metrics->>'trades','') ~ '^[0-9]+$' then (strat.paper_metrics->>'trades')::integer else 0 end;
  pf:=case when coalesce(strat.paper_metrics->>'profitFactor','') ~ '^[0-9]+(\.[0-9]+)?$' then (strat.paper_metrics->>'profitFactor')::numeric else 0 end;
  expectancy:=case when coalesce(strat.paper_metrics->>'expectancyR','') ~ '^-?[0-9]+(\.[0-9]+)?$' then (strat.paper_metrics->>'expectancyR')::numeric else 0 end;
  if paper_trades<30 or pf<1.15 or expectancy<=0 or
   coalesce(strat.paper_metrics->>'dataQualityPass','false')<>'true' or
   coalesce(strat.paper_metrics->>'executionModelPass','false')<>'true' then
   update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=sig.id;continue;
  end if;
  regime_stats:=coalesce(strat.paper_metrics->'regimePerformance'->sig.market_regime,'{}'::jsonb);
  regime_trades:=case when coalesce(regime_stats->>'trades','') ~ '^[0-9]+$' then (regime_stats->>'trades')::integer else 0 end;
  regime_pf:=case when coalesce(regime_stats->>'profitFactor','') ~ '^[0-9]+(\.[0-9]+)?$' then (regime_stats->>'profitFactor')::numeric else 0 end;
  regime_expectancy:=case when coalesce(regime_stats->>'expectancyR','') ~ '^-?[0-9]+(\.[0-9]+)?$' then (regime_stats->>'expectancyR')::numeric else 0 end;
  if regime_trades>=10 then
   if regime_expectancy<=0 or regime_pf<1.05 then
    update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=sig.id;continue;
   end if;
   regime_factor:=greatest(0.25,least(1.0,least(regime_pf/1.5,regime_expectancy/0.15)));
  else
   regime_factor:=0.5;
  end if;
  market_stats:=coalesce(strat.paper_metrics->'marketPerformance'->sig.symbol,'{}'::jsonb);
  market_trades:=case when coalesce(market_stats->>'trades','') ~ '^[0-9]+
  select coalesce(sum(floating_pnl),0) into floating from public.virtual_positions where engine_id=p_engine_id and status='OPEN';
  eq:=port.initial_capital+port.realized_pnl+floating;
  select coalesce(sum(risk_budget),0),count(*) into open_risk,open_count from public.virtual_positions where engine_id=p_engine_id and status='OPEN';
  if eq<=0 or dd_factor<=0 or open_count>=max_positions then update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=sig.id;continue;end if;
  cap:=greatest(0,eq*max_total_pct/100-open_risk);
  budget:=least(eq*base_pct/100*quality_factor*dd_factor,cap);
  if budget<=0 then update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=sig.id;continue;end if;
  distance:=abs(sig.entry-sig.stop_loss);
  if distance<=0 then update public.engine_confirmed_signals set portfolio_status='SKIPPED_INVALID' where id=sig.id;continue;end if;
  qty:=budget/distance;
  insert into public.virtual_positions(engine_id,signal_id,symbol,side,entry,stop_loss,take_profit,current_price,quantity,risk_budget,risk_percent,point_value,risk_metadata,market_regime,regime_confidence)
  values(p_engine_id,sig.signal_key,sig.symbol,sig.side,sig.entry,sig.stop_loss,sig.take_profit,sig.entry,qty,budget,budget/eq*100,1,
   jsonb_build_object('sizing_model','engine_adaptive_regime_aware_normalized_virtual_units','risk_base_percent_cap',base_pct,
    'aggregate_risk_cap_percent',max_total_pct,'strategy_quality_factor',quality_factor,'regime_factor',regime_factor,
    'regime_sample_trades',regime_trades,'regime_expectancy_r',regime_expectancy,'regime_profit_factor',regime_pf,'regime_factor',regime_factor,
    'market_sample_trades',market_trades,'market_expectancy_r',market_expectancy,'market_profit_factor',market_pf,'market_factor',market_factor,
    'drawdown_factor',dd_factor,'drawdown_percent',dd,'snapshot_at',snap.captured_minute,'max_open_positions',max_positions,
    'open_positions_before_allocation',open_count,'point_value_basis','normalized_price_unit',
    'market_regime',sig.market_regime,'regime_confidence',sig.regime_confidence,
    'strategy_key',sig.strategy_key,'strategy_version',sig.strategy_version),
   sig.market_regime,sig.regime_confidence)
  on conflict(engine_id,signal_id) do nothing returning id into sig.portfolio_position_id;
  if sig.portfolio_position_id is null then
   select id into sig.portfolio_position_id from public.virtual_positions where engine_id=p_engine_id and signal_id=sig.signal_key;
  else opened:=opened+1;end if;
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
   'market_regime',v.market_regime,'regime_confidence',v.regime_confidence,
   'opened_at',v.opened_at,'closed_at',v.closed_at,'close_price',v.close_price,'close_reason',v.close_reason)
   order by v.opened_at desc) from public.virtual_positions v
   where v.engine_id=p_engine_id and v.status in ('OPEN','CLOSED_TP','CLOSED_SL','CLOSED_OTHER')),'[]'::jsonb)
 )
 where p_engine_id in ('DERIV','QUANT_1') and private.is_virtual_portfolio_owner(p_engine_id);
$function$;
revoke all on function public.get_public_virtual_portfolio(text) from public,anon,authenticated;
grant execute on function public.get_public_virtual_portfolio(text) to authenticated;
 then (market_stats->>'trades')::integer else 0 end;
  market_pf:=case when coalesce(market_stats->>'profitFactor','') ~ '^[0-9]+(\.[0-9]+)?
  select coalesce(sum(floating_pnl),0) into floating from public.virtual_positions where engine_id=p_engine_id and status='OPEN';
  eq:=port.initial_capital+port.realized_pnl+floating;
  select coalesce(sum(risk_budget),0),count(*) into open_risk,open_count from public.virtual_positions where engine_id=p_engine_id and status='OPEN';
  if eq<=0 or dd_factor<=0 or open_count>=max_positions then update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=sig.id;continue;end if;
  cap:=greatest(0,eq*max_total_pct/100-open_risk);
  budget:=least(eq*base_pct/100*quality_factor*dd_factor,cap);
  if budget<=0 then update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=sig.id;continue;end if;
  distance:=abs(sig.entry-sig.stop_loss);
  if distance<=0 then update public.engine_confirmed_signals set portfolio_status='SKIPPED_INVALID' where id=sig.id;continue;end if;
  qty:=budget/distance;
  insert into public.virtual_positions(engine_id,signal_id,symbol,side,entry,stop_loss,take_profit,current_price,quantity,risk_budget,risk_percent,point_value,risk_metadata,market_regime,regime_confidence)
  values(p_engine_id,sig.signal_key,sig.symbol,sig.side,sig.entry,sig.stop_loss,sig.take_profit,sig.entry,qty,budget,budget/eq*100,1,
   jsonb_build_object('sizing_model','engine_adaptive_regime_aware_normalized_virtual_units','risk_base_percent_cap',base_pct,
    'aggregate_risk_cap_percent',max_total_pct,'strategy_quality_factor',quality_factor,'regime_factor',regime_factor,
    'regime_sample_trades',regime_trades,'regime_expectancy_r',regime_expectancy,'regime_profit_factor',regime_pf,
    'drawdown_factor',dd_factor,'drawdown_percent',dd,'snapshot_at',snap.captured_minute,'max_open_positions',max_positions,
    'open_positions_before_allocation',open_count,'point_value_basis','normalized_price_unit',
    'market_regime',sig.market_regime,'regime_confidence',sig.regime_confidence,
    'strategy_key',sig.strategy_key,'strategy_version',sig.strategy_version),
   sig.market_regime,sig.regime_confidence)
  on conflict(engine_id,signal_id) do nothing returning id into sig.portfolio_position_id;
  if sig.portfolio_position_id is null then
   select id into sig.portfolio_position_id from public.virtual_positions where engine_id=p_engine_id and signal_id=sig.signal_key;
  else opened:=opened+1;end if;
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
   'market_regime',v.market_regime,'regime_confidence',v.regime_confidence,
   'opened_at',v.opened_at,'closed_at',v.closed_at,'close_price',v.close_price,'close_reason',v.close_reason)
   order by v.opened_at desc) from public.virtual_positions v
   where v.engine_id=p_engine_id and v.status in ('OPEN','CLOSED_TP','CLOSED_SL','CLOSED_OTHER')),'[]'::jsonb)
 )
 where p_engine_id in ('DERIV','QUANT_1') and private.is_virtual_portfolio_owner(p_engine_id);
$function$;
revoke all on function public.get_public_virtual_portfolio(text) from public,anon,authenticated;
grant execute on function public.get_public_virtual_portfolio(text) to authenticated;
 then (market_stats->>'profitFactor')::numeric else 0 end;
  market_expectancy:=case when coalesce(market_stats->>'expectancyR','') ~ '^-?[0-9]+(\.[0-9]+)?
  select coalesce(sum(floating_pnl),0) into floating from public.virtual_positions where engine_id=p_engine_id and status='OPEN';
  eq:=port.initial_capital+port.realized_pnl+floating;
  select coalesce(sum(risk_budget),0),count(*) into open_risk,open_count from public.virtual_positions where engine_id=p_engine_id and status='OPEN';
  if eq<=0 or dd_factor<=0 or open_count>=max_positions then update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=sig.id;continue;end if;
  cap:=greatest(0,eq*max_total_pct/100-open_risk);
  budget:=least(eq*base_pct/100*quality_factor*dd_factor,cap);
  if budget<=0 then update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=sig.id;continue;end if;
  distance:=abs(sig.entry-sig.stop_loss);
  if distance<=0 then update public.engine_confirmed_signals set portfolio_status='SKIPPED_INVALID' where id=sig.id;continue;end if;
  qty:=budget/distance;
  insert into public.virtual_positions(engine_id,signal_id,symbol,side,entry,stop_loss,take_profit,current_price,quantity,risk_budget,risk_percent,point_value,risk_metadata,market_regime,regime_confidence)
  values(p_engine_id,sig.signal_key,sig.symbol,sig.side,sig.entry,sig.stop_loss,sig.take_profit,sig.entry,qty,budget,budget/eq*100,1,
   jsonb_build_object('sizing_model','engine_adaptive_regime_aware_normalized_virtual_units','risk_base_percent_cap',base_pct,
    'aggregate_risk_cap_percent',max_total_pct,'strategy_quality_factor',quality_factor,'regime_factor',regime_factor,
    'regime_sample_trades',regime_trades,'regime_expectancy_r',regime_expectancy,'regime_profit_factor',regime_pf,
    'drawdown_factor',dd_factor,'drawdown_percent',dd,'snapshot_at',snap.captured_minute,'max_open_positions',max_positions,
    'open_positions_before_allocation',open_count,'point_value_basis','normalized_price_unit',
    'market_regime',sig.market_regime,'regime_confidence',sig.regime_confidence,
    'strategy_key',sig.strategy_key,'strategy_version',sig.strategy_version),
   sig.market_regime,sig.regime_confidence)
  on conflict(engine_id,signal_id) do nothing returning id into sig.portfolio_position_id;
  if sig.portfolio_position_id is null then
   select id into sig.portfolio_position_id from public.virtual_positions where engine_id=p_engine_id and signal_id=sig.signal_key;
  else opened:=opened+1;end if;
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
   'market_regime',v.market_regime,'regime_confidence',v.regime_confidence,
   'opened_at',v.opened_at,'closed_at',v.closed_at,'close_price',v.close_price,'close_reason',v.close_reason)
   order by v.opened_at desc) from public.virtual_positions v
   where v.engine_id=p_engine_id and v.status in ('OPEN','CLOSED_TP','CLOSED_SL','CLOSED_OTHER')),'[]'::jsonb)
 )
 where p_engine_id in ('DERIV','QUANT_1') and private.is_virtual_portfolio_owner(p_engine_id);
$function$;
revoke all on function public.get_public_virtual_portfolio(text) from public,anon,authenticated;
grant execute on function public.get_public_virtual_portfolio(text) to authenticated;
 then (market_stats->>'expectancyR')::numeric else 0 end;
  if market_trades>=10 then
   if market_expectancy<=0 or market_pf<1.05 then
    update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=sig.id;continue;
   end if;
   market_factor:=greatest(0.25,least(1.0,least(market_pf/1.5,market_expectancy/0.15)));
  else
   market_factor:=0.5;
  end if;
  quality_factor:=least(greatest(0.25,least(1.0,least(pf/1.5,expectancy/0.15))),regime_factor,market_factor);
  select coalesce(sum(floating_pnl),0) into floating from public.virtual_positions where engine_id=p_engine_id and status='OPEN';
  eq:=port.initial_capital+port.realized_pnl+floating;
  select coalesce(sum(risk_budget),0),count(*) into open_risk,open_count from public.virtual_positions where engine_id=p_engine_id and status='OPEN';
  if eq<=0 or dd_factor<=0 or open_count>=max_positions then update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=sig.id;continue;end if;
  cap:=greatest(0,eq*max_total_pct/100-open_risk);
  budget:=least(eq*base_pct/100*quality_factor*dd_factor,cap);
  if budget<=0 then update public.engine_confirmed_signals set portfolio_status='SKIPPED_RISK' where id=sig.id;continue;end if;
  distance:=abs(sig.entry-sig.stop_loss);
  if distance<=0 then update public.engine_confirmed_signals set portfolio_status='SKIPPED_INVALID' where id=sig.id;continue;end if;
  qty:=budget/distance;
  insert into public.virtual_positions(engine_id,signal_id,symbol,side,entry,stop_loss,take_profit,current_price,quantity,risk_budget,risk_percent,point_value,risk_metadata,market_regime,regime_confidence)
  values(p_engine_id,sig.signal_key,sig.symbol,sig.side,sig.entry,sig.stop_loss,sig.take_profit,sig.entry,qty,budget,budget/eq*100,1,
   jsonb_build_object('sizing_model','engine_adaptive_regime_aware_normalized_virtual_units','risk_base_percent_cap',base_pct,
    'aggregate_risk_cap_percent',max_total_pct,'strategy_quality_factor',quality_factor,'regime_factor',regime_factor,
    'regime_sample_trades',regime_trades,'regime_expectancy_r',regime_expectancy,'regime_profit_factor',regime_pf,
    'drawdown_factor',dd_factor,'drawdown_percent',dd,'snapshot_at',snap.captured_minute,'max_open_positions',max_positions,
    'open_positions_before_allocation',open_count,'point_value_basis','normalized_price_unit',
    'market_regime',sig.market_regime,'regime_confidence',sig.regime_confidence,
    'strategy_key',sig.strategy_key,'strategy_version',sig.strategy_version),
   sig.market_regime,sig.regime_confidence)
  on conflict(engine_id,signal_id) do nothing returning id into sig.portfolio_position_id;
  if sig.portfolio_position_id is null then
   select id into sig.portfolio_position_id from public.virtual_positions where engine_id=p_engine_id and signal_id=sig.signal_key;
  else opened:=opened+1;end if;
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
   'market_regime',v.market_regime,'regime_confidence',v.regime_confidence,
   'opened_at',v.opened_at,'closed_at',v.closed_at,'close_price',v.close_price,'close_reason',v.close_reason)
   order by v.opened_at desc) from public.virtual_positions v
   where v.engine_id=p_engine_id and v.status in ('OPEN','CLOSED_TP','CLOSED_SL','CLOSED_OTHER')),'[]'::jsonb)
 )
 where p_engine_id in ('DERIV','QUANT_1') and private.is_virtual_portfolio_owner(p_engine_id);
$function$;
revoke all on function public.get_public_virtual_portfolio(text) from public,anon,authenticated;
grant execute on function public.get_public_virtual_portfolio(text) to authenticated;
