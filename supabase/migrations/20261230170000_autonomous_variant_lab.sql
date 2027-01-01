create table if not exists public.autonomous_strategy_variant_runs(
 id uuid primary key default gen_random_uuid(),
 engine_id text not null check(engine_id in ('DERIV','QUANT_1')),
 run_id uuid not null,
 symbol text not null,
 timeframe text not null,
 variant_id text not null,
 family text not null,
 parameters jsonb not null default '{}'::jsonb,
 discovery_metrics jsonb not null default '{}'::jsonb,
 validation_metrics jsonb not null default '{}'::jsonb,
 holdout_metrics jsonb not null default '{}'::jsonb,
 stressed_holdout_metrics jsonb not null default '{}'::jsonb,
 approved boolean not null default false,
 selected boolean not null default false,
 rejection_reasons jsonb not null default '[]'::jsonb,
 created_at timestamptz not null default now(),
 unique(engine_id,run_id,symbol,timeframe,variant_id)
);
create index if not exists autonomous_strategy_variant_runs_latest
 on public.autonomous_strategy_variant_runs(engine_id,symbol,timeframe,created_at desc);
alter table public.autonomous_strategy_variant_runs enable row level security;
revoke all on public.autonomous_strategy_variant_runs from public,anon,authenticated;
grant select,insert,update,delete on public.autonomous_strategy_variant_runs to service_role;

drop function if exists public.get_variant_lab_market_series(integer);
create function public.get_variant_lab_market_series(p_symbol_limit integer default 20)
returns table(symbol text,timeframe text,candles jsonb)
language sql stable security definer set search_path=''
as $function$
 with latest_symbols as (
  select c.symbol,max(c.candle_at) as latest
  from public.deriv_market_candles c
  where c.timeframe in ('M15','H1')
  group by c.symbol
  having max(c.candle_at)>now()-interval '24 hours'
  order by max(c.candle_at) desc
  limit greatest(1,least(30,coalesce(p_symbol_limit,20)))
 ), ranked as (
  select c.symbol,c.timeframe,c.candle_at,c.open,c.high,c.low,c.close,
   row_number() over(partition by c.symbol,c.timeframe order by c.candle_at desc) as rn
  from public.deriv_market_candles c
  join latest_symbols s on s.symbol=c.symbol
  where c.timeframe in ('M15','H1')
 )
 select r.symbol,r.timeframe,
  jsonb_agg(jsonb_build_object('epoch',extract(epoch from r.candle_at)::bigint,'open',r.open,'high',r.high,'low',r.low,'close',r.close) order by r.candle_at) as candles
 from ranked r where r.rn<=500 group by r.symbol,r.timeframe order by r.symbol,r.timeframe;
$function$;
revoke all on function public.get_variant_lab_market_series(integer) from public,anon,authenticated;
grant execute on function public.get_variant_lab_market_series(integer) to service_role;

do $$
declare j record;
begin
 for j in select jobid from cron.job where jobname='autonomous-variant-lab-every-15-minutes'
 loop perform cron.unschedule(j.jobid); end loop;
end $$;
select cron.schedule(
 'autonomous-variant-lab-every-15-minutes',
 '*/15 * * * *',
 $job$
  select net.http_post(
   url := (select decrypted_secret from vault.decrypted_secrets where name='deriv_worker_project_url') || '/functions/v1/autonomous-variant-lab',
   headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',(select decrypted_secret from vault.decrypted_secrets where name='deriv_worker_secret')),
   body := '{}'::jsonb,
   timeout_milliseconds := 120000
  );
 $job$
);
