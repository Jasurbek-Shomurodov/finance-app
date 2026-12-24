-- A property's or a business's estimated monthly income and the monthly income plan made from it are one figure. The plan
-- took the estimate when it was made (044), and after that each kept its own: an amount edited in Recurring or Income
-- sources left the estimate as it was, so Upcoming payments and the cash forecast read the new amount while the monthly
-- estimate, the surplus and Goals still counted the old one. An edit of either now changes the other.
-- * It holds between an asset and its one active monthly plan in the same currency. A plan with another rhythm, a paused
--   plan or several plans for one asset keep their own amounts. A plan that ends before a newer one starts has been
--   replaced by it (a rent that went up), so only the newer one counts.
-- * A plan that becomes that one plan (added, resumed, made monthly) gives the estimate its amount. A plan whose dates
--   alone change carries nothing, unless they decide which of several plans is the current one.
-- * Saving an asset moves its plans to the asset's date (047); a plan that replaced an earlier one now keeps its own start.
-- * An estimate cleared to zero leaves the plan alone, and a closed asset is not touched.
-- * Repair: where the plan's amount was edited (Record edit history) and the estimate was not edited after it, the
--   estimate takes the plan's amount. Pairs that differ for any other reason stay as they are.
-- Apply after 180. Re-runnable.
BEGIN;

-- The asset's one active monthly plan in its currency, or null when it has none or several. Replaced plans do not count.
CREATE OR REPLACE FUNCTION public.asset_income_plan(p_owner uuid,p_asset uuid,p_currency text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT (array_agg(s.id))[1] FROM public.income_sources s
 WHERE s.user_id=p_owner AND s.linked_record_id=p_asset AND NOT s.archived
  AND NOT EXISTS(SELECT 1 FROM public.income_sources newer WHERE newer.user_id=s.user_id AND newer.linked_record_id=s.linked_record_id
   AND NOT newer.archived AND newer.mode='fixed' AND newer.start_date>s.end_date)
 HAVING count(*)=1 AND bool_and(s.mode='fixed' AND s.frequency='Monthly' AND s.currency=p_currency AND s.schedule_id IS NOT NULL)
$$;
REVOKE ALL ON FUNCTION public.asset_income_plan(uuid,uuid,text) FROM PUBLIC,anon,authenticated;

-- Plan to asset.
CREATE OR REPLACE FUNCTION public.sync_income_plan_amount() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF public.finance_restore_active() OR NEW.linked_record_id IS NULL THEN RETURN NEW; END IF;
 -- Only the dates changed: by the asset's own save (a nested trigger), or on the asset's only active plan.
 IF TG_OP='UPDATE' AND (OLD.amount,OLD.archived,OLD.mode,OLD.frequency,OLD.currency,OLD.linked_record_id) IS NOT DISTINCT FROM (NEW.amount,NEW.archived,NEW.mode,NEW.frequency,NEW.currency,NEW.linked_record_id)
  AND (pg_trigger_depth()>1 OR NOT EXISTS(SELECT 1 FROM public.income_sources other WHERE other.user_id=NEW.user_id AND other.linked_record_id=NEW.linked_record_id AND other.id<>NEW.id AND NOT other.archived))
 THEN RETURN NEW; END IF;
 -- The saved plan may leave another one as the asset's current plan, so the current one is looked up, not assumed.
 UPDATE public.finance_records asset SET estimated_monthly_income=plan.amount
 FROM public.income_sources plan
 WHERE asset.id=NEW.linked_record_id AND asset.user_id=NEW.user_id AND asset.kind IN ('Property','Business') AND asset.closed_on IS NULL
  AND asset.estimated_monthly_income>0 AND plan.linked_record_id=asset.id AND plan.user_id=asset.user_id
  AND plan.amount>0 AND plan.amount<>asset.estimated_monthly_income
  AND plan.id=public.asset_income_plan(asset.user_id,asset.id,asset.currency);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.sync_income_plan_amount() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS sync_income_plan_amount ON public.income_sources;
CREATE TRIGGER sync_income_plan_amount AFTER UPDATE ON public.income_sources FOR EACH ROW
WHEN ((OLD.amount,OLD.archived,OLD.mode,OLD.frequency,OLD.currency,OLD.start_date,OLD.end_date,OLD.linked_record_id) IS DISTINCT FROM (NEW.amount,NEW.archived,NEW.mode,NEW.frequency,NEW.currency,NEW.start_date,NEW.end_date,NEW.linked_record_id))
EXECUTE FUNCTION public.sync_income_plan_amount();
DROP TRIGGER IF EXISTS sync_new_income_plan_amount ON public.income_sources;
CREATE TRIGGER sync_new_income_plan_amount AFTER INSERT ON public.income_sources FOR EACH ROW EXECUTE FUNCTION public.sync_income_plan_amount();

-- Asset to plan.
CREATE OR REPLACE FUNCTION public.sync_asset_income_amount() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE plan uuid; previous_write text;
BEGIN
 IF public.finance_restore_active() OR NEW.kind NOT IN ('Property','Business') OR coalesce(NEW.estimated_monthly_income,0)<=0 THEN RETURN NEW; END IF;
 -- Serialize with save_income_source, including concurrent asset edits.
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text,0));
 plan:=public.asset_income_plan(NEW.user_id,NEW.id,NEW.currency);
 IF plan IS NULL OR EXISTS(SELECT 1 FROM public.income_sources WHERE id=plan AND amount=NEW.estimated_monthly_income) THEN RETURN NEW; END IF;
 previous_write:=coalesce(current_setting('finance.income_source_write',true),'0');
 PERFORM set_config('finance.income_source_write','1',true);
 UPDATE public.finance_records SET amount=NEW.estimated_monthly_income WHERE user_id=NEW.user_id AND id=(SELECT schedule_id FROM public.income_sources WHERE id=plan);
 UPDATE public.income_sources SET amount=NEW.estimated_monthly_income WHERE id=plan;
 PERFORM set_config('finance.income_source_write',previous_write,true);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.sync_asset_income_amount() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS sync_asset_income_amount ON public.finance_records;
CREATE TRIGGER sync_asset_income_amount AFTER UPDATE OF estimated_monthly_income ON public.finance_records
FOR EACH ROW WHEN (OLD.estimated_monthly_income IS DISTINCT FROM NEW.estimated_monthly_income) EXECUTE FUNCTION public.sync_asset_income_amount();

-- An asset's date still moves its plans, except one that began after an earlier plan ended.
CREATE OR REPLACE FUNCTION public.sync_asset_income_schedule_date() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE source public.income_sources; previous_write text;
BEGIN
 IF public.finance_restore_active() THEN RETURN NEW; END IF;
 IF NEW.kind NOT IN ('Business','Property') THEN RETURN NEW; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text,0));
 previous_write:=coalesce(current_setting('finance.income_source_write',true),'0');
 FOR source IN SELECT * FROM public.income_sources WHERE user_id=NEW.user_id AND linked_record_id=NEW.id AND mode='fixed' AND NOT archived AND (start_date IS DISTINCT FROM NEW.date OR EXISTS (SELECT 1 FROM public.finance_records schedule WHERE schedule.id=income_sources.schedule_id AND schedule.user_id=NEW.user_id AND schedule.date IS DISTINCT FROM NEW.date))
  AND NOT EXISTS(SELECT 1 FROM public.income_sources earlier WHERE earlier.user_id=NEW.user_id AND earlier.linked_record_id=NEW.id AND earlier.mode='fixed' AND NOT earlier.archived AND earlier.end_date<income_sources.start_date)
  FOR UPDATE LOOP
  IF source.end_date IS NOT NULL AND source.end_date<NEW.date THEN
   RAISE EXCEPTION 'The income plan ends before this record date. Update its end date in Income sources first.';
  END IF;
  PERFORM set_config('finance.income_source_write','1',true);
  UPDATE public.finance_records SET date=NEW.date WHERE id=source.schedule_id AND user_id=NEW.user_id;
  UPDATE public.income_sources SET start_date=NEW.date WHERE id=source.id AND user_id=NEW.user_id;
 END LOOP;
 PERFORM set_config('finance.income_source_write',previous_write,true);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.sync_asset_income_schedule_date() FROM PUBLIC,anon,authenticated;

-- Repair.
UPDATE public.finance_records asset SET estimated_monthly_income=s.amount
FROM public.income_sources s
CROSS JOIN LATERAL (SELECT max(h.changed_at) AS at FROM public.record_edit_history h WHERE h.record_id=s.schedule_id AND h.user_id=s.user_id
 AND h.after_record IS NOT NULL AND (h.before_record->>'amount')::numeric<>(h.after_record->>'amount')::numeric) plan_edit
WHERE s.linked_record_id=asset.id AND s.user_id=asset.user_id AND s.amount>0 AND asset.kind IN ('Property','Business') AND asset.closed_on IS NULL
 AND asset.estimated_monthly_income>0 AND asset.estimated_monthly_income<>s.amount
 AND public.asset_income_plan(asset.user_id,asset.id,asset.currency)=s.id AND plan_edit.at IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM public.record_edit_history h WHERE h.record_id=asset.id AND h.user_id=asset.user_id AND h.after_record IS NOT NULL
  AND h.changed_at>=plan_edit.at AND (h.before_record->>'estimated_monthly_income') IS DISTINCT FROM (h.after_record->>'estimated_monthly_income'));

-- The capability version moves to 181, so the app can ask for this migration.
CREATE OR REPLACE FUNCTION public.finance_capabilities() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 SELECT jsonb_build_object('schema_version',181,'record_revisions',true,'verified_restore',true)
$$;

NOTIFY pgrst,'reload schema';
COMMIT;
