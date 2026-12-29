-- Persist strategy discovery from the independent DERIV and QUANT 1 candidate streams.
-- This worker only creates DISCOVERED records; promotion remains blocked until
-- independent backtest, holdout, stress, walk-forward and paper evidence exist.
select cron.schedule(
  'autonomous-strategy-discovery',
  '*/30 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'deriv_worker_project_url') || '/functions/v1/autonomous-strategy-discovery',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'x-worker-secret',(select decrypted_secret from vault.decrypted_secrets where name = 'deriv_worker_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);
