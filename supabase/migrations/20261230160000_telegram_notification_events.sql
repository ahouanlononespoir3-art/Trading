create table if not exists public.telegram_notification_events (
 id uuid primary key default gen_random_uuid(),
 engine_id text not null check(engine_id in ('DERIV','QUANT_1')),
 event_type text not null,
 event_key text not null,
 message text not null,
 status text not null default 'queued' check(status in ('queued','sent','failed','blocked_config')),
 attempts integer not null default 0 check(attempts>=0),
 telegram_message_id bigint,
 error_message text,
 created_at timestamptz not null default now(),
 sent_at timestamptz,
 unique(engine_id,event_type,event_key)
);
create index if not exists telegram_notification_events_recent
 on public.telegram_notification_events(engine_id,created_at desc);
alter table public.telegram_notification_events enable row level security;
revoke all on public.telegram_notification_events from public,anon,authenticated;
grant select,insert,update on public.telegram_notification_events to service_role;
