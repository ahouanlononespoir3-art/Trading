do $$
declare j record;
begin
 for j in select jobid from cron.job where jobname='telegram-outbox-dispatcher-every-5-minutes'
 loop perform cron.unschedule(j.jobid); end loop;
end $$;
select cron.schedule(
 'telegram-outbox-dispatcher-every-5-minutes',
 '*/5 * * * *',
 $job$
  select net.http_post(
   url := (select decrypted_secret from vault.decrypted_secrets where name='deriv_worker_project_url') || '/functions/v1/telegram-outbox-dispatcher',
   headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',(select decrypted_secret from vault.decrypted_secrets where name='deriv_worker_secret')),
   body := '{}'::jsonb,
   timeout_milliseconds := 30000
  );
 $job$
);
