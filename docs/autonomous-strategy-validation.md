# Autonomous strategy validation

The `autonomous-strategy-validation` Edge Function runs every 30 minutes for DERIV and QUANT 1 independently.

- Repeated scans of the same strategy/market/timeframe/candle are deduplicated into one trade. Each persisted candidate is replayed only against candles strictly after its signal candle.
- Candidate timestamps are anchored to the last fully closed OHLC candle used by the strategy; entry price remains the fresh tick quote. A continuous timeframe sequence is required. Missing bars produce GAP/PENDING evidence and are never silently skipped.
- The validator paginates candidate history with explicit PostgREST `offset`/`limit` windows of 500 rows. For each symbol/timeframe it also loads the complete candle interval spanning the oldest candidate through 100 bars after the newest candidate; it no longer labels older candidates as gaps merely because a fixed 1,000-candle tail omitted their future bars.
- TP and SL touched in the same OHLC candle are AMBIGUOUS and excluded from win/loss statistics.
- Outcomes are persisted in `autonomous_strategy_observations`, isolated by engine and source candidate.
- Metrics are split chronologically into discovery, validation, and holdout samples. Three walk-forward folds and explicit 0.10R/0.20R cost-stress scenarios are stored on each strategy version.
- Once a strategy reaches the independently approved active state, only fresh candidates from that exact strategy version are passed through the trusted confirmation RPC. The existing virtual portfolio allocator then handles position sizing and the monitor closes TP/SL. No real orders are sent.

QUANT 1 persists validated OHLC candles in the shared public market-data table `deriv_market_candles`. Only public market data is shared; candidates, metrics, research state and portfolios remain engine-isolated.

**Promotion remains disabled.** Historical candidate replay is not paper trading. A strategy still needs at least 30 forward paper trades across 14 days, independent execution/data-quality checks, and the full governance gate before activation. The virtual portfolio monitor remains inert until a trusted confirmed-signal producer exists.
