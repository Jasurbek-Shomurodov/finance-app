-- An account can have a goal: the balance the person wants it to reach. Apply after 183.
-- `goal_amount` (above 0, in the account's own currency) sits on cash accounts and deposits in finance_records and on
-- investment accounts in holding_accounts. Empty means no goal. It only measures: no balance, savings goal or total reads
-- it. save_finance_record saves it with the rest of the record; an investment account saves it with its name.
-- No existing row changes. Re-runnable.
BEGIN;

ALTER TABLE public.finance_records ADD COLUMN IF NOT EXISTS goal_amount numeric;
ALTER TABLE public.finance_records DROP CONSTRAINT IF EXISTS finance_records_goal_amount_check;
ALTER TABLE public.finance_records ADD CONSTRAINT finance_records_goal_amount_check CHECK (goal_amount IS NULL
 OR (kind IN ('Cash','Deposit') AND goal_amount>0 AND goal_amount<=1e15));
ALTER TABLE public.holding_accounts ADD COLUMN IF NOT EXISTS goal_amount numeric;
ALTER TABLE public.holding_accounts DROP CONSTRAINT IF EXISTS holding_accounts_goal_amount_check;
ALTER TABLE public.holding_accounts ADD CONSTRAINT holding_accounts_goal_amount_check CHECK (goal_amount IS NULL
 OR (goal_amount>0 AND goal_amount<=1e15));

-- The record form may save the goal.
DO $patch$
DECLARE definition text:=pg_get_functiondef('public.save_finance_record(jsonb,bigint)'::regprocedure);
 old_text text:=$old$'repay_amount','repay_every',$old$; new_text text:=$new$'repay_amount','repay_every','goal_amount',$new$; found integer;
BEGIN
 IF position(new_text IN definition)=0 THEN
  found:=(length(definition)-length(replace(definition,old_text,'')))/length(old_text);
  IF found<>1 THEN RAISE EXCEPTION 'Unexpected function definition: save_finance_record (% matches)',found; END IF;
  EXECUTE replace(definition,old_text,new_text);
 END IF;
END $patch$;

-- The capability version moves to 184, so the app can ask for this migration.
CREATE OR REPLACE FUNCTION public.finance_capabilities() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 SELECT jsonb_build_object('schema_version',184,'record_revisions',true,'verified_restore',true)
$$;

NOTIFY pgrst,'reload schema';
COMMIT;
