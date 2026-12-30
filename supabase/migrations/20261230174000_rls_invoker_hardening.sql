-- Owner-scoped tables are readable only through RLS; worker mutations remain service-role only.
grant execute on function private.is_virtual_portfolio_owner(text) to authenticated;
grant select on public.virtual_portfolios,public.virtual_positions to authenticated;
alter table public.virtual_portfolio_equity_snapshots enable row level security;
drop policy if exists virtual_portfolio_equity_snapshots_owner_select on public.virtual_portfolio_equity_snapshots;
create policy virtual_portfolio_equity_snapshots_owner_select on public.virtual_portfolio_equity_snapshots
 for select to authenticated using(private.is_virtual_portfolio_owner(engine_id));
grant select on public.virtual_portfolio_equity_snapshots to authenticated;

alter table public.autonomous_strategies enable row level security;
drop policy if exists autonomous_strategies_owner_select on public.autonomous_strategies;
create policy autonomous_strategies_owner_select on public.autonomous_strategies
 for select to authenticated using(private.is_virtual_portfolio_owner(engine_id));
grant select on public.autonomous_strategies to authenticated;

alter table public.autonomous_strategy_paper_trades enable row level security;
drop policy if exists autonomous_strategy_paper_trades_owner_select on public.autonomous_strategy_paper_trades;
create policy autonomous_strategy_paper_trades_owner_select on public.autonomous_strategy_paper_trades
 for select to authenticated using(private.is_virtual_portfolio_owner(engine_id));
grant select on public.autonomous_strategy_paper_trades to authenticated;

-- Public signal feed exposes only safe signal fields, and only while a signal is confirmed and unexpired.
alter table public.engine_confirmed_signals enable row level security;
drop policy if exists engine_confirmed_signals_public_confirmed_select on public.engine_confirmed_signals;
create policy engine_confirmed_signals_public_confirmed_select on public.engine_confirmed_signals
 for select to anon,authenticated using(status='CONFIRMED' and (expires_at is null or expires_at>now()));
revoke all on public.engine_confirmed_signals from public,anon,authenticated;
grant select(engine_id,status,symbol,side,entry,stop_loss,take_profit,strategy_key,strategy_version,confirmed_at,expires_at)
 on public.engine_confirmed_signals to anon,authenticated;

create or replace function public.get_public_confirmed_signals(p_engine_id text)
returns table(symbol text,side text,entry numeric,stop_loss numeric,take_profit numeric,
 strategy_key text,strategy_version integer,confirmed_at timestamptz,expires_at timestamptz)
language sql stable security invoker set search_path=''
as $function$
 select s.symbol,s.side,s.entry,s.stop_loss,s.take_profit,s.strategy_key,s.strategy_version,s.confirmed_at,s.expires_at
 from public.engine_confirmed_signals s
 where p_engine_id in ('DERIV','QUANT_1') and s.engine_id=p_engine_id
  and s.status='CONFIRMED' and (s.expires_at is null or s.expires_at>now())
 order by s.confirmed_at desc limit 100;
$function$;
revoke all on function public.get_public_confirmed_signals(text) from public;
grant execute on function public.get_public_confirmed_signals(text) to anon,authenticated;

-- Keep raw market tables service-role only; expose a bounded public read helper.
create or replace function private.get_deriv_market_history_internal(market_symbol text,market_timeframe text,row_limit integer default 1000)
returns table(symbol text,timeframe text,candle_at timestamptz,open numeric,high numeric,low numeric,close numeric)
language sql stable security definer set search_path=''
as $function$
 select history.symbol,history.timeframe,history.candle_at,history.open,history.high,history.low,history.close
 from (
  select c.symbol,c.timeframe,c.candle_at,c.open,c.high,c.low,c.close
  from public.deriv_market_candles c
  where c.symbol=market_symbol and c.timeframe=market_timeframe
   and market_timeframe in ('M1','M15','H1','H4','D1')
   and market_symbol ~ '^[A-Za-z0-9_]{2,30}

-- The portfolio RPCs are invoker functions. RLS enforces the owner boundary.
create or replace function public.get_public_virtual_portfolio(p_engine_id text)
returns jsonb language sql stable security invoker set search_path=''
as $function$
 select jsonb_build_object(
  'portfolio',(select jsonb_build_object('engine_id',p.engine_id,'initial_capital',p.initial_capital,'currency',p.currency,
   'realized_pnl',p.realized_pnl,'updated_at',p.updated_at,'equity',coalesce(s.equity,p.initial_capital+p.realized_pnl),
   'peak_equity',coalesce(s.peak_equity,p.initial_capital+p.realized_pnl),'drawdown_percent',coalesce(s.drawdown_percent,0),
   'open_risk',coalesce(s.open_risk,0),'open_positions',coalesce(s.open_positions,0),
   'risk_limit_percent',coalesce(s.risk_limit_percent,2),'snapshot_at',s.captured_minute)
   from public.virtual_portfolios p left join lateral
    (select * from public.virtual_portfolio_equity_snapshots x where x.engine_id=p.engine_id order by x.captured_minute desc limit 1) s on true
   where p.engine_id=p_engine_id limit 1),
  'positions',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'symbol',v.symbol,'side',v.side,'entry',v.entry,
   'stop_loss',v.stop_loss,'take_profit',v.take_profit,'current_price',v.current_price,'floating_pnl',v.floating_pnl,
   'realized_pnl',v.realized_pnl,'exposure_value',abs(v.entry*v.quantity*v.point_value),
   'risk_to_stop',abs(v.entry-v.stop_loss)*v.quantity*v.point_value,'status',v.status,
   'market_regime',v.market_regime,'regime_confidence',v.regime_confidence,
   'opened_at',v.opened_at,'closed_at',v.closed_at,'close_price',v.close_price,'close_reason',v.close_reason)
   order by v.opened_at desc) from public.virtual_positions v
   where v.engine_id=p_engine_id and v.status in ('OPEN','CLOSED_TP','CLOSED_SL','CLOSED_OTHER')),'[]'::jsonb)
 )
 where p_engine_id in ('DERIV','QUANT_1') and private.is_virtual_portfolio_owner(p_engine_id);
$function$;
revoke all on function public.get_public_virtual_portfolio(text) from public,anon,authenticated;
grant execute on function public.get_public_virtual_portfolio(text) to authenticated;

create or replace function public.get_public_engine_market_performance()
returns jsonb language sql stable security invoker set search_path=''
as $function$
 with resolved as (
  select o.engine_id,o.strategy_id,coalesce(s.strategy_key,'unknown') as strategy_key,
   coalesce(s.version,0) as strategy_version,o.symbol,o.timeframe,o.market_regime,o.candidate_at,o.result_r::numeric as result_r
  from public.autonomous_strategy_paper_trades o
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
revoke all on function public.get_public_engine_market_performance() from public,anon,authenticated;
grant execute on function public.get_public_engine_market_performance() to authenticated;

-- Internal research diagnostics are service-role only.
revoke all on function public.get_latest_deriv_candidates(integer) from public,anon,authenticated;
revoke all on function public.get_latest_quant1_candidates(integer) from public,anon,authenticated;
revoke all on function public.get_latest_deriv_scan() from public,anon,authenticated;

  order by c.candle_at desc limit least(greatest(coalesce(row_limit,1000),1),5000)
 ) history order by history.candle_at asc;
$function$;
revoke all on function private.get_deriv_market_history_internal(text,text,integer) from public;
grant execute on function private.get_deriv_market_history_internal(text,text,integer) to anon,authenticated;

create or replace function public.get_deriv_market_history(market_symbol text,market_timeframe text,row_limit integer default 1000)
returns table(symbol text,timeframe text,candle_at timestamptz,open numeric,high numeric,low numeric,close numeric)
language sql stable security invoker set search_path=''
as $function$
 select * from private.get_deriv_market_history_internal(market_symbol,market_timeframe,row_limit);
$function$;
revoke all on function public.get_deriv_market_history(text,text,integer) from public;
grant execute on function public.get_deriv_market_history(text,text,integer) to anon,authenticated;

-- The portfolio RPCs are invoker functions. RLS enforces the owner boundary.
create or replace function public.get_public_virtual_portfolio(p_engine_id text)
returns jsonb language sql stable security invoker set search_path=''
as $function$
 select jsonb_build_object(
  'portfolio',(select jsonb_build_object('engine_id',p.engine_id,'initial_capital',p.initial_capital,'currency',p.currency,
   'realized_pnl',p.realized_pnl,'updated_at',p.updated_at,'equity',coalesce(s.equity,p.initial_capital+p.realized_pnl),
   'peak_equity',coalesce(s.peak_equity,p.initial_capital+p.realized_pnl),'drawdown_percent',coalesce(s.drawdown_percent,0),
   'open_risk',coalesce(s.open_risk,0),'open_positions',coalesce(s.open_positions,0),
   'risk_limit_percent',coalesce(s.risk_limit_percent,2),'snapshot_at',s.captured_minute)
   from public.virtual_portfolios p left join lateral
    (select * from public.virtual_portfolio_equity_snapshots x where x.engine_id=p.engine_id order by x.captured_minute desc limit 1) s on true
   where p.engine_id=p_engine_id limit 1),
  'positions',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'symbol',v.symbol,'side',v.side,'entry',v.entry,
   'stop_loss',v.stop_loss,'take_profit',v.take_profit,'current_price',v.current_price,'floating_pnl',v.floating_pnl,
   'realized_pnl',v.realized_pnl,'exposure_value',abs(v.entry*v.quantity*v.point_value),
   'risk_to_stop',abs(v.entry-v.stop_loss)*v.quantity*v.point_value,'status',v.status,
   'market_regime',v.market_regime,'regime_confidence',v.regime_confidence,
   'opened_at',v.opened_at,'closed_at',v.closed_at,'close_price',v.close_price,'close_reason',v.close_reason)
   order by v.opened_at desc) from public.virtual_positions v
   where v.engine_id=p_engine_id and v.status in ('OPEN','CLOSED_TP','CLOSED_SL','CLOSED_OTHER')),'[]'::jsonb)
 )
 where p_engine_id in ('DERIV','QUANT_1') and private.is_virtual_portfolio_owner(p_engine_id);
$function$;
revoke all on function public.get_public_virtual_portfolio(text) from public,anon,authenticated;
grant execute on function public.get_public_virtual_portfolio(text) to authenticated;

create or replace function public.get_public_engine_market_performance()
returns jsonb language sql stable security invoker set search_path=''
as $function$
 with resolved as (
  select o.engine_id,o.strategy_id,coalesce(s.strategy_key,'unknown') as strategy_key,
   coalesce(s.version,0) as strategy_version,o.symbol,o.timeframe,o.market_regime,o.candidate_at,o.result_r::numeric as result_r
  from public.autonomous_strategy_paper_trades o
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
revoke all on function public.get_public_engine_market_performance() from public,anon,authenticated;
grant execute on function public.get_public_engine_market_performance() to authenticated;

-- Internal research diagnostics are service-role only.
revoke all on function public.get_latest_deriv_candidates(integer) from public,anon,authenticated;
revoke all on function public.get_latest_quant1_candidates(integer) from public,anon,authenticated;
revoke all on function public.get_latest_deriv_scan() from public,anon,authenticated;

grant execute on function public.get_latest_deriv_candidates(integer) to service_role;
grant execute on function public.get_latest_quant1_candidates(integer) to service_role;
grant execute on function public.get_latest_deriv_scan() to service_role;
