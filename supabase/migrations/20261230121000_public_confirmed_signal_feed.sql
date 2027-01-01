-- Read-only public feed for confirmed, unexpired signals. Candidate/research rows are never exposed.
create or replace function public.get_public_confirmed_signals(p_engine_id text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'symbol', s.symbol,
    'side', s.side,
    'entry', s.entry,
    'stop_loss', s.stop_loss,
    'take_profit', s.take_profit,
    'strategy_key', s.strategy_key,
    'strategy_version', s.strategy_version,
    'confirmed_at', s.confirmed_at,
    'expires_at', s.expires_at
  ) order by s.confirmed_at desc), '[]'::jsonb)
  from public.engine_confirmed_signals s
  where p_engine_id in ('DERIV','QUANT_1')
    and s.engine_id = p_engine_id
    and s.status = 'CONFIRMED'
    and (s.expires_at is null or s.expires_at > now());
$function$;
revoke all on function public.get_public_confirmed_signals(text) from public;
grant execute on function public.get_public_confirmed_signals(text) to anon, authenticated;
