create or replace function public.sync_trading_restore_sequences()
returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
 v_observations bigint;
 v_events bigint;
begin
 select coalesce(max(id),0) into v_observations from public.autonomous_strategy_observations;
 select coalesce(max(id),0) into v_events from public.autonomous_research_events;
 perform pg_catalog.setval('public.autonomous_strategy_observations_id_seq'::regclass,greatest(v_observations,1),v_observations>0);
 perform pg_catalog.setval('public.autonomous_research_events_id_seq'::regclass,greatest(v_events,1),v_events>0);
 return jsonb_build_object('observations_sequence',v_observations,'research_events_sequence',v_events);
end;
$function$;
revoke all on function public.sync_trading_restore_sequences() from public,anon,authenticated;
grant execute on function public.sync_trading_restore_sequences() to service_role;
