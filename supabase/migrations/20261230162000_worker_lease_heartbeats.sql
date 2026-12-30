-- Replace the short Deriv lock timeout with a tokenized renewable lease.
alter table public.deriv_worker_state
 add column if not exists lease_token uuid,
 add column if not exists lease_expires_at timestamptz;
update public.deriv_worker_state set lease_token=null,lease_expires_at=null where id=1;
drop function if exists public.claim_deriv_scan();
create function public.claim_deriv_scan()
returns uuid language plpgsql security definer set search_path=''
as $function$
declare token uuid:=gen_random_uuid();
begin
 update public.deriv_worker_state
 set lease_token=token,lease_expires_at=now()+interval '12 minutes',last_started_at=now()
 where id=1 and (lease_expires_at is null or lease_expires_at<now());
 if not found then return null; end if;
 return token;
end;
$function$;
revoke all on function public.claim_deriv_scan() from public,anon,authenticated;
grant execute on function public.claim_deriv_scan() to service_role;

create or replace function public.heartbeat_deriv_scan(p_lease_token uuid)
returns boolean language plpgsql security definer set search_path=''
as $function$
begin
 update public.deriv_worker_state
 set lease_expires_at=now()+interval '12 minutes',last_started_at=now()
 where id=1 and lease_token=p_lease_token and lease_expires_at>now();
 return found;
end;
$function$;
revoke all on function public.heartbeat_deriv_scan(uuid) from public,anon,authenticated;
grant execute on function public.heartbeat_deriv_scan(uuid) to service_role;

create or replace function public.release_deriv_scan(p_lease_token uuid)
returns boolean language plpgsql security definer set search_path=''
as $function$
begin
 update public.deriv_worker_state
 set lease_token=null,lease_expires_at=null
 where id=1 and lease_token=p_lease_token;
 return found;
end;
$function$;
revoke all on function public.release_deriv_scan(uuid) from public,anon,authenticated;
grant execute on function public.release_deriv_scan(uuid) to service_role;

-- QUANT claims atomically and cannot steal a still-running lease merely because
-- the watchdog marked a long-running cycle as degraded.
create or replace function public.claim_quant1_research()
returns setof public.autonomous_engine_state
language plpgsql security definer set search_path=''
as $function$
begin
 return query
 update public.autonomous_engine_state
 set status='running',last_started_at=now(),last_error=null,updated_at=now()
 where engine_id='QUANT_1' and enabled=true and (
  status='idle'
  or (status='degraded' and last_completed_at is not null and last_started_at is not null and last_completed_at>=last_started_at)
  or (status in ('running','degraded') and (last_started_at is null or last_started_at<now()-interval '45 minutes'))
 )
 returning *;
end;
$function$;
revoke all on function public.claim_quant1_research() from public,anon,authenticated;
grant execute on function public.claim_quant1_research() to service_role;
