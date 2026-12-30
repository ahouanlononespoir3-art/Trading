insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('trading-backups','trading-backups',false,104857600,array['application/gzip','application/json'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

create table if not exists public.trading_backup_manifests(
 id uuid primary key default gen_random_uuid(),
 object_path text not null unique,
 sha256 text not null,
 compressed_bytes bigint not null default 0,
 row_counts jsonb not null default '{}'::jsonb,
 status text not null check(status in ('completed','failed')),
 error_message text,
 created_at timestamptz not null default now(),
 retention_until timestamptz not null default now()+interval '30 days'
);
create index if not exists trading_backup_manifests_retention on public.trading_backup_manifests(retention_until);
alter table public.trading_backup_manifests enable row level security;
revoke all on public.trading_backup_manifests from public,anon,authenticated;
grant select,insert,update,delete on public.trading_backup_manifests to service_role;

create table if not exists public.trading_backup_restore_events(
 id uuid primary key default gen_random_uuid(),
 backup_id uuid references public.trading_backup_manifests(id) on delete set null,
 status text not null check(status in ('dry_run','completed','failed')),
 row_counts jsonb not null default '{}'::jsonb,
 errors jsonb not null default '[]'::jsonb,
 created_at timestamptz not null default now()
);
alter table public.trading_backup_restore_events enable row level security;
revoke all on public.trading_backup_restore_events from public,anon,authenticated;
grant select,insert on public.trading_backup_restore_events to service_role;

do $$
declare j record;
begin
 for j in select jobid from cron.job where jobname='trading-application-backup-daily'
 loop perform cron.unschedule(j.jobid); end loop;
end $$;
select cron.schedule(
 'trading-application-backup-daily',
 '30 2 * * *',
 $job$
  select net.http_post(
   url := (select decrypted_secret from vault.decrypted_secrets where name='deriv_worker_project_url') || '/functions/v1/trading-backup',
   headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',(select decrypted_secret from vault.decrypted_secrets where name='deriv_worker_secret')),
   body := '{}'::jsonb,
   timeout_milliseconds := 120000
  );
 $job$
);
