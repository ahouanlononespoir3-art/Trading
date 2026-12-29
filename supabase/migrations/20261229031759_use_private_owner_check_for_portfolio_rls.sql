create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;
create or replace function private.is_virtual_portfolio_owner(p_engine_id text)
returns boolean language sql stable security definer set search_path = ''
as $function$
  select auth.uid() is not null and exists (
    select 1 from public.virtual_portfolio_owners o
    where o.engine_id=p_engine_id and o.owner_user_id=auth.uid()
  );
$function$;
revoke all on function private.is_virtual_portfolio_owner(text) from public, anon;
grant execute on function private.is_virtual_portfolio_owner(text) to authenticated, service_role;
drop policy if exists virtual_portfolios_owner_select on public.virtual_portfolios;
create policy virtual_portfolios_owner_select on public.virtual_portfolios for select to authenticated using (private.is_virtual_portfolio_owner(engine_id));
drop policy if exists virtual_portfolios_owner_update on public.virtual_portfolios;
create policy virtual_portfolios_owner_update on public.virtual_portfolios for update to authenticated using (private.is_virtual_portfolio_owner(engine_id)) with check (private.is_virtual_portfolio_owner(engine_id));
drop policy if exists virtual_positions_owner_select on public.virtual_positions;
create policy virtual_positions_owner_select on public.virtual_positions for select to authenticated using (private.is_virtual_portfolio_owner(engine_id));
