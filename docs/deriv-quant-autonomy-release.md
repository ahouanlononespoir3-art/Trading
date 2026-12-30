# DERIV + QUANT 1 — release readiness

## Runtime separation
- DERIV and QUANT 1 retain separate strategy registries, validation evidence, candidate/research records, confirmed-signal namespaces, regime performance and virtual portfolios.
- Shared market candles/quotes are the only common trading input. Regime labels are computed and persisted independently by each engine.
- The comparison RPC groups by engine, strategy ID/key/version, symbol, timeframe and market regime. It compares matching strategy definitions only when both samples contain at least 30 resolved trades; it never merges strategy histories or votes signals across engines.
- The dashboard displays confirmed signals only. Candidate and research tables are not public signals. Strategy-performance statistics require an authenticated portfolio-owner session.

## Market regimes and adaptive intelligence
- Candle normalization rejects invalid data, removes exact duplicates, detects conflicting duplicates and isolates analysis after data gaps longer than 72 hours.
- Both engines classify trend-up, trend-down, range, high-volatility, transition and insufficient-data regimes. High-volatility, transition and insufficient-data conditions do not generate new candidates.
- Regime label, confidence and feature metrics are persisted on candidates and resolved observations.
- Each strategy stores its own performance by regime. The portfolio allocator blocks a regime with at least ten paper trades when its stressed expectancy is non-positive or profit factor is below 1.05; otherwise it reduces risk according to regime evidence. Sparse regime evidence receives a conservative 0.5 risk factor.
- No regime, strategy, history or portfolio is shared between DERIV and QUANT 1.

## Strategy governance
The validation pipeline uses chronological discovery/validation/holdout partitions, three walk-forward folds, stress costs and prospective paper trading. Controlled automatic promotion requires:
- at least 30 prospective paper trades over at least 14 days;
- paper expectancy above 0.03R, profit factor at least 1.15 and maximum drawdown no greater than 8R;
- clean data quality;
- a separate adverse virtual cost stress of 0.20R applied to every resolved paper trade, with positive stressed expectancy, profit factor at least 1.05 and drawdown no greater than 8R.

Mature paper strategies that fail the gates are automatically suspended with an audit event. Strategies that pass are automatically activated for confirmed virtual signals. The 0.20R model is a conservative simulation assumption, not measured broker fills or a guarantee of Deriv execution. No real orders are sent.

## Virtual portfolio sizing and FX
- Each engine has its own risk settings, adaptive position sizing, exposure cap, maximum position count, equity snapshots, peak equity and drawdown guard.
- Position risk is reduced by overall strategy quality, regime-specific evidence and portfolio drawdown. New allocations are blocked at 10% observed drawdown or if the latest equity snapshot is older than five minutes.
- Quantities use normalized virtual price units and point value 1. This is not verified Deriv contract sizing and must not be interpreted as broker-equivalent P/L.
- Only XOF, EUR and USD are permitted. Conversion is atomic and dated, uses Frankfurter/ECB USD/EUR reference rates when USD is involved and the fixed BCEAO parity 655.957 XOF/EUR otherwise, and converts balances, positions and equity snapshots. FX source/date are audited.
- Portfolio reads and currency changes require an authenticated owner session. The API does not expose raw quantity/point-value multipliers to public clients.

## Monitoring and notifications
- Watchdog checks both engines every five minutes and records idempotent incidents and recoveries.
- DERIV uses a renewable tokenized 12-minute lease with per-market heartbeat; QUANT uses an atomic claim that does not steal a still-running task merely because the watchdog marks it degraded.
- Telegram notifications cover confirmed signals, virtual position open/close, strategy activation/suspension, engine degradation/recovery and daily per-engine summaries. A private outbox provides atomic claims and up to five retries.
- The transport remains blocked until TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are configured as Supabase Edge Function Secrets.

## Release prerequisites
- Apply and validate the release migrations on a disposable/staging database before production. The consolidated adaptive-risk migration is 20261230152000_adaptive_engine_risk_manager_v2.sql; the two earlier draft files are intentionally no-op.
- Verify all Edge Functions and Cron schedules after the migrations, including renewable worker leases and Telegram outbox.
- Confirm Supabase backup retention and perform an isolated restore test where the plan allows.
- Enable Supabase leaked-password protection.
- Verify the Supabase Auth email template sends a numeric OTP code.
- Perform browser/mobile visual QA, TradingView symbol checks, simultaneous-engine tests, Telegram delivery/retry tests, security/RLS tests and long-duration monitoring.
- Current live runtime previously showed no confirmed signals and no open/closed virtual positions; do not claim the system has generated valid signals until post-release runtime data confirms it.

## Production safety
- No real order placement.
- No public mutation of portfolio data.
- Do not deploy while CI is red or migrations are unapplied.
- Final GitHub integration must use squash merge so main receives one consolidated commit. Coordinate Supabase migrations/functions and the Vercel app in one approved release window.
- Merge to main and production deployment require the user's explicit authorization.
