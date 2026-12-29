-- Separate paper portfolios for DERIV and QUANT 1. No real orders are sent.
create table if not exists public.virtual_portfolios (
  engine_id text primary key check (engine_id in ('DERIV','QUANT_1')),
  initial_capital numeric(24,8) not null check (initial_capital > 0),
  currency text not null default 'USD' check (currency in ('XOF','EUR','USD')),
  realized_pnl numeric(24,8) not null default 0,
  updated_at timestamptz not null default now()
);
create table if not exists public.virtual_positions (
  id uuid primary key default gen_random_uuid(),
  engine_id text not null check (engine_id in ('DERIV','QUANT_1')),
  signal_id text not null,
  symbol text not null,
  side text not null check (side in ('BUY','SELL')),
  entry numeric(30,12) not null check (entry > 0),
  stop_loss numeric(30,12) not null check (stop_loss > 0),
  take_profit numeric(30,12) not null check (take_profit > 0),
  current_price numeric(30,12) not null check (current_price > 0),
  quantity numeric(30,12) not null check (quantity > 0),
  risk_budget numeric(24,8) not null check (risk_budget > 0),
  risk_percent numeric(12,8) not null check (risk_percent > 0),
  point_value numeric(24,12) not null check (point_value > 0),
  floating_pnl numeric(24,8) not null default 0,
  realized_pnl numeric(24,8),
  status text not null default 'OPEN' check (status in ('OPEN','CLOSED_TP','CLOSED_SL','CLOSED_OTHER')),
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  close_price numeric(30,12),
  close_reason text check (close_reason in ('TP','SL','OTHER')),
  risk_metadata jsonb not null default '{}'::jsonb,
  unique (engine_id, signal_id),
  check ((status = 'OPEN' and closed_at is null and realized_pnl is null) or
         (status <> 'OPEN' and closed_at is not null and realized_pnl is not null))
);
create index if not exists virtual_positions_engine_status_opened_idx
  on public.virtual_positions(engine_id,status,opened_at desc);
alter table public.virtual_portfolios enable row level security;
alter table public.virtual_positions enable row level security;
revoke all on public.virtual_portfolios from anon, authenticated;
revoke all on public.virtual_positions from anon, authenticated;
grant all on public.virtual_portfolios to service_role;
grant all on public.virtual_positions to service_role;
insert into public.virtual_portfolios(engine_id,initial_capital,currency)
values ('DERIV',1000,'USD'),('QUANT_1',1000,'USD')
on conflict(engine_id) do nothing;

-- Atomic close: a position can be transferred to history only once.
create or replace function public.close_virtual_position(
  p_engine_id text, p_position_id uuid, p_close_price numeric,
  p_closed_at timestamptz, p_reason text
) returns setof public.virtual_positions
language sql
security invoker
set search_path = public
as $$
  update public.virtual_positions p
  set status = case p_reason when 'TP' then 'CLOSED_TP' when 'SL' then 'CLOSED_SL' else 'CLOSED_OTHER' end,
      close_price = p_close_price,
      current_price = p_close_price,
      closed_at = p_closed_at,
      close_reason = p_reason,
      realized_pnl = (p_close_price - p.entry) * case when p.side = 'BUY' then 1 else -1 end * p.quantity * p.point_value,
      floating_pnl = 0
  where p.id = p_position_id and p.engine_id = p_engine_id and p.status = 'OPEN'
    and p_close_price > 0 and p_reason in ('TP','SL','OTHER')
  returning p.*;
$$;
revoke all on function public.close_virtual_position(text,uuid,numeric,timestamptz,text) from public, anon, authenticated;
grant execute on function public.close_virtual_position(text,uuid,numeric,timestamptz,text) to service_role;
