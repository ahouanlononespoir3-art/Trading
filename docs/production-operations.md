# Production operations — Deriv Intelligence

Last verified: 2026-12-27 19:19 UTC. This is an operational snapshot, not a performance claim.

## Architecture

- The web app connects to Deriv's public WebSocket for live quotes and chart history. It does not place orders.
- A separate Supabase Edge Function, `scheduled-market-scan`, runs from the database cron job `deriv-intelligence-automatic-scan` every 10 minutes (`*/10 * * * *`).
- The worker resolves the configured market names against Deriv's live `active_symbols` catalogue. It does not fabricate symbol codes and skips ambiguous matches.
- For each resolved market it requests five closed-candle timeframes (M1, M15, H1, H4, D1) and evaluates five technical strategies. The worker requests up to 5,000 M1, 3,000 M15, 1,000 H1, 300 H4, and 1,000 D1 candles per market, subject to Deriv returning fewer bars. With 20 markets this is up to 500 strategy/timeframe evaluations per scan.
- Candle retention is 365 days. The D1 request is the only configured history request extending beyond 60 days (20 such requests per scan), staying below Deriv's separate 30-requests/minute history bucket. See [Deriv API rate limits](https://developers.deriv.com/docs/limits/) and [ticks_history count behavior](https://developers.deriv.com/comparison/ticks-history/).
- Results are persisted as `CANDIDATE_ONLY`. This is analysis output, not an executable trading signal and not a trade. No order is sent to Deriv.
- The separate Python collector under `collector/` is a deployable prototype; it is not the same service as the scheduled Supabase worker and is not documented as running 24/7.

## Worker security and database access

- The cron request reads `deriv_worker_secret` from Supabase Vault and sends it in the `x-worker-secret` header.
- The Edge Function validates that value through `public.verify_deriv_worker_secret`. The secret itself must never be committed or copied into documentation.
- `claim_deriv_scan` and `verify_deriv_worker_secret` are executable only by `service_role`.
- Row-level security is enabled on the four application tables: `deriv_scan_runs`, `deriv_market_candles`, `deriv_strategy_candidates`, and `deriv_worker_state`. Their table policies grant write access to `service_role`.
- The public read API consists of `get_latest_deriv_scan()` and `get_latest_deriv_candidates(row_limit)`. Both are `SECURITY DEFINER` with an empty search path; the candidate RPC clamps the result limit to 1–200 and reads only the latest scan. They are intentionally executable by `anon` and `authenticated` for the public dashboard.
- Supabase's security advisor therefore reports two warnings for public execution of these two read-only `SECURITY DEFINER` RPCs. Do not remove public execution without first replacing the dashboard's read path. The worker-control RPCs are not public.

## Verified operational snapshot

At 2026-12-27 20:04 UTC (before the extended-history change is deployed):

- Cron job was active with a 10-minute schedule.
- 18 cron invocations were recorded from 16:20 through 19:10 UTC: 18 succeeded, 0 failed, 0 gaps longer than 15 minutes; the largest observed interval was 10 minutes. This is the observed period since the first recorded run, **not 18 runs over a full 24 hours**.
- The database had recorded 22 completed scans since the worker was introduced in this observation window. The latest scan at 20:00 UTC resolved 20/20 markets, completed 100 history requests, evaluated 500 strategy/timeframe combinations, and stored 20 candidate rows; all 100 history requests succeeded.
- Average scan duration was approximately 38.38 seconds.
- The currently deployed Edge Function was version 4. The 19:40, 19:50, and 20:00 UTC post-version-4 scans all completed with 20/20 markets and zero failed history tasks.
- All 663 rows had status `CANDIDATE_ONLY`. Candidate rows can be correlated or overlapping observations; they must not be described as 663 unique trades.
- Vercel's latest production deployment for the verified `main` commit was `READY`; GitHub CI for that commit completed successfully. Vercel runtime error aggregation reported no runtime errors in the selected 24-hour window at the time of the check.
- All four application tables above had RLS enabled. The Supabase health advisor returned no findings. The performance advisor reported four unused indexes on legacy `app_private` tables; these are informational and should not be dropped until their usage is assessed over a longer stable period.

## Strategy validation status

The stored candle history is still too recent and uneven for a robust multi-timeframe validation. An exploratory 12-future-bar check on M1 observations found some matured outcomes, but it is not a formal backtest: the sample spans only a short operating window, observations can overlap, no spread/fees/slippage/latency are modelled, and higher-timeframe candidates do not yet have sufficient forward bars. Do not publish a win rate or claim profitability from this sample.

Before treating any strategy as validated, implement a repeatable walk-forward evaluation with:
- strictly chronological train/validation/test partitions and no look-ahead;
- deduplication and explicit handling of overlapping candidate exposures;
- spread, fees, slippage, execution delay, and missed/rejected entries;
- TP-first, SL-first, same-candle ambiguity, timeout, and missing-data outcomes;
- per-market, timeframe, strategy, and market-regime reporting;
- expectancy in R, profit factor, drawdown, sample size, and confidence intervals.

## Deployment and migration caveat

The deployed Edge Function source is tracked in `supabase/functions/scheduled-market-scan/index.ts`. However, the live Supabase project currently reports 10 applied migrations while the repository does not yet contain a complete `supabase/migrations/` history. One applied migration hardens the `SECURITY DEFINER` search paths, but the full database schema and historical migration sequence are not yet reproducible from Git alone. Do not reset or bootstrap the live project from this repository until the missing migration history has been reconstructed and reviewed.

## Routine checks

1. Confirm the cron job remains active and inspect `cron.job_run_details` for the last 24 hours. Compare cron invocations with `public.deriv_scan_runs`; they are separate records.
2. Check the latest scan's status, markets scanned, failed tasks, candidate count, and duration.
3. Check Supabase security, performance, and health issues. Treat the two public read-RPC warnings as intentional only while their definitions and grants remain as documented above.
4. Check the Vercel production deployment and runtime errors for the same time window.
5. Keep all API keys, service-role keys, Vault secrets, and worker secrets outside Git and logs.

The system is analysis-only. No live order execution is part of this project.
