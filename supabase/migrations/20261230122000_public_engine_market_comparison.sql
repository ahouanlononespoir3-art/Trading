-- Aggregate only resolved research observations. Engine namespaces remain separate.
create or replace function public.get_public_engine_market_performance()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  with resolved as (
    select o.engine_id,o.symbol,o.candidate_at,o.result_r::numeric as result_r
    from public.autonomous_strategy_observations o
    where o.engine_id in ('DERIV','QUANT_1')
      and o.outcome in ('TP','SL')
      and o.data_quality = 'PASS'
      and o.result_r is not null
  ), curve as (
    select r.*,
      sum(r.result_r) over(partition by r.engine_id,r.symbol order by r.candidate_at rows unbounded preceding) as equity_r
    from resolved r
  ), peaks as (
    select c.*,
      greatest(0,max(c.equity_r) over(partition by c.engine_id,c.symbol order by c.candidate_at rows unbounded preceding)) as peak_r
    from curve c
  ), stats as (
    select engine_id,symbol,count(*)::integer as trades,
      count(*) filter(where result_r>0)::integer as wins,
      sum(result_r) as net_r,
      avg(result_r) as expectancy_r,
      case when sum(abs(result_r)) filter(where result_r<0)=0 then
        case when sum(result_r) filter(where result_r>0)>0 then 99::numeric else 0::numeric end
      else sum(result_r) filter(where result_r>0)/sum(abs(result_r)) filter(where result_r<0) end as profit_factor,
      max(peak_r-equity_r) as max_drawdown_r,
      max(candidate_at) as latest_observation
    from peaks group by engine_id,symbol
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'engine_id',engine_id,'symbol',symbol,'trades',trades,'wins',wins,
    'win_rate',case when trades>0 then wins::numeric/trades else 0 end,
    'net_r',net_r,'expectancy_r',expectancy_r,'profit_factor',profit_factor,
    'max_drawdown_r',max_drawdown_r,'latest_observation',latest_observation,
    'sample_reliable',trades>=30
  ) order by symbol,engine_id),'[]'::jsonb)
  from stats;
$function$;
revoke all on function public.get_public_engine_market_performance() from public;
grant execute on function public.get_public_engine_market_performance() to anon, authenticated;
