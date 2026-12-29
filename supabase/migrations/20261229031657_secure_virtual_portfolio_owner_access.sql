create table if not exists public.virtual_portfolio_owners (
  engine_id text primary key check (engine_id in ('DERIV','QUANT_1')),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.virtual_portfolio_owners enable row level security;
revoke all on public.virtual_portfolio_owners from public, anon, authenticated;
grant all on public.virtual_portfolio_owners to service_role;

alter table public.virtual_portfolios enable row level security;
alter table public.virtual_positions enable row level security;
drop policy if exists virtual_portfolios_owner_select on public.virtual_portfolios;
create policy virtual_portfolios_owner_select on public.virtual_portfolios
  for select to authenticated
  using (exists (select 1 from public.virtual_portfolio_owners o where o.engine_id=virtual_portfolios.engine_id and o.owner_user_id=(select auth.uid())));
drop policy if exists virtual_portfolios_owner_update on public.virtual_portfolios;
create policy virtual_portfolios_owner_update on public.virtual_portfolios
  for update to authenticated
  using (exists (select 1 from public.virtual_portfolio_owners o where o.engine_id=virtual_portfolios.engine_id and o.owner_user_id=(select auth.uid())))
  with check (exists (select 1 from public.virtual_portfolio_owners o where o.engine_id=virtual_portfolios.engine_id and o.owner_user_id=(select auth.uid())));
drop policy if exists virtual_positions_owner_select on public.virtual_positions;
create policy virtual_positions_owner_select on public.virtual_positions
  for select to authenticated
  using (exists (select 1 from public.virtual_portfolio_owners o where o.engine_id=virtual_positions.engine_id and o.owner_user_id=(select auth.uid())));

revoke all on public.virtual_portfolios, public.virtual_positions from public, anon;
grant select on public.virtual_portfolios, public.virtual_positions to authenticated;
grant update (initial_capital, currency, updated_at) on public.virtual_portfolios to authenticated;

create or replace function public.assign_virtual_portfolio_owner(p_user_id uuid)
returns void language plpgsql security definer set search_path = ''
as $function$
begin
  if p_user_id is null or not exists (select 1 from auth.users u where u.id=p_user_id) then raise exception 'Utilisateur Auth introuvable'; end if;
  if exists (select 1 from public.virtual_portfolio_owners o where o.owner_user_id<>p_user_id) then raise exception 'Un propriétaire est déjà défini; réaffectation interdite'; end if;
  insert into public.virtual_portfolio_owners(engine_id,owner_user_id) values ('DERIV',p_user_id),('QUANT_1',p_user_id) on conflict (engine_id) do nothing;
  if (select count(*) from public.virtual_portfolio_owners where owner_user_id=p_user_id)<>2 then raise exception 'Attribution incomplète du propriétaire'; end if;
end;
$function$;
revoke all on function public.assign_virtual_portfolio_owner(uuid) from public, anon, authenticated;
grant execute on function public.assign_virtual_portfolio_owner(uuid) to service_role;
