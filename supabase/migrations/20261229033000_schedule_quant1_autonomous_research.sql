-- QUANT 1 research runs independently of the web app and DERIV scanner.
select cron.schedule(
  'quant1-autonomous-research-every-15-minutes',
  '*/15 * * * *',
  $job$
    select net.http_post(
      url := 'https://dzpikhxicqzbdkqfuamw.supabase.co/functions/v1/quant-autonomous-research',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-worker-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'deriv_worker_secret')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 120000
    );
  $job$
);
