-- Keep automatic strategy promotion disabled until the full evidence-producing
-- validation and paper-trading pipeline is deployed and verified.
update public.autonomous_engine_state
set settings = jsonb_set(coalesce(settings,'{}'::jsonb),'{automatic_promotion}','false'::jsonb,true),
    updated_at = now()
where engine_id in ('DERIV','QUANT_1');
