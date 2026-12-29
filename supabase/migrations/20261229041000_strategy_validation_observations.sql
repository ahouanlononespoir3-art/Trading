-- Durable outcome ledger for autonomous strategy validation.
create table if not exists public.autonomous_strategy_observations (
  id bigint generated always as identity primary key,
  engine_id text not null check (engine_id in ('DERIV','QUANT_1')),
  strategy_id uuid not null references public.autonomous_strategies(id) on delete cascade,
  source_table text not null check (source_table in ('deriv_strategy_candidates','quant1_research_candidates')),
  source_candidate_id bigint not null,
  symbol text not null,
  timeframe text not null,
  direction text not null check (direction in ('long','short','BUY','SELL')),
  entry numeric(30,12) not null,
  stop_loss numeric(30,12) not null,
  take_profit numeric(30,12) not null,
  candidate_at timestamptz not null,
  outcome text not null check (outcome in ('TP','SL','AMBIGUOUS','TIMEOUT','PENDING','INVALID')),
  result_r numeric(18,8),
  bars_to_resolution integer,
  resolved_at timestamptz,
  data_quality text not null default 'PASS' check (data_quality in ('PASS','GAP','STALE','INVALID')),
  created_at timestamptz not null default now(),
  unique (engine_id, source_table, source_candidate_id)
);
create index if not exists autonomous_strategy_observations_strategy_time_idx
  on public.autonomous_strategy_observations(engine_id,strategy_id,candidate_at);
alter table public.autonomous_strategy_observations enable row level security;
revoke all on public.autonomous_strategy_observations from anon, authenticated;
grant all on public.autonomous_strategy_observations to service_role;
update public.autonomous_engine_state
set settings=jsonb_set(coalesce(settings,'{}'::jsonb),'{automatic_promotion}','false'::jsonb,true),updated_at=now()
where engine_id in ('DERIV','QUANT_1');
