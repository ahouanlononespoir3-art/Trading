-- Read-only, bounded access to stored public market candles for the exploratory backtest.
-- The underlying table remains private behind RLS; this RPC returns one selected market/timeframe only.

create or replace function public.get_deriv_market_history(
  market_symbol text,
  market_timeframe text,
  row_limit integer default 1000
)
returns table (
  symbol text,
  timeframe text,
  candle_at timestamptz,
  open numeric,
  high numeric,
  low numeric,
  close numeric
)
language sql
stable
security definer
set search_path = ''
as $function$
  select history.symbol,
         history.timeframe,
         history.candle_at,
         history.open,
         history.high,
         history.low,
         history.close
  from (
    select c.symbol,
           c.timeframe,
           c.candle_at,
           c.open,
           c.high,
           c.low,
           c.close
    from public.deriv_market_candles as c
    where c.symbol = market_symbol
      and c.timeframe = market_timeframe
      and market_timeframe in ('M1', 'M15', 'H1', 'H4', 'D1')
      and market_symbol ~ '^[A-Za-z0-9_]{2,30}$'
    order by c.candle_at desc
    limit least(greatest(coalesce(row_limit, 1000), 1), 5000)
  ) as history
  order by history.candle_at asc;
$function$;

revoke all on function public.get_deriv_market_history(text, text, integer) from public;
grant execute on function public.get_deriv_market_history(text, text, integer) to anon, authenticated;

comment on function public.get_deriv_market_history(text, text, integer)
is 'Bounded read-only market candle history for the public exploratory backtest. Returns at most 5000 candles for one symbol and allowed timeframe, ordered oldest first.';
