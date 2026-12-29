# Autonomous strategy validation

The `autonomous-strategy-validation` Edge Function runs every 30 minutes for DERIV and QUANT 1 independently.

- Each persisted candidate is replayed only against candles strictly after its signal candle.
- A continuous timeframe sequence is required. Missing bars produce GAP/PENDING evidence and are never silently skipped.
- TP and SL touched in the same OHLC candle are AMBIGUOUS and excluded from win/loss statistics.
- Outcomes are persisted in `autonomous_strategy_observations`, isolated by engine and source candidate.
- Metrics are split chronologically into discovery, validation, and holdout samples. Three walk-forward folds and explicit 0.10R/0.20R cost-stress scenarios are stored on each strategy version.
- The worker never emits confirmed signals, opens positions, or sends orders.

QUANT 1 persists validated OHLC candles in the shared public market-data table `deriv_market_candles`. Only public market data is shared; candidates, metrics, research state and portfolios remain engine-isolated.

**Promotion remains disabled.** Historical candidate replay is not paper trading. A strategy still needs at least 30 forward paper trades across 14 days, independent execution/data-quality checks, and the full governance gate before activation. The virtual portfolio monitor remains inert until a trusted confirmed-signal producer exists.
