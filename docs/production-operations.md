# Production operations — Deriv Intelligence

Last verified: 2026-12-27 21:11 UTC. This is an operational snapshot, not a performance claim.

## Architecture

- The web app connects to Deriv's public WebSocket for live quotes and chart history. It does not place orders.
- A separate Supabase Edge Function, `scheduled-market-scan`, runs from the database cron job `deriv-intelligence-automatic-scan` every 10 minutes (`*/10 * * * *`).
- The worker resolves the configured market names against Deriv's live `active_symbols` catalogue. It does not fabricate symbol codes and skips ambiguous matches.
- For each resolved market it requests five closed-candle timeframes (M1, M15, H1, H4, D1) and evaluates five technical strategies. The worker requests up to 5,000 M1, 3,000 M15, 1,000 H1, 300 H4, and 1,000 D1 candles per market, subject to Deriv returning fewer bars. With 20 markets this is up to 500 strategy/timeframe evaluations per scan.
- Candle retention is 365 days. The D1 request is the only configured history request extending beyond 60 days (20 such requests per scan), staying below Deriv's separate 30-requests/minute history bucket. See [Deriv API rate limits](https://developers.deriv.com/docs/limits/) and [ticks_history count behavior](https://developers.deriv.com/comparison/ticks-history/).
- A scan is marked partial when a market has a missing/stale live quote, a timeframe returns fewer than 100 usable closed candles, or the usable closed-candle series contains malformed interior bars, gaps, duplicates, out-of-order timestamps, or stale history. Malformed leading/trailing boundary bars may be ignored only when the remaining valid segment is contiguous and fresh. Failed task counts represent the affected strategy/timeframe evaluations (five strategies per affected market/timeframe), not just failed HTTP requests.
- The Laboratory's backtest reads up to 2,000 stored candles for the selected market/timeframe through the bounded `get_deriv_market_history` RPC, with the local Deriv chart as fallback. The updated engine runs five disjoint chronological out-of-sample windows with expanding history and fixed strategy rules; the initial history is indicator warm-up, not model training. Spread, per-side slippage, and per-side commission can be entered as R-equivalent costs. All default to zero, which means those costs are not simulated until the operator supplies values measured from the actual account. This remains research tooling, not a broker execution simulator.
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

At 2026-12-27 21:11 UTC (scanner version 8 and repeated-walk-forward frontend release):

- The database cron job `deriv-intelligence-automatic-scan` remains active every 10 minutes.
- Supabase Edge Function `scheduled-market-scan` remains version 8 and ACTIVE.
- Latest completed scan verified: 21:10 UTC, scan ID `3834b5d2-f019-4e51-9a7e-5d6cb76f1a05`. It completed in 79.0 seconds with 20/20 markets, 100/100 history requests, 20/20 fresh tick requests, 500/500 strategy/timeframe evaluations, 0 failed tasks, 0 stale timeframes, 0 insufficient series, 0 invalid series, and 12 candidates.
- The 21:10 scan ignored 20 malformed boundary series, all D1 (one per market), while retaining the remaining continuous and fresh D1 history. M1, M15, H1 and H4 had no invalid or insufficient series.
- All 12 candidates from the 21:10 scan passed the geometric level checks: correct BUY/SELL orientation, positive entry/SL/TP, and reward/risk from 1.80R to 3.00R. This is level validation only, not evidence of profitability.
- The production frontend is now deployed and READY on Vercel: deployment `dpl_3Q7P5uVzYjmaJijK3JaTr1uihmgT`, commit `803f3f1`. Production aliases include `https://deriv-intelligence-trading.vercel.app`. This release contains the repeated walk-forward Laboratory, configurable R-equivalent costs, gap-aware stop fills, net metrics, and Wilson interval display.
- GitHub main CI for commit `803f3f1` completed successfully: Deno type-check, engine/backtest tests, Python collector tests, and Next.js production build all passed.
- The Vercel runtime-error aggregation returned no errors in the last-hour check. This is an aggregate check, not a browser end-to-end test.
- The Laboratory now evaluates five disjoint chronological test windows with expanding historical context. The strategy rules are fixed; there is no parameter fitting. Spread, per-side slippage, and per-side commission are entered manually in R-equivalent units and default to zero. Costs are deducted only for TP/SL-decided outcomes. Stop gaps use the adverse candle opening price; target gaps are conservatively capped at the TP.
- The Wilson 95% interval is descriptive and can be overconfident when observations are correlated or overlapping. Strategy signals from different strategies are still counted separately, not as one exposure-controlled portfolio.
- Candidate rows remain `CANDIDATE_ONLY`; no orders are sent to Deriv.
- Supabase security advisor reports three warnings for intentionally public, read-only dashboard/history RPCs. The critical-issues check returned no issues. Four unused legacy indexes remain informational.
- Supabase still reports 11 applied migrations while the repository does not contain the full historical migration sequence. Do not reset or bootstrap the live database from this repository.
## Strategy validation status

The database snapshot checked on 2026-12-27 21:45 UTC contains 115,138 candles across 20 symbols. Per-symbol coverage is approximately: M1 2,089 bars (about 1.4 days; newest 21:39 UTC), M15 2,005 bars (about 20 days; newest 21:15 UTC), H1 1,000 bars (about 41 days; newest 20:00 UTC), H4 299 bars (about 49 days; newest 16:00 UTC), and D1 364 bars (about one year; newest 2026-12-26). The history depth is therefore highly uneven and particularly short on M1; the presence of many rows must not be confused with many independent market regimes. These data are enough to run repeatable research mechanics, but not enough to declare strategies validated. An exploratory outcome check is not a formal backtest: observations can overlap, execution costs and latency are not modelled, and higher-timeframe candidates need more forward outcomes. Do not publish a win rate or claim profitability from these data.

The local research engine now provides a first repeated walk-forward layer:
- five chronologically disjoint test windows, with an expanding history available before each signal;
- each fold censors trade outcomes at its own end boundary: a trade still unresolved at that boundary remains OPEN and is excluded from decided metrics, rather than being resolved using candles from a later fold;
- fixed strategy rules, explicitly no fitting or optimization of parameters on the test windows;
- per-window and per-strategy counts, expectancy in R, profit factor, net R and drawdown;
- configurable round-trip spread, per-side slippage and per-side commission, all expressed in R-equivalent units and deducted from decided TP/SL trades only;
- adverse stop-gap fills at the candle opening price, while target-gap fills are conservatively capped at the TP level;
- Wilson 95% confidence intervals for the net-positive trade rate, with no interval shown when there are no decided trades; this interval is descriptive and may be overconfident when signals are correlated or overlapping;
- TP-first, SL-first, same-candle ambiguity, expiry, open and incomplete-history outcomes.

This is a material improvement, not full strategy validation. The cost inputs default to zero and must be populated from measured Deriv contract/account conditions; zero must never be interpreted as free execution. Remaining work before any performance claim:
- collect enough forward history across months and market regimes, especially H4/D1;
- validate the cost conversion against the exact Deriv contract, quote convention, stake and payout model (R-equivalent values are user-supplied assumptions, not broker quotes);
- model execution delay, missed/rejected entries, gaps and adverse fills;
- deduplicate signals into a realistic portfolio with explicit concurrency, capital allocation and exposure limits;
- add confidence intervals and robustness checks across market regimes;
- independently reproduce results on a separate untouched period and compare with a paper-trading journal.

## Deployment and migration caveat

The deployed Edge Function source is tracked in `supabase/functions/scheduled-market-scan/index.ts`. The new bounded market-history RPC is tracked by `supabase/migrations/20261227201545_add_public_market_history_rpc.sql` and was applied incrementally to the live project. However, the live Supabase project reports 11 applied migrations while the repository still does not contain the complete historical `supabase/migrations/` sequence. The full database schema is therefore not yet reproducible from Git alone. Do not reset or bootstrap the live project from this repository until the missing migration history has been reconstructed and reviewed.

## Routine checks

1. Confirm the cron job remains active and inspect `cron.job_run_details` for the last 24 hours. Compare cron invocations with `public.deriv_scan_runs`; they are separate records.
2. Check the latest scan's status, markets scanned, failed tasks, candidate count, and duration.
3. Check Supabase security, performance, and health issues. Treat the three public read-RPC warnings as intentional only while their definitions and grants remain as documented above.
4. Check the Vercel production deployment and runtime errors for the same time window.
5. Keep all API keys, service-role keys, Vault secrets, and worker secrets outside Git and logs.

The system is analysis-only. No live order execution is part of this project.
