-- A recurring bill or income with payments can change its category. Apply after 174.
-- protect_settled_schedule (migrations 065, 138 and 141) refused any change of a settled schedule's kind, so moving
-- "Dildora Wife" from Living expense to the Family category failed with "Keep the schedule compatible with settled
-- payments" although its cadence was untouched. A schedule's kind is only its category: it may now change within the
-- same type (a bill stays a bill, an income stays an income), always, as it already could while a deleted category's
-- records moved (finance.category_move, migration 138). Its payments keep the category they were saved with. The
-- cadence, the start date (beyond a monthly schedule's day) and an end date before a paid due date are still refused.
BEGIN;

CREATE OR REPLACE FUNCTION public.protect_settled_schedule() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE incomes text[]:=ARRAY['Salary','Rent income','Business income','Other income'];
BEGIN
 IF public.finance_restore_active() THEN RETURN NEW; END IF;
 IF EXISTS(SELECT 1 FROM public.payment_occurrences WHERE user_id=OLD.user_id AND record_id=OLD.id) THEN
  -- The kind is its category: it may change within the same type, as during a category move (finance.category_move, 138).
  IF (CASE WHEN (NEW.kind=ANY(incomes))=(OLD.kind=ANY(incomes)) THEN OLD.kind ELSE NEW.kind END,NEW.frequency,NEW.recurrence_days)
     IS DISTINCT FROM (OLD.kind,OLD.frequency,OLD.recurrence_days)
   -- The start date stays; a monthly schedule may move to another day of the same month (move_schedule_day).
   OR (NEW.date IS DISTINCT FROM OLD.date AND NOT EXISTS(SELECT 1 FROM public.income_sources WHERE user_id=OLD.user_id AND schedule_id=OLD.id)
       AND NOT (OLD.frequency='Monthly' AND NEW.date IS NOT NULL AND OLD.date IS NOT NULL AND date_trunc('month',NEW.date)=date_trunc('month',OLD.date)))
   OR (NEW.end_date IS NOT NULL AND EXISTS(SELECT 1 FROM public.payment_occurrences WHERE user_id=OLD.user_id AND record_id=OLD.id AND due_on>NEW.end_date AND status='paid')) THEN
   RAISE EXCEPTION 'Keep the schedule compatible with settled payments. Stop it and create a new plan to change its cadence.';
  END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.protect_settled_schedule() FROM PUBLIC,anon,authenticated;

-- The capability version moves to 175, so the app can ask for this migration.
CREATE OR REPLACE FUNCTION public.finance_capabilities() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 SELECT jsonb_build_object('schema_version',175,'record_revisions',true,'verified_restore',true)
$$;

NOTIFY pgrst,'reload schema';
COMMIT;
