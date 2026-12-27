# Supabase Edge Function: scheduled-market-scan

This directory contains the source currently deployed to the Supabase project `deriv-intelligence`.

- Deployed function version when this source was copied: **3**
- Function status: **ACTIVE**
- JWT verification: **disabled at the platform layer**; the handler performs its own authentication.
- Authentication: requests must include `x-worker-secret`. The value is verified through `public.verify_deriv_worker_secret`; the secret itself is stored in Supabase Vault and must never be committed here.
- Trigger: Supabase Cron job `deriv-intelligence-automatic-scan`, every 10 minutes.
- Scope: reads public Deriv market data and writes scan results and historical candles to Supabase. It does not place trades or execute orders.
- Output status: every result is stored as `CANDIDATE_ONLY`, not as a validated or executable trading signal.

## Deployment notes

Deploy this folder with the Supabase CLI or dashboard only after reviewing the source. Keep `verify_jwt=false` only while the handler's worker-secret verification remains active. Configure secrets in Supabase project secrets/Vault; never add service-role keys or worker secrets to this repository.

The production database has a remote migration history. This source snapshot does not recreate the database schema or replace the full migration history. Do not treat this folder alone as a fresh-project bootstrap.
