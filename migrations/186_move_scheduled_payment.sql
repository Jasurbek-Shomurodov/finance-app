-- A saved payment may move to another due date of its own schedule. Apply after 185.
-- A salary due on 5 January that arrived on 30 December could be saved against 5 December, and then no edit could
-- correct it: name_scheduled_payment (migration 140) froze the due date with the schedule. The schedule still never
-- changes; its due date may, to any date of that schedule that was not skipped.
-- * name_scheduled_payment takes the date from whichever column the edit moved (occurrence_due_on, or the source date a
--   receipt or a salary chose: earning_due_on, income_due_on) and keeps those columns equal.
-- * settle_scheduled_payment moves the settled occurrence with it. A date another payment already settled gains a later
--   payment (migration 145). The date left behind is open again, or, when another payment still names it, settled by the
--   earliest of those.
-- * save_finance_record accepts occurrence_due_on, for a payment that names its schedule without a source.
-- No existing row changes. Re-runnable.
BEGIN;

CREATE OR REPLACE FUNCTION public.name_scheduled_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE schedule public.finance_records; incomes text[]:=ARRAY['Salary','Rent income','Business income','Other income']; named uuid; due date;
BEGIN
 -- Rows written by a verified restore or an undo keep exactly what they were saved with.
 IF public.finance_restore_active() OR coalesce(current_setting('finance.restore_transaction',true),'0')='1' THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND OLD.occurrence_record_id IS NOT NULL THEN
  IF (NEW.occurrence_record_id,NEW.occurrence_due_on,NEW.earning_due_on,NEW.income_due_on)
   IS NOT DISTINCT FROM (OLD.occurrence_record_id,OLD.occurrence_due_on,OLD.earning_due_on,OLD.income_due_on) THEN RETURN NEW; END IF;
  -- The due date may move (migration 186), named by whichever column the edit changed.
  due:=CASE WHEN NEW.occurrence_due_on IS DISTINCT FROM OLD.occurrence_due_on THEN NEW.occurrence_due_on
   WHEN NEW.earning_due_on IS DISTINCT FROM OLD.earning_due_on THEN NEW.earning_due_on ELSE NEW.income_due_on END;
  -- A named schedule never changes, nor the source it was taken from, and two columns may not name two dates.
  IF NEW.occurrence_record_id IS DISTINCT FROM OLD.occurrence_record_id OR due IS NULL OR NEW.frequency<>'Once'
   OR NEW.earning_source_id IS DISTINCT FROM OLD.earning_source_id
   OR (OLD.income_due_on IS NOT NULL AND NEW.income_source_id IS DISTINCT FROM OLD.income_source_id)
   OR (NEW.earning_due_on IS NULL)<>(OLD.earning_due_on IS NULL) OR (NEW.income_due_on IS NULL)<>(OLD.income_due_on IS NULL)
   OR (NEW.earning_due_on IS DISTINCT FROM OLD.earning_due_on AND NEW.earning_due_on<>due)
   OR (NEW.income_due_on IS DISTINCT FROM OLD.income_due_on AND NEW.income_due_on<>due) THEN RAISE EXCEPTION 'A scheduled payment keeps its schedule.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text,0));
  SELECT * INTO schedule FROM public.finance_records WHERE id=NEW.occurrence_record_id AND user_id=NEW.user_id AND frequency<>'Once';
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose a scheduled payment.'; END IF;
  IF NOT public.is_schedule_date(schedule.frequency,schedule.date,schedule.end_date,due,schedule.recurrence_days)
   OR EXISTS(SELECT 1 FROM public.payment_occurrences WHERE user_id=NEW.user_id AND record_id=schedule.id AND due_on=due AND status<>'paid') THEN
   RAISE EXCEPTION 'Choose a scheduled payment date.';
  END IF;
  NEW.occurrence_due_on:=due;
  NEW.earning_due_on:=CASE WHEN OLD.earning_due_on IS NOT NULL THEN due END;
  NEW.income_due_on:=CASE WHEN OLD.income_due_on IS NOT NULL THEN due END;
  RETURN NEW;
 END IF;
 IF NEW.frequency<>'Once' OR NEW.date IS NULL THEN
  IF NEW.occurrence_record_id IS NOT NULL THEN RAISE EXCEPTION 'Choose a scheduled payment.'; END IF;
  RETURN NEW;
 END IF;
 -- A payment that named no schedule links when it names one, when it moves into a bill's category (an edit, a bulk
 -- recategorisation) or when it takes a source due date.
 IF TG_OP='UPDATE' AND NEW.occurrence_record_id IS NULL
  AND (NEW.custom_category_id,NEW.kind,NEW.date,NEW.earning_due_on,NEW.income_due_on) IS NOT DISTINCT FROM (OLD.custom_category_id,OLD.kind,OLD.date,OLD.earning_due_on,OLD.income_due_on) THEN RETURN NEW; END IF;
 -- The owner's lock, shared with link_category_bill and the category moves, so a payment and its bill saved at the same instant still meet.
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text,0));
 named:=public.income_schedule_of(NEW);
 NEW.occurrence_record_id:=coalesce(NEW.occurrence_record_id,named,public.category_bill_of(NEW));
 IF NEW.occurrence_record_id IS NULL THEN NEW.occurrence_due_on:=NULL; RETURN NEW; END IF;
 SELECT * INTO schedule FROM public.finance_records WHERE id=NEW.occurrence_record_id AND user_id=NEW.user_id AND frequency<>'Once';
 IF NOT FOUND OR (NEW.kind=ANY(incomes))<>(schedule.kind=ANY(incomes)) THEN RAISE EXCEPTION 'Choose a scheduled payment.'; END IF;
 -- The due date a source receipt chose is the one it pays; any other payment takes the open due date of its month.
 IF NEW.occurrence_due_on IS NULL AND NEW.occurrence_record_id=named THEN
  NEW.occurrence_due_on:=coalesce(NEW.earning_due_on,CASE WHEN NEW.kind='Salary' THEN NEW.income_due_on END);
 END IF;
 IF NEW.occurrence_due_on IS NULL THEN
  NEW.occurrence_due_on:=public.scheduled_payment_due(NEW,schedule);
  IF NEW.occurrence_due_on IS NULL THEN NEW.occurrence_record_id:=NULL; END IF;
 ELSIF NOT public.is_schedule_date(schedule.frequency,schedule.date,schedule.end_date,NEW.occurrence_due_on,schedule.recurrence_days) THEN
  RAISE EXCEPTION 'Choose a scheduled payment date.';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.name_scheduled_payment() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.settle_scheduled_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF public.finance_restore_active() OR coalesce(current_setting('finance.restore_transaction',true),'0')='1' THEN RETURN NULL; END IF;
 IF TG_OP='UPDATE' AND OLD.occurrence_record_id IS NOT NULL THEN
  IF NEW.occurrence_due_on IS NOT DISTINCT FROM OLD.occurrence_due_on THEN RETURN NULL; END IF;
  -- The payment moved to another due date of its schedule (migration 186).
  IF EXISTS(SELECT 1 FROM public.payment_occurrences WHERE user_id=NEW.user_id AND record_id=NEW.occurrence_record_id AND due_on=NEW.occurrence_due_on) THEN
   DELETE FROM public.payment_occurrences WHERE user_id=NEW.user_id AND record_id=NEW.occurrence_record_id AND transaction_id=NEW.id;
  ELSE
   UPDATE public.payment_occurrences SET due_on=NEW.occurrence_due_on WHERE user_id=NEW.user_id AND record_id=NEW.occurrence_record_id AND transaction_id=NEW.id;
   IF NOT FOUND THEN
    INSERT INTO public.payment_occurrences(id,user_id,record_id,due_on,status,transaction_id)
    VALUES(gen_random_uuid(),NEW.user_id,NEW.occurrence_record_id,NEW.occurrence_due_on,'paid',NEW.id);
   END IF;
  END IF;
  -- A date that was paid in parts stays paid: the earliest payment still naming it settles it.
  INSERT INTO public.payment_occurrences(id,user_id,record_id,due_on,status,transaction_id)
  SELECT gen_random_uuid(),r.user_id,r.occurrence_record_id,r.occurrence_due_on,'paid',r.id FROM public.finance_records r
   WHERE r.user_id=NEW.user_id AND r.occurrence_record_id=NEW.occurrence_record_id AND r.occurrence_due_on=OLD.occurrence_due_on AND r.id<>NEW.id
   ORDER BY r.date,r.created_at,r.id LIMIT 1
  ON CONFLICT DO NOTHING;
  RETURN NULL;
 END IF;
 INSERT INTO public.payment_occurrences(id,user_id,record_id,due_on,status,transaction_id)
 VALUES(NEW.id,NEW.user_id,NEW.occurrence_record_id,NEW.occurrence_due_on,'paid',NEW.id) ON CONFLICT DO NOTHING;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.settle_scheduled_payment() FROM PUBLIC,anon,authenticated;

-- The record form may save the due date.
DO $patch$
DECLARE definition text:=pg_get_functiondef('public.save_finance_record(jsonb,bigint)'::regprocedure);
 old_text text:=$old$'expense_plan_id','end_date',$old$; new_text text:=$new$'expense_plan_id','occurrence_due_on','end_date',$new$; found integer;
BEGIN
 IF position(new_text IN definition)=0 THEN
  found:=(length(definition)-length(replace(definition,old_text,'')))/length(old_text);
  IF found<>1 THEN RAISE EXCEPTION 'Unexpected function definition: save_finance_record (% matches)',found; END IF;
  EXECUTE replace(definition,old_text,new_text);
 END IF;
END $patch$;

-- The capability version moves to 186, so the app can ask for this migration.
CREATE OR REPLACE FUNCTION public.finance_capabilities() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 SELECT jsonb_build_object('schema_version',186,'record_revisions',true,'verified_restore',true)
$$;

NOTIFY pgrst,'reload schema';
COMMIT;
