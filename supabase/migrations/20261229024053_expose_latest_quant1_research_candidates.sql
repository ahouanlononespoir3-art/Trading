-- Public, read-only exposure of QUANT 1's latest research-only candidates.
-- The function is pinned to QUANT_1 and never exposes DERIV or portfolio tables.
create or replace function public.get_latest_quant1_candidates(row_limit integer default 100)
returns table(
  id bigint,
  symbol text,
  market_name text,
  timeframe text,
  strategy_key text,
  direction text,
  entry numeric,
  stop_loss numeric,
  take_profit numeric,
  candle_at timestamptz,
  rationale jsonb,
  status text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path to ''
as $function$
  select c.id,c.symbol,c.market_name,c.timeframe,c.strategy_key,c.direction,
         c.entry,c.stop_loss,c.take_profit,c.candle_at,c.rationale,c.status,c.created_at
  from public.quant1_research_candidates as c
  where c.engine_id='QUANT_1'
    and c.research_run_id=(
      select r.id
      from public.autonomous_research_runs as r
      where r.engine_id='QUANT_1'
      order by r.started_at desc
      limit 1
    )
  order by c.created_at desc
  limit greatest(1,least(row_limit,100));
$function$;

revoke all on function public.get_latest_quant1_candidates(integer) from public,anon,authenticated;
grant execute on function public.get_latest_quant1_candidates(integer) to anon,authenticated;
