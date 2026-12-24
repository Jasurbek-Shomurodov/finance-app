-- An entered amount is never changed by another one (the user's rule, 24 December 2026). Migration 181 kept an asset's
-- estimated monthly income and its income plan at one amount by writing one over the other; both now stay as they were
-- typed, and the monthly estimate counts the plan in force instead of the asset's estimate (assetMonthlyIncome in
-- lib/finance.ts). No saved amount is changed here. The date rule of 181 stays: a plan that replaced an earlier one
-- keeps its own start when the asset is saved.
-- Apply after 181. Re-runnable.
BEGIN;

DROP TRIGGER IF EXISTS sync_income_plan_amount ON public.income_sources;
DROP TRIGGER IF EXISTS sync_new_income_plan_amount ON public.income_sources;
DROP TRIGGER IF EXISTS sync_asset_income_amount ON public.finance_records;
DROP FUNCTION IF EXISTS public.sync_income_plan_amount();
DROP FUNCTION IF EXISTS public.sync_asset_income_amount();
DROP FUNCTION IF EXISTS public.asset_income_plan(uuid,uuid,text);

-- The capability version moves to 182, so the app can ask for this migration.
CREATE OR REPLACE FUNCTION public.finance_capabilities() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 SELECT jsonb_build_object('schema_version',182,'record_revisions',true,'verified_restore',true)
$$;

NOTIFY pgrst,'reload schema';
COMMIT;
