do $$
declare t text;
begin
 foreach t in array array['deriv_strategy_candidates','quant1_research_candidates','autonomous_strategy_observations','engine_confirmed_signals','virtual_positions']
 loop
  execute format('alter table public.%I drop constraint if exists %I',t,t||'_regime_confidence_check');
  execute format('alter table public.%I add constraint %I check (regime_confidence is null or (regime_confidence>=0 and regime_confidence<=1))',t,t||'_regime_confidence_check');
  execute format('alter table public.%I drop constraint if exists %I',t,t||'_market_regime_check');
  execute format('alter table public.%I add constraint %I check (market_regime is null or market_regime in (''TREND_UP'',''TREND_DOWN'',''RANGE'',''HIGH_VOLATILITY'',''TRANSITION'',''INSUFFICIENT_DATA''))',t,t||'_market_regime_check');
 end loop;
end $$;
create index if not exists autonomous_strategy_observations_regime_performance
 on public.autonomous_strategy_observations(engine_id,market_regime,strategy_id,candidate_at desc);
