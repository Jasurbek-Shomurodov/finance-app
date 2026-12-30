-- A transfer between two currencies can be entered by the amount that arrives. Apply after 184.
-- record_transfer_with_fx always worked the received amount out from the amount sent, so 5,000,000 UZS from a USD account
-- could only be reached through a rounded USD figure. With `entered`='received' in p_data the received amount is kept as
-- typed, and the amount sent is that divided by the day's rate, plus the fee. Without it nothing changes.
-- The signature stays. No existing row changes. Re-runnable.
BEGIN;

CREATE OR REPLACE FUNCTION public.record_transfer_with_fx(p_data jsonb,p_rate numeric,p_rate_date date,p_source_currency text,p_target_currency text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a public.finance_records; b public.finance_records; prior public.asset_movements; result jsonb; sent numeric; received numeric; held numeric;
BEGIN
 IF public.active_owner() IS NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(public.active_owner()::text,0));
 PERFORM id FROM public.finance_records WHERE id IN((p_data->>'source_id')::uuid,(p_data->>'target_id')::uuid) AND user_id=public.active_owner() ORDER BY id FOR UPDATE;
 SELECT * INTO a FROM public.finance_records WHERE id=(p_data->>'source_id')::uuid AND user_id=public.active_owner();
 SELECT * INTO b FROM public.finance_records WHERE id=(p_data->>'target_id')::uuid AND user_id=public.active_owner();
 IF a.id IS NULL OR b.id IS NULL OR p_data->>'kind' IS DISTINCT FROM 'transfer' THEN RAISE EXCEPTION 'Choose your own source and destination.'; END IF;
 IF p_rate IS NULL OR p_rate<=0 OR p_rate>1e15 OR p_rate::text IN ('NaN','Infinity','-Infinity') OR p_rate_date IS NULL OR p_rate_date>(p_data->>'date')::date
 OR p_source_currency IS DISTINCT FROM a.currency OR p_target_currency IS DISTINCT FROM b.currency OR (a.currency=b.currency AND p_rate<>1) THEN RAISE EXCEPTION 'Check the dated exchange rate.'; END IF;
 SELECT * INTO prior FROM public.asset_movements WHERE id=(p_data->>'id')::uuid;
 IF FOUND AND (prior.user_id<>public.active_owner() OR prior.exchange_rate IS DISTINCT FROM p_rate OR prior.rate_date IS DISTINCT FROM p_rate_date) THEN RAISE EXCEPTION 'This operation was already saved with different details.'; END IF;
 IF p_data->>'entered'='received' THEN
  -- The amount that arrives was typed: keep it exactly, and work out what leaves the source.
  received:=(p_data->>'received')::numeric;
  sent:=received/p_rate+(p_data->>'fee')::numeric;
  -- Emptying the account must not fail on the division's last digits, so a sum that is the whole balance but for them is
  -- the whole balance. A retry is measured against the balance the first save saw.
  held:=COALESCE(prior.source_before,a.amount);
  IF abs(sent-held)<=held*1e-12 THEN sent:=held; END IF;
 ELSE
  -- The destination amount is calculated here, never taken from an editable field.
  sent:=(p_data->>'sent')::numeric;
  received:=(sent-(p_data->>'fee')::numeric)*p_rate;
 END IF;
 p_data:=p_data||jsonb_build_object('sent',sent,'received',received,'source_value',sent,'target_value',received);
 result:=public.record_asset_movement(p_data);
 UPDATE public.asset_movements SET exchange_rate=p_rate,rate_date=p_rate_date WHERE id=(p_data->>'id')::uuid;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.record_transfer_with_fx(jsonb,numeric,date,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.record_transfer_with_fx(jsonb,numeric,date,text,text) TO authenticated;

-- The capability version moves to 185, so the app can ask for this migration.
CREATE OR REPLACE FUNCTION public.finance_capabilities() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 SELECT jsonb_build_object('schema_version',185,'record_revisions',true,'verified_restore',true)
$$;

NOTIFY pgrst,'reload schema';
COMMIT;
