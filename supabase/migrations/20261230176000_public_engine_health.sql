-- Sanitized engine health is visible only to the authenticated owner.
create or replace function public.get_public_engine_health(p_engine_id text)
returns jsonb
language sql stable security definer set search_path=''
as $function$
 select jsonb_build_object(
  'engine_id',s.engine_id,
  'enabled',s.enabled,
  'status',s.status,
  'last_started_at',s.last_started_at,
  'last_completed_at',s.last_completed_at,
  'updated_at',s.updated_at,
  'has_error',s.last_error is not null
 )
 from public.autonomous_engine_state s
 where p_engine_id in ('DERIV','QUANT_1')
  and s.engine_id=p_engine_id
  and private.is_virtual_portfolio_owner(p_engine_id)
 limit 1;
$function$;
revoke all on function public.get_public_engine_health(text) from public,anon;
grant execute on function public.get_public_engine_health(text) to authenticated;
