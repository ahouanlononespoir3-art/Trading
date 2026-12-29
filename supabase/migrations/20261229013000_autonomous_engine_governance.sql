-- Independent autonomous research registries for DERIV and QUANT 1.
-- This migration is intentionally not applied to production by this change.
create table if not exists public.autonomous_engine_state (
  engine_id text primary key check (engine_id in ('DERIV', 'QUANT_1')),
  enabled boolean not null default true,
  status text not null default 'idle' check (status in ('idle','running','degraded','paused')),
  last_started_at timestamptz,
  last_completed_at timestamptz,
  last_error text,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.autonomous_research_runs (
  id uuid primary key default gen_random_uuid(),
  engine_id text not null check (engine_id in ('DERIV', 'QUANT_1')),
  status text not null default 'running' check (status in ('running','completed','partial','failed','skipped')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  markets_total integer not null default 0 check (markets_total >= 0),
  markets_scanned integer not null default 0 check (markets_scanned >= 0),
  tasks_total integer not null default 0 check (tasks_total >= 0),
  tasks_failed integer not null default 0 check (tasks_failed >= 0),
  candidates_generated integer not null default 0 check (candidates_generated >= 0),
  candidates_approved integer not null default 0 check (candidates_approved >= 0),
  metadata jsonb not null default '{}'::jsonb
);
create index if not exists autonomous_research_runs_engine_started_idx
  on public.autonomous_research_runs (engine_id, started_at desc);

create table if not exists public.autonomous_strategies (
  id uuid primary key default gen_random_uuid(),
  engine_id text not null check (engine_id in ('DERIV', 'QUANT_1')),
  strategy_key text not null,
  version integer not null check (version > 0),
  family text not null,
  parameters jsonb not null,
  status text not null default 'discovered'
    check (status in ('discovered','backtesting','validated','paper','active','suspended','rejected','retired')),
  discovery_metrics jsonb not null default '{}'::jsonb,
  validation_metrics jsonb not null default '{}'::jsonb,
  holdout_metrics jsonb not null default '{}'::jsonb,
  stress_metrics jsonb not null default '{}'::jsonb,
  paper_metrics jsonb not null default '{}'::jsonb,
  approval_evidence jsonb not null default '{}'::jsonb,
  rejection_reasons jsonb not null default '[]'::jsonb,
  supersedes_id uuid references public.autonomous_strategies(id),
  discovered_at timestamptz not null default now(),
  activated_at timestamptz,
  suspended_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (engine_id, strategy_key, version)
);
create index if not exists autonomous_strategies_engine_status_idx
  on public.autonomous_strategies (engine_id, status, updated_at desc);
create unique index if not exists autonomous_strategies_one_active_version_idx
  on public.autonomous_strategies (engine_id, strategy_key) where status = 'active';

create table if not exists public.autonomous_model_versions (
  id uuid primary key default gen_random_uuid(),
  engine_id text not null check (engine_id in ('DERIV', 'QUANT_1')),
  model_key text not null,
  version integer not null check (version > 0),
  architecture jsonb not null,
  model_artifact jsonb not null default '{}'::jsonb,
  metrics jsonb not null default '{}'::jsonb,
  status text not null default 'research'
    check (status in ('research','validated','paper','active','suspended','rejected','retired')),
  approval_evidence jsonb not null default '{}'::jsonb,
  supersedes_id uuid references public.autonomous_model_versions(id),
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  suspended_at timestamptz,
  unique (engine_id, model_key, version)
);
create index if not exists autonomous_model_versions_engine_status_idx
  on public.autonomous_model_versions (engine_id, status, created_at desc);

create table if not exists public.autonomous_research_events (
  id bigint generated always as identity primary key,
  engine_id text not null check (engine_id in ('DERIV', 'QUANT_1')),
  run_id uuid references public.autonomous_research_runs(id) on delete set null,
  strategy_id uuid references public.autonomous_strategies(id) on delete set null,
  model_id uuid references public.autonomous_model_versions(id) on delete set null,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (num_nonnulls(strategy_id, model_id) <= 1)
);
create index if not exists autonomous_research_events_engine_created_idx
  on public.autonomous_research_events (engine_id, created_at desc);

insert into public.autonomous_engine_state (engine_id, settings)
values
  ('DERIV', '{"research_enabled":true,"paper_required":true,"automatic_promotion":true,"live_orders":false}'::jsonb),
  ('QUANT_1', '{"research_enabled":true,"paper_required":true,"automatic_promotion":true,"live_orders":false}'::jsonb)
on conflict (engine_id) do nothing;

alter table public.autonomous_engine_state enable row level security;
alter table public.autonomous_research_runs enable row level security;
alter table public.autonomous_strategies enable row level security;
alter table public.autonomous_model_versions enable row level security;
alter table public.autonomous_research_events enable row level security;

revoke all on public.autonomous_engine_state from anon, authenticated;
revoke all on public.autonomous_research_runs from anon, authenticated;
revoke all on public.autonomous_strategies from anon, authenticated;
revoke all on public.autonomous_model_versions from anon, authenticated;
revoke all on public.autonomous_research_events from anon, authenticated;
grant all on public.autonomous_engine_state to service_role;
grant all on public.autonomous_research_runs to service_role;
grant all on public.autonomous_strategies to service_role;
grant all on public.autonomous_model_versions to service_role;
grant all on public.autonomous_research_events to service_role;
grant usage, select on sequence public.autonomous_research_events_id_seq to service_role;
