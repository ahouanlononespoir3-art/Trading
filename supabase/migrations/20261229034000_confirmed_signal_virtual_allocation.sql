-- Confirmed signals are the only gateway into virtual portfolios.
create table if not exists public.engine_confirmed_signals (
  id uuid primary key default gen_random_uuid(),
  engine_id text not null check (engine_id in ('DERIV','QUANT_1')),
  signal_key text not null,
  symbol text not null,
  side text not null check (side in ('BUY','SELL')),
  entry numeric(30,12) not null check (entry > 0),
  stop_loss numeric(30,12) not null check (stop_loss > 0),
  take_profit numeric(30,12) not null check (take_profit > 0),
  strategy_key text not null,
  strategy_version integer not null check (strategy_version > 0),
  confirmed_at timestamptz not null default now(),
  expires_at timestamptz,
  status text not null default 'CONFIRMED' check (status in ('CONFIRMED','CANCELLED','EXPIRED')),
  portfolio_status text not null default 'PENDING' check (portfolio_status in ('PENDING','OPENED','SKIPPED_INVALID')),
  portfolio_position_id uuid references public.virtual_positions(id),
  created_at timestamptz not null default now(),
  unique(engine_id,signal_key),
  check ((side='BUY' and stop_loss<entry and take_profit>entry) or (side='SELL' and stop_loss>entry and take_profit<entry))
);
create index if not exists engine_confirmed_signals_pending_idx on public.engine_confirmed_signals(engine_id,portfolio_status,confirmed_at);
alter table public.engine_confirmed_signals enable row level security;
revoke all on public.engine_confirmed_signals from anon,authenticated;
grant all on public.engine_confirmed_signals to service_role;

create or replace function public.allocate_confirmed_virtual_signals(p_engine_id text)
returns integer language plpgsql security definer set search_path=public
as $$
declare
  v_signal public.engine_confirmed_signals%rowtype;
  v_portfolio public.virtual_portfolios%rowtype;
  v_equity numeric; v_floating numeric; v_open_risk numeric; v_risk_budget numeric;
  v_cap numeric; v_distance numeric; v_quantity numeric; v_count integer:=0;
begin
  if p_engine_id not in ('DERIV','QUANT_1') then raise exception 'Moteur invalide'; end if;
  select * into v_portfolio from public.virtual_portfolios where engine_id=p_engine_id for update;
  if not found then raise exception 'Portefeuille introuvable'; end if;
  update public.engine_confirmed_signals set status='EXPIRED'
    where engine_id=p_engine_id and status='CONFIRMED' and portfolio_status='PENDING' and expires_at<=now();
  for v_signal in
    select * from public.engine_confirmed_signals
    where engine_id=p_engine_id and status='CONFIRMED' and portfolio_status='PENDING'
      and (expires_at is null or expires_at>now())
    order by confirmed_at,id for update skip locked
  loop
    if (v_signal.side='BUY' and not (v_signal.stop_loss<v_signal.entry and v_signal.take_profit>v_signal.entry))
      or (v_signal.side='SELL' and not (v_signal.stop_loss>v_signal.entry and v_signal.take_profit<v_signal.entry)) then
      update public.engine_confirmed_signals set portfolio_status='SKIPPED_INVALID' where id=v_signal.id; continue;
    end if;
    select coalesce(sum(floating_pnl),0) into v_floating from public.virtual_positions where engine_id=p_engine_id and status='OPEN';
    v_equity:=v_portfolio.initial_capital+v_portfolio.realized_pnl+v_floating;
    select coalesce(sum(risk_budget),0) into v_open_risk from public.virtual_positions where engine_id=p_engine_id and status='OPEN';
    v_cap:=greatest(0,v_equity*0.02-v_open_risk);
    v_risk_budget:=least(v_equity*0.005,v_cap);
    if v_equity<=0 or v_risk_budget<=0 then exit; end if;
    v_distance:=abs(v_signal.entry-v_signal.stop_loss);
    if v_distance<=0 then update public.engine_confirmed_signals set portfolio_status='SKIPPED_INVALID' where id=v_signal.id; continue; end if;
    v_quantity:=v_risk_budget/v_distance;
    v_signal.portfolio_position_id:=null;
    insert into public.virtual_positions(engine_id,signal_id,symbol,side,entry,stop_loss,take_profit,current_price,quantity,risk_budget,risk_percent,point_value,risk_metadata)
    values(p_engine_id,v_signal.signal_key,v_signal.symbol,v_signal.side,v_signal.entry,v_signal.stop_loss,v_signal.take_profit,v_signal.entry,
      v_quantity,v_risk_budget,v_risk_budget/v_equity*100,1,
      jsonb_build_object('sizing_model','normalized_virtual_units','risk_per_trade_percent',0.5,'max_open_risk_percent',2,'strategy_key',v_signal.strategy_key,'strategy_version',v_signal.strategy_version))
    on conflict(engine_id,signal_id) do nothing returning id into v_signal.portfolio_position_id;
    if v_signal.portfolio_position_id is null then
      select id into v_signal.portfolio_position_id from public.virtual_positions where engine_id=p_engine_id and signal_id=v_signal.signal_key;
    else v_count:=v_count+1; end if;
    update public.engine_confirmed_signals set portfolio_status='OPENED',portfolio_position_id=v_signal.portfolio_position_id where id=v_signal.id;
  end loop;
  return v_count;
end; $$;
revoke all on function public.allocate_confirmed_virtual_signals(text) from public,anon,authenticated;
grant execute on function public.allocate_confirmed_virtual_signals(text) to service_role;

create or replace function public.confirm_engine_signal(
 p_engine_id text,p_signal_key text,p_symbol text,p_side text,p_entry numeric,p_stop_loss numeric,p_take_profit numeric,
 p_strategy_key text,p_strategy_version integer,p_expires_at timestamptz default null
) returns public.engine_confirmed_signals language plpgsql security definer set search_path=public
as $$
declare v_signal public.engine_confirmed_signals;
begin
 if p_engine_id not in ('DERIV','QUANT_1') or p_side not in ('BUY','SELL') then raise exception 'Signal invalide'; end if;
 insert into public.engine_confirmed_signals(engine_id,signal_key,symbol,side,entry,stop_loss,take_profit,strategy_key,strategy_version,expires_at)
 values(p_engine_id,p_signal_key,p_symbol,p_side,p_entry,p_stop_loss,p_take_profit,p_strategy_key,p_strategy_version,p_expires_at)
 on conflict(engine_id,signal_key) do nothing;
 perform public.allocate_confirmed_virtual_signals(p_engine_id);
 select * into v_signal from public.engine_confirmed_signals where engine_id=p_engine_id and signal_key=p_signal_key;
 return v_signal;
end; $$;
revoke all on function public.confirm_engine_signal(text,text,text,text,numeric,numeric,numeric,text,integer,timestamptz) from public,anon,authenticated;
grant execute on function public.confirm_engine_signal(text,text,text,text,numeric,numeric,numeric,text,integer,timestamptz) to service_role;
