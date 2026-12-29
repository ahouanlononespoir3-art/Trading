-- Cover foreign-key lookups used by governance, validation, and portfolio history.
create index if not exists autonomous_model_versions_supersedes_idx
  on public.autonomous_model_versions (supersedes_id);
create index if not exists autonomous_research_events_model_id_idx
  on public.autonomous_research_events (model_id);
create index if not exists autonomous_research_events_run_id_idx
  on public.autonomous_research_events (run_id);
create index if not exists autonomous_research_events_strategy_id_idx
  on public.autonomous_research_events (strategy_id);
create index if not exists autonomous_strategies_supersedes_idx
  on public.autonomous_strategies (supersedes_id);
create index if not exists autonomous_strategy_observations_strategy_id_idx
  on public.autonomous_strategy_observations (strategy_id);
create index if not exists autonomous_strategy_paper_trades_strategy_id_idx
  on public.autonomous_strategy_paper_trades (strategy_id);
create index if not exists engine_confirmed_signals_portfolio_position_id_idx
  on public.engine_confirmed_signals (portfolio_position_id);
