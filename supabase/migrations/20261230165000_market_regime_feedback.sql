alter table public.deriv_strategy_candidates
 add column if not exists market_regime text,
 add column if not exists regime_confidence numeric(5,4),
 add column if not exists regime_metrics jsonb not null default '{}'::jsonb;
alter table public.quant1_research_candidates
 add column if not exists market_regime text,
 add column if not exists regime_confidence numeric(5,4),
 add column if not exists regime_metrics jsonb not null default '{}'::jsonb;
alter table public.autonomous_strategy_observations
 add column if not exists market_regime text,
 add column if not exists regime_confidence numeric(5,4),
 add column if not exists regime_metrics jsonb not null default '{}'::jsonb;
alter table public.engine_confirmed_signals
 add column if not exists market_regime text,
 add column if not exists regime_confidence numeric(5,4),
 add column if not exists regime_metrics jsonb not null default '{}'::jsonb;
alter table public.virtual_positions
 add column if not exists market_regime text,
 add column if not exists regime_confidence numeric(5,4);
alter table public.deriv_strategy_candidates drop constraint if exists deriv_strategy_candidates_market_regime_check;
alter table public.deriv_strategy_candidates add constraint deriv_strategy_candidates_market_regime_check
 check(market_regime is null or market_regime in ('TREND_UP','TREND_DOWN','RANGE','HIGH_VOLATILITY','TRANSITION','INSUFFICIENT_DATA'));
alter table public.quant1_research_candidates drop constraint if exists quant1_research_candidates_market_regime_check;
alter table public.quant1_research_candidates add constraint quant1_research_candidates_market_regime_check
 check(market_regime is null or market_regime in ('TREND_UP','TREND_DOWN','RANGE','HIGH_VOLATILITY','TRANSITION','INSUFFICIENT_DATA'));
alter table public.engine_confirmed_signals drop constraint if exists engine_confirmed_signals_market_regime_check;
alter table public.engine_confirmed_signals add constraint engine_confirmed_signals_market_regime_check
 check(market_regime is null or market_regime in ('TREND_UP','TREND_DOWN','RANGE','HIGH_VOLATILITY','TRANSITION','INSUFFICIENT_DATA'));

drop function if exists public.confirm_engine_signal(text,text,text,text,numeric,numeric,numeric,text,integer,timestamp with time zone);
create function public.confirm_engine_signal(
 p_engine_id text,p_signal_key text,p_symbol text,p_side text,p_entry numeric,p_stop_loss numeric,p_take_profit numeric,
 p_strategy_key text,p_strategy_version integer,p_expires_at timestamptz,
 p_market_regime text,p_regime_confidence numeric,p_regime_metrics jsonb
) returns public.engine_confirmed_signals
language plpgsql security definer set search_path=''
as $function$
declare v_signal public.engine_confirmed_signals%rowtype;
begin
 if p_engine_id not in ('DERIV','QUANT_1') or p_side not in ('BUY','SELL') then raise exception 'Signal invalide'; end if;
 if p_market_regime is not null and p_market_regime not in ('TREND_UP','TREND_DOWN','RANGE','HIGH_VOLATILITY','TRANSITION','INSUFFICIENT_DATA') then raise exception 'Régime invalide'; end if;
 if p_regime_confidence is not null and (p_regime_confidence<0 or p_regime_confidence>1) then raise exception 'Confiance de régime invalide'; end if;
 insert into public.engine_confirmed_signals(engine_id,signal_key,symbol,side,entry,stop_loss,take_profit,strategy_key,strategy_version,expires_at,market_regime,regime_confidence,regime_metrics)
 values(p_engine_id,p_signal_key,p_symbol,p_side,p_entry,p_stop_loss,p_take_profit,p_strategy_key,p_strategy_version,p_expires_at,p_market_regime,p_regime_confidence,coalesce(p_regime_metrics,'{}'::jsonb))
 on conflict(engine_id,signal_key) do nothing;
 perform public.allocate_confirmed_virtual_signals(p_engine_id);
 select * into v_signal from public.engine_confirmed_signals where engine_id=p_engine_id and signal_key=p_signal_key;
 return v_signal;
end;
$function$;
revoke all on function public.confirm_engine_signal(text,text,text,text,numeric,numeric,numeric,text,integer,timestamptz,text,numeric,jsonb) from public,anon,authenticated;
grant execute on function public.confirm_engine_signal(text,text,text,text,numeric,numeric,numeric,text,integer,timestamptz,text,numeric,jsonb) to service_role;
