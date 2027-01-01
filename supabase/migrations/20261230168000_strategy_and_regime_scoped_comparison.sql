create or replace function public.get_public_engine_market_performance()
returns jsonb language sql stable security definer set search_path=''
as $function$
 with resolved as (
  select o.engine_id,o.strategy_id,coalesce(s.strategy_key,'unknown') as strategy_key,
   coalesce(s.version,0) as strategy_version,o.symbol,o.timeframe,o.market_regime,o.candidate_at,o.result_r::numeric as result_r
  from public.autonomous_strategy_observations o
  left join public.autonomous_strategies s on s.id=o.strategy_id and s.engine_id=o.engine_id
  where o.engine_id in ('DERIV','QUANT_1') and o.strategy_id is not null and o.outcome in ('TP','SL')
   and o.data_quality='PASS' and o.result_r is not null
   and ((o.engine_id='DERIV' and private.is_virtual_portfolio_owner('DERIV')) or (o.engine_id='QUANT_1' and private.is_virtual_portfolio_owner('QUANT_1')))
 ), curve as (
  select r.*,sum(r.result_r) over(partition by r.engine_id,r.strategy_id,r.symbol,r.timeframe,r.market_regime order by r.candidate_at rows unbounded preceding) as equity_r
  from resolved r
 ), peaks as (
  select c.*,greatest(0,max(c.equity_r) over(partition by c.engine_id,c.strategy_id,c.symbol,c.timeframe,c.market_regime order by c.candidate_at rows unbounded preceding)) as peak_r
  from curve c
 ), stats as (
  select engine_id,strategy_id,strategy_key,strategy_version,symbol,timeframe,market_regime,
   count(*)::integer as trades,count(*) filter(where result_r>0)::integer as wins,
   sum(result_r) as net_r,avg(result_r) as expectancy_r,
   case when sum(abs(result_r)) filter(where result_r<0)=0 then
    case when sum(result_r) filter(where result_r>0)>0 then 99::numeric else 0::numeric end
   else sum(result_r) filter(where result_r>0)/sum(abs(result_r)) filter(where result_r<0) end as profit_factor,
   max(peak_r-equity_r) as max_drawdown_r,max(candidate_at) as latest_observation
  from peaks group by engine_id,strategy_id,strategy_key,strategy_version,symbol,timeframe,market_regime
 )
 select coalesce(jsonb_agg(jsonb_build_object(
  'engine_id',engine_id,'strategy_id',strategy_id,'strategy_key',strategy_key,'strategy_version',strategy_version,
  'symbol',symbol,'timeframe',timeframe,'market_regime',market_regime,'trades',trades,'wins',wins,
  'win_rate',case when trades>0 then wins::numeric/trades else 0 end,'net_r',net_r,'expectancy_r',expectancy_r,
  'profit_factor',profit_factor,'max_drawdown_r',max_drawdown_r,'latest_observation',latest_observation,
  'sample_reliable',trades>=30
 ) order by symbol,strategy_key,timeframe,market_regime,engine_id),'[]'::jsonb) from stats;
$function$;
revoke all on function public.get_public_engine_market_performance() from public;
revoke all on function public.get_public_engine_market_performance() from anon;
grant execute on function public.get_public_engine_market_performance() to authenticated;
