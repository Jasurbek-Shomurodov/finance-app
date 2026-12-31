-- A recurring income or bill whose amount changes keeps its amount in the months before the change. Apply after 186.
-- A schedule held one amount, so an edit made while looking at January also rewrote December and every month before it.
-- * earlier_amounts lists what a schedule was before: {until, amount, currency}, oldest first, each in force in the
--   months before its `until` (the first day of a month). amount and currency stay the newest.
-- * keep_earlier_amounts fills it on every path that changes a schedule's amount or currency. The change counts from
--   the month the save names, or from this month (Asia/Tashkent) when it names none; later changes give way to it.
-- * save_finance_record and save_income_source take that month as amount_from, which is not a column.
-- No existing row changes. Re-runnable.
BEGIN;

ALTER TABLE public.finance_records ADD COLUMN IF NOT EXISTS earlier_amounts jsonb;
ALTER TABLE public.finance_records DROP CONSTRAINT IF EXISTS finance_records_earlier_amounts_check;
ALTER TABLE public.finance_records ADD CONSTRAINT finance_records_earlier_amounts_check CHECK (earlier_amounts IS NULL OR jsonb_typeof(earlier_amounts)='array');

CREATE OR REPLACE FUNCTION public.keep_earlier_amounts() RETURNS trigger
LANGUAGE plpgsql SET search_path=public AS $$
DECLARE setting text:=coalesce(current_setting('finance.amount_from',true),''); named boolean; since date; starts date; was jsonb;
BEGIN
 -- Rows written by a verified restore or an undo keep exactly what they were saved with.
 IF public.finance_restore_active() OR coalesce(current_setting('finance.restore_transaction',true),'0')='1' THEN RETURN NEW; END IF;
 -- The setting names one record, so another schedule written by the same save is left alone.
 named:=split_part(setting,':',1)=NEW.id::text;
 IF NOT named AND (NEW.amount,NEW.currency) IS NOT DISTINCT FROM (OLD.amount,OLD.currency) THEN RETURN NEW; END IF;
 since:=date_trunc('month',CASE WHEN named THEN split_part(setting,':',2)::date ELSE (now() AT TIME ZONE 'Asia/Tashkent')::date END)::date;
 starts:=date_trunc('month',coalesce(NEW.date,since))::date;
 IF since<=starts THEN NEW.earlier_amounts:=NULL; RETURN NEW; END IF;
 -- What the month before the change had.
 SELECT x.e INTO was FROM jsonb_array_elements(coalesce(OLD.earlier_amounts,'[]'::jsonb)) WITH ORDINALITY x(e,n)
  WHERE (x.e->>'until')::date>=since ORDER BY x.n LIMIT 1;
 was:=jsonb_build_object('until',since,'amount',coalesce((was->>'amount')::numeric,OLD.amount),'currency',coalesce(was->>'currency',OLD.currency));
 NEW.earlier_amounts:=(SELECT coalesce(jsonb_agg(x.e ORDER BY x.n),'[]'::jsonb) FROM jsonb_array_elements(coalesce(OLD.earlier_amounts,'[]'::jsonb)) WITH ORDINALITY x(e,n)
   WHERE (x.e->>'until')::date<since AND (x.e->>'until')::date>starts)
  ||CASE WHEN ((was->>'amount')::numeric,was->>'currency') IS DISTINCT FROM (NEW.amount,NEW.currency) THEN jsonb_build_array(was) ELSE '[]'::jsonb END;
 IF NEW.earlier_amounts='[]'::jsonb THEN NEW.earlier_amounts:=NULL; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.keep_earlier_amounts() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS keep_earlier_amounts ON public.finance_records;
CREATE TRIGGER keep_earlier_amounts BEFORE UPDATE ON public.finance_records
FOR EACH ROW WHEN (OLD.frequency<>'Once' AND NEW.frequency<>'Once'
 AND NEW.kind IN ('Salary','Rent income','Business income','Other income','Rent expense','Living expense','Charity','Other expense'))
EXECUTE FUNCTION public.keep_earlier_amounts();

DO $patch$
DECLARE definition text; edit text[]; found integer;
BEGIN
 -- The record form: amount_from is taken out of the record before its columns are read.
 definition:=pg_get_functiondef('public.save_finance_record(jsonb,bigint)'::regprocedure);
 IF position('amount_from' IN definition)=0 THEN
  FOREACH edit SLICE 1 IN ARRAY ARRAY[
   [$o$DECLARE existing public.finance_records;$o$,$n$DECLARE amount_from date:=(p_record->>'amount_from')::date; existing public.finance_records;$n$],
   [$o$ FOR key IN SELECT jsonb_object_keys(p_record) LOOP$o$,$n$ p_record:=p_record-'amount_from';
 FOR key IN SELECT jsonb_object_keys(p_record) LOOP$n$],
   -- The same amount from an earlier month is still a change while a later month holds the older one.
   [$o$ THEN RETURN jsonb_build_array(to_jsonb(existing)); END IF;$o$,$n$ THEN
   IF amount_from IS NULL OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(existing.earlier_amounts,'[]'::jsonb)) e WHERE (e->>'until')::date>amount_from) THEN RETURN jsonb_build_array(to_jsonb(existing)); END IF;
  END IF;$n$],
   [$o$ EXECUTE format('INSERT INTO public.finance_records(%s)$o$,$n$ PERFORM set_config('finance.amount_from',CASE WHEN amount_from IS NULL THEN '' ELSE (p_record->>'id')::uuid||':'||amount_from END,true);
 EXECUTE format('INSERT INTO public.finance_records(%s)$n$],
   [$o$ RETURN jsonb_build_array(to_jsonb(saved));$o$,$n$ PERFORM set_config('finance.amount_from','',true);
 RETURN jsonb_build_array(to_jsonb(saved));$n$]] LOOP
   found:=(length(definition)-length(replace(definition,edit[1],'')))/length(edit[1]);
   IF found<>1 THEN RAISE EXCEPTION 'Unexpected function definition: save_finance_record (% matches for %)',found,edit[1]; END IF;
   definition:=replace(definition,edit[1],edit[2]);
  END LOOP;
  EXECUTE definition;
 END IF;
 -- The income source form: the source's schedule is the record whose amount changes.
 definition:=pg_get_functiondef('public.save_income_source(jsonb)'::regprocedure);
 IF position('amount_from' IN definition)=0 THEN
  FOREACH edit SLICE 1 IN ARRAY ARRAY[
   [$o$  INSERT INTO public.finance_records(id,user_id,name,kind,currency,amount,date,frequency,$o$,$n$  PERFORM set_config('finance.amount_from',CASE WHEN p_data->>'amount_from' IS NULL THEN '' ELSE schedule||':'||(p_data->>'amount_from')::date END,true);
  INSERT INTO public.finance_records(id,user_id,name,kind,currency,amount,date,frequency,$n$],
   [$o$  GET DIAGNOSTICS written=ROW_COUNT;$o$,$n$  GET DIAGNOSTICS written=ROW_COUNT;
  PERFORM set_config('finance.amount_from','',true);$n$]] LOOP
   found:=(length(definition)-length(replace(definition,edit[1],'')))/length(edit[1]);
   IF found<>1 THEN RAISE EXCEPTION 'Unexpected function definition: save_income_source (% matches for %)',found,edit[1]; END IF;
   definition:=replace(definition,edit[1],edit[2]);
  END LOOP;
  EXECUTE definition;
 END IF;
END $patch$;

-- The capability version moves to 187, so the app can ask for this migration.
CREATE OR REPLACE FUNCTION public.finance_capabilities() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 SELECT jsonb_build_object('schema_version',187,'record_revisions',true,'verified_restore',true)
$$;

NOTIFY pgrst,'reload schema';
COMMIT;
