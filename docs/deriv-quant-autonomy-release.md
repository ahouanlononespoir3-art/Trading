# DERIV + QUANT 1 — release readiness

## Runtime separation

- DERIV and QUANT 1 retain separate strategy registries, validation evidence, candidate/research records, confirmed-signal namespaces and virtual portfolios.
- Shared market candles/quotes are the only common trading input.
- The collective comparison RPC aggregates resolved outcomes by `engine_id + symbol`; it never merges strategies or votes signals across engines.
- The dashboard displays only rows from the confirmed-signal RPC. Candidate and research tables are not public signals.

## Strategy governance

The current validation pipeline uses chronological replay, discovery/validation/holdout partitions, walk-forward folds, cost stress and a prospective paper phase. The promotion gate requires at least 30 discovery trades, 20 validation trades, 30 holdout trades, at least 30 prospective paper trades over 14 days, acceptable expectancy/profit factor/drawdown, data quality and a validated execution model.

The current execution-model evidence is intentionally false until costs/slippage are measured independently. Therefore automatic activation remains blocked. A strategy with a mature paper sample that degrades beyond the configured thresholds is automatically suspended and an audit event is written. No strategy should be force-activated to make the interface look populated.

## Portfolio sizing limitations

Virtual positions are allocated from the engine's risk budget and isolated per engine. The current allocation uses normalized virtual units with a unit point value; it is a simulation model, not verified Deriv contract sizing. Instrument-specific contract multipliers, tick values, minimum sizes, fees and slippage must be validated before interpreting simulated money values as broker-equivalent P/L. No live orders are sent.

The public portfolio RPC exposes only the read-only portfolio summary, position levels, and derived exposure/risk-to-stop values. Raw quantity and point-value multipliers are not exposed.

## Monitoring

The watchdog runs every five minutes, checks the most recent cycle for each engine, marks stale or partial engines degraded, and leaves normal scheduled workers to retry on their next cadence. It does not start duplicate jobs or change strategy status.

## Release prerequisites still requiring external configuration or validation

- Telegram: the Supabase project currently has no Telegram bot token or destination chat configured. The notification transport cannot send entry/TP/SL, strategy-state, outage or daily-summary messages until those secrets and the intended chat are supplied and tested.
- Backups: automated backup retention and a tested restore procedure must be confirmed in the Supabase project/plan before production sign-off. This repository cannot establish a restore point by itself.
- Currency changes: the portfolio schema restricts currencies to XOF, EUR and USD, but changing currency must use a verified FX conversion and an authenticated owner session; never relabel existing balances.
- Mobile visual QA: CI compiles the app, but real-device/browser visual checks are still required.
- Runtime QA: deploy the migrations and edge-function versions together in the approved release window, then verify fresh engine runs, confirmed-signal flow, portfolio updates, TradingView symbol availability and watchdog behavior.

## Production safety

- No real order placement.
- No public mutation of portfolio data.
- Do not deploy while CI is red or migrations are unapplied.
- Final GitHub integration must use squash merge so `main` receives one consolidated commit. Coordinate the Supabase migrations/functions and Vercel app as one planned release window.
