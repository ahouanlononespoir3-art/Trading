# Production operations — Deriv Intelligence

Last verified: 2026-12-27 20:21 UTC. This is an operational snapshot, not a performance claim.

## Architecture

- The web app connects to Deriv's public WebSocket for live quotes and chart history. It does not place orders.
- A separate Supabase Edge Function, `scheduled-market-scan`, runs from the database cron job `deriv-intelligence-automatic-scan` every 10 minutes (`*/10 * * * *`).
- The worker resolves the configured market names against Deriv's live `active_symbols` catalogue. It does not fabricate symbol codes and skips ambiguous matches.
- For each resolved market it requests five closed-candle timeframes (M1, M15, H1, H4, D1) and evaluates five technical strategies. The worker requests up to 5,000 M1, 3,000 M15, 1,000 H1, 300 H4, and 1,000 D1 candles per market, subject to Deriv returning fewer bars. With 20 markets this is up to 500 strategy/timeframe evaluations per scan.
- Candle retention is 365 days. The D1 request is the only configured history request extending beyond 60 days (20 such requests per scan), staying below Deriv's separate 30-requests/minute history bucket. See [Deriv API rate limits](https://developers.deriv.com/docs/limits/) and [ticks_history count behavior](https://developers.deriv.com/comparison/ticks-history/).
- A scan is marked partial when a market has a missing/stale live quote or a timeframe returns fewer than 100 usable closed candles. Failed task counts represent the affected strategy/timeframe evaluations (five strategies per affected market/timeframe), not just failed HTTP requests.
- The Laboratory's new exploratory backtest flow on `main` reads up to 2,000 stored candles for the selected market/timeframe through the bounded `get_deriv_market_history` RPC, with the local Deriv chart as fallback. This frontend change is merged and CI-tested but is not yet in the live Vercel build; production still serves front-end commit `4114b415` until the next Vercel deployment. The test remains a 70/30 chronological sample test, not a cost-adjusted or repeatedly validated walk-forward study.
- Results are persisted as `CANDIDATE_ONLY`. This is analysis output, not an executable trading signal and not a trade. No order is sent to Deriv.
- The separate Python collector under `collector/` is a deployable prototype; it is not the same service as the scheduled Supabase worker and is not documented as running 24/7.

## Worker security and database access

- The cron request reads `deriv_worker_secret` from Supabase Vault and sends it in the `x-worker-secret` header.
- The Edge Function validates that value through `public.verify_deriv_worker_secret`. The secret itself must never be committed or copied into documentation.
- `claim_deriv_scan` and `verify_deriv_worker_secret` are executable only by `service_role`.
- Row-level security is enabled on the four application tables: `deriv_scan_runs`, `deriv_market_candles`, `deriv_strategy_candidates`, and `deriv_worker_state`. Their table policies grant write access to `service_role`.
- The public read API consists of `get_latest_deriv_scan()`, `get_latest_deriv_candidates(row_limit)`, and `get_deriv_market_history(market_symbol, market_timeframe, row_limit)`. These are read-only `SECURITY DEFINER` functions with an empty search path. Candidate reads are clamped to 1–200 rows and limited to the latest scan. Market history is restricted to one syntactically valid symbol, five allowed timeframes, and 1–5,000 rows, returned oldest first. These RPCs are intentionally executable by `anon` and `authenticated` for the public dashboard and research laboratory.
- Supabase's security advisor therefore reports three warnings for public execution of these three read-only `SECURITY DEFINER` RPCs. Do not remove public execution without first replacing the dashboard's read paths. The worker-control RPCs are not public.

## Verified operational snapshot

At 2026-12-27 20:11 UTC (after the version-5 worker deployment):

- Cron job remained active on the 10-minute schedule. The 20:10 UTC invocation succeeded.
- Edge Function `scheduled-market-scan` is version 5 and ACTIVE. The 20:10 scan completed in about 85 seconds: 20/20 markets, 100/100 history requests, 20/20 tick requests, 500 strategy/timeframe evaluations, 0 failed tasks, 0 unusable quotes, 0 insufficient-history series, and 13 candidate rows. The 20:20 scan also completed successfully in about 77 seconds: 20/20 markets, 500 evaluations, 0 failed tasks, and 10 candidate rows.
- The latest scan's 13 candidates all had valid BUY/SELL level orientation and positive prices. Their displayed reward/risk ratios round to 1.8R–3.0R. This validates level construction only, not trade outcomes or profitability.
- The candle table now contains 113,198 rows across all 20 markets and five timeframes, occupying approximately 31 MB. Observed total rows by timeframe: M1 39,978; M15 39,980; H1 19,980; H4 5,980; D1 7,280. Every one of the 100 market/timeframe series has at least 299 bars (M1 min 1,998; M15 1,999; H1 999; H4 299; D1 364), and a continuity audit found zero missing intervals in all five timeframes. Deriv may return fewer bars than requested.
- The bounded public history RPC was applied and tested: `R_100/M1` returned 1,999 chronologically ordered rows, while an unsupported `M2` timeframe returned no rows. Its SQL clamps row limits to 1–5,000 and exposes only OHLC market data for one symbol/timeframe at a time.
- The configured history requests are up to 5,000 M1, 3,000 M15, 1,000 H1, 300 H4, and 1,000 D1 candles per market, with a 365-day retention window.
- Candidate rows remain `CANDIDATE_ONLY`; repeated observations and different strategies can overlap and must not be presented as unique executed trades.
- GitHub CI for merged commits `541c2815` and `542566b4` succeeded, including Deno type-checking of the Edge Function, engine tests, collector tests, and the Next.js build. The latest documentation-only main run also succeeded.
- Vercel production deployment for front-end commit `4114b415` remains `READY`. The later worker/docs commits did not change the frontend. PR #18 adds the server-history Laboratory UI, but Vercel's free daily deployment API quota returned HTTP 402 (`api-deployments-free-per-day`, retry after 24 hours); no paid upgrade or quota bypass was attempted. The new Supabase RPC is already live, and the UI change awaits a normal Vercel deployment after the quota resets. Vercel runtime error aggregation reported no errors in the last-hour check.
- All four application tables above had RLS enabled. The two Supabase security warnings remain limited to the intentionally public, read-only dashboard RPCs. The performance advisor's four unused legacy indexes remain informational and should not be dropped without longer observation.

## Strategy validation status

The extended collector has materially widened the history, but the sample is still uneven: the latest database snapshot contains about 2,000 bars per market for M1 and M15, 1,000 for H1, 300 for H4, and 364 for D1. That is enough to begin repeatable research runs, but not enough to declare strategies validated. An exploratory M1 outcome check is not a formal backtest: observations can overlap, execution costs and latency are not modelled, and higher-timeframe candidates need more forward outcomes. Do not publish a win rate or claim profitability from these data.

Before treating any strategy as validated, implement a repeatable walk-forward evaluation with:
- strictly chronological train/validation/test partitions and no look-ahead;
- deduplication and explicit handling of overlapping candidate exposures;
- spread, fees, slippage, execution delay, and missed/rejected entries;
- TP-first, SL-first, same-candle ambiguity, timeout, and missing-data outcomes;
- per-market, timeframe, strategy, and market-regime reporting;
- expectancy in R, profit factor, drawdown, sample size, and confidence intervals.

## Deployment and migration caveat

The deployed Edge Function source is tracked in `supabase/functions/scheduled-market-scan/index.ts`. The new bounded market-history RPC is tracked by `supabase/migrations/20261227201545_add_public_market_history_rpc.sql` and was applied incrementally to the live project. However, the live Supabase project reports 11 applied migrations while the repository still does not contain the complete historical `supabase/migrations/` sequence. The full database schema is therefore not yet reproducible from Git alone. Do not reset or bootstrap the live project from this repository until the missing migration history has been reconstructed and reviewed.

## Routine checks

1. Confirm the cron job remains active and inspect `cron.job_run_details` for the last 24 hours. Compare cron invocations with `public.deriv_scan_runs`; they are separate records.
2. Check the latest scan's status, markets scanned, failed tasks, candidate count, and duration.
3. Check Supabase security, performance, and health issues. Treat the two public read-RPC warnings as intentional only while their definitions and grants remain as documented above.
4. Check the Vercel production deployment and runtime errors for the same time window.
5. Keep all API keys, service-role keys, Vault secrets, and worker secrets outside Git and logs.

The system is analysis-only. No live order execution is part of this project.
