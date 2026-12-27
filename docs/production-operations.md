# Production operations — Deriv Intelligence

Last verified: 2026-12-27 20:51 UTC. This is an operational snapshot, not a performance claim.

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

At 2026-12-27 20:51 UTC (after the version-8 worker deployment):

- Cron job remains active on the 10-minute schedule. The 20:50 UTC invocation succeeded.
- Edge Function `scheduled-market-scan` is version 8 and ACTIVE. Its 20:50 scan completed in 74.3 seconds: 20/20 markets, 100/100 history requests, 20/20 fresh tick requests, 500 strategy/timeframe evaluations, 0 failed tasks, 0 stale timeframes, 0 insufficient series, 0 invalid series, and 12 candidate rows.
- The 20:50 scan ignored 20 malformed boundary series, all D1 (one per market), while retaining the remaining continuous and fresh D1 history. M1, M15, H1 and H4 had no invalid or insufficient series. This resolved the 100 failed D1 evaluations seen in the two preceding partial scans.
- The 20:50 scan's 12 candidates all had valid BUY/SELL level orientation, positive entry/SL/TP values, and reward/risk ratios between 1.8R and 3.0R. This validates level construction only, not profitability.
- Across the last six hours, 26 scans completed with an average duration of 44.2 seconds, covering 520 market scans and 13,000 strategy/timeframe evaluations with zero failed evaluations in those completed scans. Two earlier strict-history-validation scans were partial (200 failed evaluations combined); the version-8 scan completed cleanly.
- The candle table covers all 20 markets across all five timeframes. Per-market stored history currently ranges from 2,038–2,039 M1 bars, 2,002 M15 bars, 999 H1 bars, 299 H4 bars, and 364 D1 bars. A continuity audit found no gaps in the stored valid series.
- The bounded history RPC was verified for `R_100`: 2,000 M1, 2,000 M15, 999 H1, 299 H4, and 364 D1 rows, in chronological order. Unsupported timeframes return no rows; row limits remain clamped to 1–5,000.
- Candidate rows remain `CANDIDATE_ONLY`; overlapping strategy observations are not unique executed trades.
- GitHub CI succeeded for the merged scanner, history, UI diagnostics, and backtest changes, including Deno type-checking, engine/backtest tests, collector tests, and the Next.js build. Synthetic backtest tests now cover TP-first, SL-first, same-candle ambiguity, and expiry.
- Vercel production deployment `dpl_BPnyxm8f4CowiKJZcMk55uHLBJP4` is `READY` and serves commit `d4465e4`, with the Laboratory and general scan diagnostics live at the production aliases. The newest main commit `c517f329` (which adds boundary-row diagnostics) has a Vercel failure status due to the free build/deployment rate limit. Preview deployments were disabled to conserve quota; no paid upgrade or quota bypass was attempted. Vercel runtime error aggregation reported no errors in the last-hour check.
- Supabase security advisor reports three warnings for the intentionally public, read-only dashboard/history RPCs. The critical-issues check returned no issues. The four unused legacy indexes remain informational and should not be dropped without longer observation.
## Strategy validation status

The extended collector has materially widened the history, but the sample is still uneven: the latest database snapshot contains about 2,000 bars per market for M1 and M15, 1,000 for H1, 300 for H4, and 364 for D1. That is enough to begin repeatable research runs, but not enough to declare strategies validated. An exploratory M1 outcome check is not a formal backtest: observations can overlap, execution costs and latency are not modelled, and higher-timeframe candidates need more forward outcomes. Do not publish a win rate or claim profitability from these data.

The local research engine now provides a first repeated walk-forward layer:
- five chronologically disjoint test windows, with an expanding history available before each signal;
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
