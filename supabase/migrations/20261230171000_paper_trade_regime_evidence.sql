alter table public.autonomous_strategy_paper_trades
 add column if not exists market_regime text,
 add column if not exists regime_confidence numeric(5,4),
 add column if not exists regime_metrics jsonb not null default '{}'::jsonb;
alter table public.autonomous_strategy_paper_trades drop constraint if exists autonomous_strategy_paper_trades_market_regime_check;
alter table public.autonomous_strategy_paper_trades add constraint autonomous_strategy_paper_trades_market_regime_check
 check(market_regime is null or market_regime in ('TREND_UP','TREND_DOWN','RANGE','HIGH_VOLATILITY','TRANSITION','INSUFFICIENT_DATA'));
alter table public.autonomous_strategy_paper_trades drop constraint if exists autonomous_strategy_paper_trades_regime_confidence_check;
alter table public.autonomous_strategy_paper_trades add constraint autonomous_strategy_paper_trades_regime_confidence_check
 check(regime_confidence is null or (regime_confidence>=0 and regime_confidence<=1));
create index if not exists autonomous_strategy_paper_trades_regime_idx
 on public.autonomous_strategy_paper_trades(engine_id,strategy_id,market_regime,candidate_at desc);
