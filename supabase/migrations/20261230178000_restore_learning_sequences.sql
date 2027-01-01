create or replace function public.sync_trading_restore_sequences()
returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
 v_observations bigint;
 v_events bigint;
 v_observations_last bigint;
 v_events_last bigint;
begin
 select coalesce(max(id),0) into v_observations from public.autonomous_strategy_observations;
 select coalesce(max(id),0) into v_events from public.autonomous_research_events;
 select pg_catalog.pg_sequence_last_value('public.autonomous_strategy_observations_id_seq'::regclass) into v_observations_last;
 select pg_catalog.pg_sequence_last_value('public.autonomous_research_events_id_seq'::regclass) into v_events_last;
 perform pg_catalog.setval('public.autonomous_strategy_observations_id_seq'::regclass,greatest(v_observations,coalesce(v_observations_last,1)),v_observations>0 or v_observations_last is not null);
 perform pg_catalog.setval('public.autonomous_research_events_id_seq'::regclass,greatest(v_events,coalesce(v_events_last,1)),v_events>0 or v_events_last is not null);
 return jsonb_build_object('observations_sequence',v_observations,'research_events_sequence',v_events);
end;
$function$;
revoke all on function public.sync_trading_restore_sequences() from public,anon,authenticated;
grant execute on function public.sync_trading_restore_sequences() to service_role;
