-- Research candidates and internal scan diagnostics are never public signals.
-- Only the sanitized confirmed-signal RPC and aggregate performance RPC are exposed.
revoke all on function public.get_latest_deriv_candidates(integer) from public, anon, authenticated;
revoke all on function public.get_latest_quant1_candidates(integer) from public, anon, authenticated;
revoke all on function public.get_latest_deriv_scan() from public, anon, authenticated;
