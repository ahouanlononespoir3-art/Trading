create table if not exists public.autonomous_engine_incidents (
  id uuid primary key default gen_random_uuid(),
  engine_id text not null check (engine_id in ('DERIV','QUANT_1')),
  code text not null,
  severity text not null check (severity in ('warning','critical')),
  message text not null,
  status text not null default 'open' check (status in ('open','resolved')),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  resolved_at timestamptz,
  occurrence_count integer not null default 1 check (occurrence_count > 0),
  details jsonb not null default '{}'::jsonb
);
create unique index if not exists autonomous_engine_incidents_one_open
  on public.autonomous_engine_incidents(engine_id,code) where status='open';
create index if not exists autonomous_engine_incidents_history
  on public.autonomous_engine_incidents(engine_id,last_seen_at desc);
alter table public.autonomous_engine_incidents enable row level security;
revoke all on public.autonomous_engine_incidents from public,anon,authenticated;
grant select,insert,update on public.autonomous_engine_incidents to service_role;

create or replace function public.record_autonomous_engine_incident(
 p_engine_id text,p_code text,p_severity text,p_message text,p_details jsonb default '{}'::jsonb
) returns uuid
language plpgsql security definer set search_path=''
as $function$
declare v_id uuid;
begin
 if p_engine_id not in ('DERIV','QUANT_1') or p_code is null or length(trim(p_code))<3 or
    p_severity not in ('warning','critical') or p_message is null then
   raise exception 'Incident invalide';
 end if;
 insert into public.autonomous_engine_incidents(engine_id,code,severity,message,details)
 values(p_engine_id,p_code,p_severity,left(p_message,500),coalesce(p_details,'{}'::jsonb))
 on conflict(engine_id,code) where status='open'
 do update set severity=excluded.severity,message=excluded.message,
   last_seen_at=now(),occurrence_count=public.autonomous_engine_incidents.occurrence_count+1,
   details=excluded.details
 returning id into v_id;
 return v_id;
end;
$function$;
revoke all on function public.record_autonomous_engine_incident(text,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.record_autonomous_engine_incident(text,text,text,text,jsonb) to service_role;

create or replace function public.resolve_autonomous_engine_incident(
 p_engine_id text,p_code text,p_details jsonb default '{}'::jsonb
) returns integer
language plpgsql security definer set search_path=''
as $function$
declare v_count integer;
begin
 if p_engine_id not in ('DERIV','QUANT_1') or p_code is null then raise exception 'Incident invalide'; end if;
 update public.autonomous_engine_incidents
 set status='resolved',resolved_at=now(),last_seen_at=now(),
     details=coalesce(details,'{}'::jsonb)||coalesce(p_details,'{}'::jsonb)
 where engine_id=p_engine_id and code=p_code and status='open';
 get diagnostics v_count = row_count;
 return v_count;
end;
$function$;
revoke all on function public.resolve_autonomous_engine_incident(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.resolve_autonomous_engine_incident(text,text,jsonb) to service_role;
