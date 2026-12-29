-- Monitor paper positions independently of browser sessions.
-- Reuse the existing worker secret stored in Supabase Vault; never expose it to clients.
select cron.schedule(
  'virtual-portfolio-monitor-every-minute',
  '* * * * *',
  $job$
    select net.http_post(
      url := 'https://dzpikhxicqzbdkqfuamw.supabase.co/functions/v1/virtual-portfolio-monitor',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-worker-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'deriv_worker_secret')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 30000
    );
  $job$
);
