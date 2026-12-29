# Autonomous research engines — V1 governance

## Scope

DERIV and QUANT 1 are independent research agents. They may read the same public Deriv market feed, but each engine has its own research runs, strategy versions, model versions, promotion decisions, monitoring state, and audit events. Every persisted object carries an explicit `engine_id`. A cross-engine record is rejected by the runtime isolation guard.

This change establishes the promotion and suspension policy plus a private database registry. It does not activate live orders and it does not claim that autonomous research is already running in production.

## Lifecycle

`discovered → backtesting → validated → paper → active`

Any failed gate leads to `rejected`. A strategy that degrades after activation becomes `suspended`; a superseded version remains in the audit trail as `retired`. Model versions follow the same lifecycle independently.

## Promotion gates

A strategy can be activated only when all of the following are true:

- At least 30 discovery trades, 20 validation trades, and 30 untouched holdout trades.
- Positive expectancy and net result in discovery, validation, holdout, and stressed holdout.
- Profit factor of at least 1.20 outside the stress test, and 1.05 under stressed costs.
- Drawdown no greater than 8R in every required segment.
- At least three chronological walk-forward folds, with at least two thirds passing.
- At least 30 paper trades across 14 observed days.
- Paper expectancy above 0.03R, profit factor at least 1.15, and validated data/execution quality.
- Fresh source data and explicit market/timeframe coverage.

These are conservative initial guardrails, not proof of future profitability. Thresholds must be calibrated against Deriv contract properties and the amount of independent evidence available.

## Automatic suspension

Suspend immediately for stale data or three consecutive worker errors. Once 20 recent paper/live-observed outcomes are available, suspend on expectancy below -0.02R, profit factor below 0.90, or drawdown above 8R. No order is transmitted by this governance module.

## Resource allocation

Each engine must have a separate compute budget and queue. A shared market-data cache is allowed; strategy search, training, model artifacts, candidate rankings, and promotion history are not shared. Work is bounded by per-run symbol/timeframe limits, concurrency, timeout, retry/backoff, and a persisted cursor so a complete market universe can be covered without a burst of unbounded Deriv requests.

## Deployment status

The SQL migration is a reviewed proposal only. It must be applied and verified before the private registries exist. A server-side research worker, its schedule, worker secret, and data pipeline must also be configured before either engine can claim 24/7 research or automatic promotion. No production deployment or database migration is performed by this PR.
