-- Return derived portfolio metrics only to the authenticated portfolio owner.
-- Raw contract quantity and point-value multipliers remain private.
create or replace function public.get_public_virtual_portfolio(p_engine_id text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select jsonb_build_object(
    'portfolio', (
      select jsonb_build_object(
        'engine_id', p.engine_id,
        'initial_capital', p.initial_capital,
        'currency', p.currency,
        'realized_pnl', p.realized_pnl,
        'updated_at', p.updated_at
      )
      from public.virtual_portfolios p
      where p.engine_id = p_engine_id
      limit 1
    ),
    'positions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id,
        'symbol', v.symbol,
        'side', v.side,
        'entry', v.entry,
        'stop_loss', v.stop_loss,
        'take_profit', v.take_profit,
        'current_price', v.current_price,
        'floating_pnl', v.floating_pnl,
        'realized_pnl', v.realized_pnl,
        'exposure_value', abs(v.entry * v.quantity * v.point_value),
        'risk_to_stop', abs(v.entry - v.stop_loss) * v.quantity * v.point_value,
        'status', v.status,
        'opened_at', v.opened_at,
        'closed_at', v.closed_at,
        'close_price', v.close_price,
        'close_reason', v.close_reason
      ) order by v.opened_at desc)
      from public.virtual_positions v
      where v.engine_id = p_engine_id
        and v.status in ('OPEN', 'CLOSED_TP', 'CLOSED_SL')
    ), '[]'::jsonb)
  )
  where p_engine_id in ('DERIV', 'QUANT_1')
    and private.is_virtual_portfolio_owner(p_engine_id);
$function$;

revoke all on function public.get_public_virtual_portfolio(text) from public, anon, authenticated;
grant execute on function public.get_public_virtual_portfolio(text) to authenticated;
