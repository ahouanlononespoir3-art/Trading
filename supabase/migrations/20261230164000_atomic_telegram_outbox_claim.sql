alter table public.telegram_notification_events add column if not exists locked_at timestamptz;
alter table public.telegram_notification_events drop constraint if exists telegram_notification_events_status_check;
alter table public.telegram_notification_events add constraint telegram_notification_events_status_check
 check(status in ('queued','sending','sent','failed','blocked_config'));

create or replace function public.claim_telegram_notification_events(p_limit integer default 50)
returns setof public.telegram_notification_events
language plpgsql security definer set search_path=''
as $function$
begin
 update public.telegram_notification_events
 set status='failed',locked_at=null,error_message='Delivery lease expired; safe retry'
 where status='sending' and locked_at<now()-interval '10 minutes';
 return query
 with picked as (
  select id from public.telegram_notification_events
  where status in ('queued','failed','blocked_config') and attempts<5
  order by created_at
  for update skip locked
  limit greatest(1,least(100,coalesce(p_limit,50)))
 )
 update public.telegram_notification_events e
 set status='sending',attempts=e.attempts+1,locked_at=now(),error_message=null
 from picked
 where e.id=picked.id
 returning e.*;
end;
$function$;
revoke all on function public.claim_telegram_notification_events(integer) from public,anon,authenticated;
grant execute on function public.claim_telegram_notification_events(integer) to service_role;


create or replace function public.claim_telegram_notification_event(
 p_engine_id text,p_event_type text,p_event_key text,p_message text
) returns setof public.telegram_notification_events
language plpgsql security definer set search_path=''
as $function$
begin
 update public.telegram_notification_events set status='failed',locked_at=null,
  error_message='Delivery lease expired; safe retry'
 where status='sending' and locked_at<now()-interval '10 minutes';
 insert into public.telegram_notification_events(engine_id,event_type,event_key,message,status,attempts)
 values(p_engine_id,p_event_type,p_event_key,left(p_message,4000),'queued',0)
 on conflict(engine_id,event_type,event_key) do nothing;
 return query
 update public.telegram_notification_events e
 set status='sending',attempts=e.attempts+1,locked_at=now(),error_message=null,message=left(p_message,4000)
 where e.engine_id=p_engine_id and e.event_type=p_event_type and e.event_key=p_event_key
  and e.status in ('queued','failed','blocked_config') and e.attempts<5
 returning e.*;
end;
$function$;
revoke all on function public.claim_telegram_notification_event(text,text,text,text) from public,anon,authenticated;
grant execute on function public.claim_telegram_notification_event(text,text,text,text) to service_role;
