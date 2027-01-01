-- Atomic owner-authorized conversion of every monetary field in one engine portfolio.
create table if not exists public.virtual_portfolio_currency_events (
  id bigint generated always as identity primary key,
  engine_id text not null check (engine_id in ('DERIV','QUANT_1')),
  user_id uuid not null references auth.users(id),
  from_currency text not null check (from_currency in ('XOF','EUR','USD')),
  to_currency text not null check (to_currency in ('XOF','EUR','USD')),
  fx_rate numeric(24,12) not null check (fx_rate > 0),
  fx_date date not null,
  fx_source text not null,
  converted_at timestamptz not null default now()
);
alter table public.virtual_portfolio_currency_events enable row level security;
revoke all on public.virtual_portfolio_currency_events from public, anon, authenticated;
grant select on public.virtual_portfolio_currency_events to authenticated;
drop policy if exists virtual_portfolio_currency_events_owner_select on public.virtual_portfolio_currency_events;
create policy virtual_portfolio_currency_events_owner_select
  on public.virtual_portfolio_currency_events for select to authenticated
  using (private.is_virtual_portfolio_owner(engine_id));

create or replace function public.convert_virtual_portfolio_currency(
  p_engine_id text,
  p_target_currency text,
  p_fx_rate numeric,
  p_fx_date date,
  p_fx_source text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_portfolio public.virtual_portfolios%rowtype;
  v_user_id uuid := auth.uid();
  v_from text;
begin
  if v_user_id is null or not private.is_virtual_portfolio_owner(p_engine_id) then
    raise exception 'Accès propriétaire requis' using errcode='42501';
  end if;
  if p_engine_id not in ('DERIV','QUANT_1') or p_target_currency not in ('XOF','EUR','USD') then
    raise exception 'Moteur ou devise invalide';
  end if;
  if p_fx_rate is null or p_fx_rate <= 0 or p_fx_rate > 1000000 or
     p_fx_date is null or p_fx_date > current_date or p_fx_date < current_date - 7 or
     p_fx_source is null or length(trim(p_fx_source)) < 5 then
    raise exception 'Cours de change invalide ou périmé';
  end if;

  select * into v_portfolio
  from public.virtual_portfolios
  where engine_id=p_engine_id
  for update;
  if not found then raise exception 'Portefeuille introuvable'; end if;
  v_from := v_portfolio.currency;
  if v_from not in ('XOF','EUR','USD') then raise exception 'Devise source non prise en charge'; end if;
  if v_from = p_target_currency then
    return jsonb_build_object('engine_id',p_engine_id,'from_currency',v_from,'to_currency',p_target_currency,'fx_rate',1,'fx_date',p_fx_date,'changed',false);
  end if;

  update public.virtual_portfolios
  set initial_capital=round(initial_capital*p_fx_rate,8),
      realized_pnl=round(realized_pnl*p_fx_rate,8),
      currency=p_target_currency,
      updated_at=now()
  where engine_id=p_engine_id;

  update public.virtual_positions
  set risk_budget=round(risk_budget*p_fx_rate,8),
      point_value=round(point_value*p_fx_rate,12),
      floating_pnl=round(floating_pnl*p_fx_rate,8),
      realized_pnl=case when realized_pnl is null then null else round(realized_pnl*p_fx_rate,8) end
  where engine_id=p_engine_id;

  insert into public.virtual_portfolio_currency_events(engine_id,user_id,from_currency,to_currency,fx_rate,fx_date,fx_source)
  values(p_engine_id,v_user_id,v_from,p_target_currency,p_fx_rate,p_fx_date,p_fx_source);

  return jsonb_build_object(
    'engine_id',p_engine_id,'from_currency',v_from,'to_currency',p_target_currency,
    'fx_rate',p_fx_rate,'fx_date',p_fx_date,'fx_source',p_fx_source,'changed',true
  );
end;
$function$;
revoke all on function public.convert_virtual_portfolio_currency(text,text,numeric,date,text) from public, anon;
grant execute on function public.convert_virtual_portfolio_currency(text,text,numeric,date,text) to authenticated;
