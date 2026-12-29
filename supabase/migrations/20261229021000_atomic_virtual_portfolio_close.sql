-- Keep portfolio balance and position closure in one transaction.
create or replace function public.close_virtual_position(
  p_engine_id text, p_position_id uuid, p_close_price numeric,
  p_closed_at timestamptz, p_reason text
) returns setof public.virtual_positions
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_closed public.virtual_positions%rowtype;
begin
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
  returning p.* into v_closed;

  if not found then return; end if;

  update public.virtual_portfolios
  set realized_pnl = realized_pnl + v_closed.realized_pnl,
      updated_at = now()
  where engine_id = p_engine_id;

  return next v_closed;
end;
$$;
revoke all on function public.close_virtual_position(text,uuid,numeric,timestamptz,text) from public, anon, authenticated;
grant execute on function public.close_virtual_position(text,uuid,numeric,timestamptz,text) to service_role;
