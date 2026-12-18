-- Money lent can be repaid in parts on a plan. Apply after 178.
-- A borrower often pays back a fixed amount every day, week or month ($100 a month). Money lent may now keep that plan:
-- `repay_amount` (above 0) and `repay_every` ('day', 'week' or 'month'), both set or both empty, and only on money lent.
-- The plan says what is expected; the money that comes back is still recorded with Receive (a tracker update), so the
-- balance moves only when a repayment is recorded. save_finance_record saves the two fields with the rest of the record.
-- No existing row changes. Re-runnable.
BEGIN;

ALTER TABLE public.finance_records ADD COLUMN IF NOT EXISTS repay_amount numeric;
ALTER TABLE public.finance_records ADD COLUMN IF NOT EXISTS repay_every text;
ALTER TABLE public.finance_records DROP CONSTRAINT IF EXISTS finance_records_repay_plan_check;
ALTER TABLE public.finance_records ADD CONSTRAINT finance_records_repay_plan_check CHECK ((repay_amount IS NULL AND repay_every IS NULL)
 OR (kind='Money lent' AND repay_amount IS NOT NULL AND repay_every IS NOT NULL AND repay_amount>0 AND repay_amount<=1e15 AND repay_every IN ('day','week','month')));

-- The record form may save the plan.
DO $patch$
DECLARE definition text:=pg_get_functiondef('public.save_finance_record(jsonb,bigint)'::regprocedure);
 old_text text:=$old$'amount_basis','co_owners',$old$; new_text text:=$new$'amount_basis','co_owners','repay_amount','repay_every',$new$; found integer;
BEGIN
 IF position(new_text IN definition)=0 THEN
  found:=(length(definition)-length(replace(definition,old_text,'')))/length(old_text);
  IF found<>1 THEN RAISE EXCEPTION 'Unexpected function definition: save_finance_record (% matches)',found; END IF;
  EXECUTE replace(definition,old_text,new_text);
 END IF;
END $patch$;

-- The capability version moves to 179, so the app can ask for this migration.
CREATE OR REPLACE FUNCTION public.finance_capabilities() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 SELECT jsonb_build_object('schema_version',179,'record_revisions',true,'verified_restore',true)
$$;

NOTIFY pgrst,'reload schema';
COMMIT;
