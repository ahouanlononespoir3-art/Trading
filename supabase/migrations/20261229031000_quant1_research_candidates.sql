-- QUANT 1 research candidates are isolated from DERIV and never auto-promoted.
create table if not exists public.quant1_research_candidates (
  id bigint generated always as identity primary key,
  research_run_id uuid not null references public.autonomous_research_runs(id) on delete cascade,
  engine_id text not null default 'QUANT_1' check (engine_id = 'QUANT_1'),
  symbol text not null,
  market_name text not null,
  timeframe text not null check (timeframe in ('M15','H1','H4')),
  strategy_key text not null,
  direction text not null check (direction in ('BUY','SELL')),
  entry numeric(30,12) not null check (entry > 0),
  stop_loss numeric(30,12) not null check (stop_loss > 0),
  take_profit numeric(30,12) not null check (take_profit > 0),
  candle_at timestamptz not null,
  rationale jsonb not null default '[]'::jsonb,
  status text not null default 'RESEARCH_ONLY' check (status in ('RESEARCH_ONLY','VALIDATED','REJECTED','EXPIRED')),
  created_at timestamptz not null default now(),
  unique(research_run_id,symbol,timeframe,strategy_key,candle_at)
);
create index if not exists quant1_research_candidates_recent_idx on public.quant1_research_candidates(created_at desc,status);
alter table public.quant1_research_candidates enable row level security;
revoke all on public.quant1_research_candidates from anon,authenticated;
grant all on public.quant1_research_candidates to service_role;
