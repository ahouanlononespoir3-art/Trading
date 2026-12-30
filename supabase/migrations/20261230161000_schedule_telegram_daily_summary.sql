do $$
declare j record;
begin
 for j in select jobid from cron.job where jobname='telegram-daily-summary-daily'
 loop perform cron.unschedule(j.jobid); end loop;
end $$;
select cron.schedule(
 'telegram-daily-summary-daily',
 '0 23 * * *',
 $job$
  select net.http_post(
   url := (select decrypted_secret from vault.decrypted_secrets where name='deriv_worker_project_url') || '/functions/v1/telegram-daily-summary',
   headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',(select decrypted_secret from vault.decrypted_secrets where name='deriv_worker_secret')),
   body := '{}'::jsonb,
   timeout_milliseconds := 30000
  );
 $job$
);
