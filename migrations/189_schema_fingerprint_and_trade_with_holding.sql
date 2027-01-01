-- Migration 189: the shape of the schema can be compared with database/setup.sql, and a trade into a coin the account
-- does not hold yet is one request.
--
-- 1. finance_schema_fingerprint(): one mark per table, column, constraint, index, policy, trigger and function of the
--    public schema, and what anon and authenticated may do with each table and function. scripts/check-migrations.mjs
--    asks the live database for it and compares it with the same function run on database/setup.sql in PGlite, so a
--    database that reports the right schema_version while missing a constraint value or a trigger is named
--    (the review of 31 December 2026, DB-028). Server-only. Marks are built to read the same on any Postgres build:
--    a function is its source without comments and white space, and not-null constraints (catalogued as constraints
--    from Postgres 18) are read from the column.
-- 2. What that comparison found on the live database is stated again here, as setup.sql has it: four trigger functions
--    whose statements stood in another order, four helper functions authenticated could still call directly, and the
--    right to delete from user_preferences (no policy allowed it).
-- 3. record_trade_with_holding(): the Trade dialog's new holding and its trade in one transaction. Before, the holding
--    was saved by one request and the trade by the next, so a tab closed in between left an empty holding behind.
BEGIN;

CREATE OR REPLACE FUNCTION public.finance_schema_fingerprint() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 WITH rel AS (
  SELECT c.oid,c.relname::text AS name,c.relrowsecurity,c.relforcerowsecurity FROM pg_class c
  WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p')
   AND NOT EXISTS(SELECT 1 FROM pg_depend d WHERE d.classid='pg_class'::regclass AND d.objid=c.oid AND d.deptype='e')
 ), fn AS (
  SELECT p.oid,p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' AS name,p.prosrc,p.prosecdef,p.provolatile,p.proisstrict,p.proconfig,l.lanname
  FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang
  WHERE p.pronamespace='public'::regnamespace AND p.prokind IN ('f','p')
   AND NOT EXISTS(SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e')
 ), item(kind,name,mark) AS (
  SELECT 'tables',rel.name,concat('row security ',rel.relrowsecurity::text,', forced ',rel.relforcerowsecurity::text) FROM rel
  UNION ALL
  SELECT 'columns',rel.name||'.'||a.attname,md5(concat_ws('|',format_type(a.atttypid,a.atttypmod),a.attnotnull,coalesce(pg_get_expr(d.adbin,d.adrelid),''),a.attgenerated::text,a.attidentity::text))
  FROM rel JOIN pg_attribute a ON a.attrelid=rel.oid AND a.attnum>0 AND NOT a.attisdropped LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
  UNION ALL
  SELECT 'constraints',rel.name||'.'||c.conname,md5(pg_get_constraintdef(c.oid))
  FROM rel JOIN pg_constraint c ON c.conrelid=rel.oid AND c.contype IN ('c','f','p','u','x')
  UNION ALL
  SELECT 'indexes',rel.name||'.'||i.relname,md5(pg_get_indexdef(x.indexrelid))
  FROM rel JOIN pg_index x ON x.indrelid=rel.oid JOIN pg_class i ON i.oid=x.indexrelid
  UNION ALL
  SELECT 'policies',rel.name||'.'||p.polname,md5(concat_ws('|',p.polpermissive,p.polcmd::text,(SELECT coalesce(string_agg(CASE WHEN r=0 THEN 'public' ELSE pg_get_userbyid(r) END,',' ORDER BY 1),'') FROM unnest(p.polroles) r),coalesce(pg_get_expr(p.polqual,p.polrelid),''),coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'')))
  FROM rel JOIN pg_policy p ON p.polrelid=rel.oid
  UNION ALL
  SELECT 'triggers',rel.name||'.'||t.tgname,md5(concat_ws('|',pg_get_triggerdef(t.oid),t.tgenabled::text))
  FROM rel JOIN pg_trigger t ON t.tgrelid=rel.oid AND NOT t.tgisinternal
  UNION ALL
  SELECT 'functions',fn.name,md5(concat_ws('|',regexp_replace(regexp_replace(regexp_replace(fn.prosrc,'/\*.*?\*/','','g'),'--[^\n]*','','g'),'\s+','','g'),fn.lanname::text,fn.prosecdef,fn.provolatile::text,fn.proisstrict,coalesce(pg_get_function_result(fn.oid),''),pg_get_function_arguments(fn.oid),coalesce(array_to_string(fn.proconfig,','),'')))
  FROM fn
  UNION ALL
  SELECT 'function_grants',fn.name,concat('anon ',has_function_privilege('anon',fn.oid,'EXECUTE')::text,', authenticated ',has_function_privilege('authenticated',fn.oid,'EXECUTE')::text) FROM fn
  UNION ALL
  SELECT 'table_grants',rel.name,concat('anon ',coalesce((SELECT string_agg(x,',' ORDER BY x) FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) x WHERE has_table_privilege('anon',rel.oid,x)),'nothing'),
   ', authenticated ',coalesce((SELECT string_agg(x,',' ORDER BY x) FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) x WHERE has_table_privilege('authenticated',rel.oid,x)),'nothing')) FROM rel
 )
 SELECT coalesce(jsonb_object_agg(kind,names),'{}'::jsonb) FROM (SELECT kind,jsonb_object_agg(name,mark) AS names FROM item GROUP BY kind) kinds
$$;
REVOKE ALL ON FUNCTION public.finance_schema_fingerprint() FROM PUBLIC,anon,authenticated;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
 GRANT EXECUTE ON FUNCTION public.finance_schema_fingerprint() TO service_role;
END IF; END $$;

-- The four guards of linked transactions, as setup.sql builds them (the restore check first). Older migrations patched
-- them by text, and on the live database the same statements had ended up in another order.
CREATE OR REPLACE FUNCTION public.guard_investment_history_record()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
 IF public.finance_restore_active() THEN
  IF TG_LEVEL='STATEMENT' THEN RETURN NULL; ELSIF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
 END IF;
 IF TG_OP='UPDATE' AND NEW.user_id=public.active_owner() AND (to_jsonb(NEW)-'custom_category_id')=(to_jsonb(OLD)-'custom_category_id') THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND NEW.user_id=public.active_owner() AND public.linked_category_change(OLD,NEW) THEN RETURN NEW; END IF;
 IF TG_OP='DELETE' AND NOT EXISTS(SELECT 1 FROM auth.users WHERE id=OLD.user_id) THEN RETURN OLD; END IF;
 IF TG_OP='DELETE' AND OLD.id::text=current_setting('finance.linked_delete',true) THEN RETURN OLD; END IF;
 IF TG_OP IN ('UPDATE','DELETE') AND OLD.history_event_id IS NOT NULL THEN RAISE EXCEPTION 'Tracked cash movements cannot be edited or deleted.'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 IF TG_OP='UPDATE' AND (NEW.kind<>OLD.kind OR NEW.currency<>OLD.currency) AND public.record_has_linked_money(OLD.id) THEN
  IF OLD.kind='Mortgage' THEN RAISE EXCEPTION 'A mortgage with payments must keep its category and currency.'; END IF;
  RAISE EXCEPTION 'Records with linked payments keep their category and currency.';
 END IF;
 IF NEW.history_event_id IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM public.investment_history h JOIN public.finance_records r ON r.id=h.record_id
  WHERE h.id=NEW.history_event_id AND NEW.id=h.id AND h.user_id=NEW.user_id AND r.user_id=NEW.user_id
  AND NEW.amount=h.amount AND NEW.currency=r.currency AND NEW.date=h.occurred_on AND NEW.frequency='Once'
  AND ((h.event_type='income' AND NEW.kind=CASE WHEN r.kind='Property' THEN 'Rent income' ELSE 'Other income' END) OR (h.event_type='expense' AND NEW.kind='Other expense'))
 ) THEN RAISE EXCEPTION 'Invalid tracked cash movement.'; END IF;
 RETURN NEW;
END $function$
;
CREATE OR REPLACE FUNCTION public.guard_mortgage_payment_record()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
 IF public.finance_restore_active() THEN
  IF TG_LEVEL='STATEMENT' THEN RETURN NULL; ELSIF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
 END IF;
 IF TG_OP='UPDATE' AND NEW.user_id=public.active_owner() AND (to_jsonb(NEW)-'custom_category_id')=(to_jsonb(OLD)-'custom_category_id') THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND NEW.user_id=public.active_owner() AND public.linked_category_change(OLD,NEW) THEN RETURN NEW; END IF;
 IF TG_OP='DELETE' AND NOT EXISTS(SELECT 1 FROM auth.users WHERE id=OLD.user_id) THEN RETURN OLD; END IF;
 IF TG_OP='DELETE' AND OLD.id::text=current_setting('finance.linked_delete',true) THEN RETURN OLD; END IF;
 IF TG_OP IN ('UPDATE','DELETE') AND OLD.mortgage_payment_id IS NOT NULL THEN
  RAISE EXCEPTION 'Payment records cannot be edited or deleted.';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 IF TG_OP='UPDATE' AND (NEW.kind<>OLD.kind OR NEW.currency<>OLD.currency)
    AND EXISTS(SELECT 1 FROM public.mortgage_payments WHERE mortgage_id=OLD.id) THEN
  RAISE EXCEPTION 'A mortgage with payments must keep its category and currency.';
 END IF;
 IF NEW.mortgage_payment_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM public.mortgage_payments p JOIN public.finance_records m ON m.id=p.mortgage_id
  WHERE p.id=NEW.mortgage_payment_id AND NEW.id=p.id AND p.user_id=NEW.user_id
  AND m.user_id=NEW.user_id AND NEW.kind IN ('Rent expense','Living expense','Charity','Other expense') AND NEW.currency=m.currency
  AND NEW.payment_principal=p.principal AND NEW.payment_interest=p.interest AND NEW.amount=p.principal+p.interest AND NEW.date=p.paid_on AND NEW.frequency='Once'
 ) THEN RAISE EXCEPTION 'Invalid mortgage payment record'; END IF;
 RETURN NEW;
END $function$
;
CREATE OR REPLACE FUNCTION public.guard_movement_record()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE movement public.asset_movements; source public.finance_records; target public.finance_records;
BEGIN
 IF public.finance_restore_active() THEN
  IF TG_LEVEL='STATEMENT' THEN RETURN NULL; ELSIF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
 END IF;
 IF TG_OP='UPDATE' AND NEW.user_id=public.active_owner() AND (to_jsonb(NEW)-'custom_category_id')=(to_jsonb(OLD)-'custom_category_id') THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND NEW.user_id=public.active_owner() AND public.linked_category_change(OLD,NEW) THEN RETURN NEW; END IF;
 IF TG_OP='DELETE' AND NOT EXISTS(SELECT 1 FROM auth.users WHERE id=OLD.user_id) THEN RETURN OLD; END IF;
 IF TG_OP='DELETE' AND OLD.id::text=current_setting('finance.linked_delete',true) THEN RETURN OLD; END IF;
 IF TG_OP<>'INSERT' AND OLD.movement_id IS NOT NULL THEN RAISE EXCEPTION 'Movement income and fees cannot be edited or deleted.'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 IF NEW.movement_id IS NOT NULL THEN
  SELECT * INTO movement FROM public.asset_movements WHERE id=NEW.movement_id AND user_id=NEW.user_id;
  SELECT * INTO source FROM public.finance_records WHERE id=movement.source_id;
  SELECT * INTO target FROM public.finance_records WHERE id=movement.target_id;
  IF movement.id IS NULL OR NEW.frequency<>'Once' OR NEW.date<>movement.occurred_on OR NEW.account_id IS NOT NULL
   OR (movement.kind='interest' AND (NEW.kind<>'Other income' OR NEW.amount<>movement.received OR NEW.currency<>target.currency))
   OR (movement.kind<>'interest' AND (NEW.kind<>'Other expense' OR NEW.amount<>movement.fee OR NEW.currency<>CASE WHEN movement.kind='buy' THEN target.currency ELSE source.currency END OR movement.fee<=0))
  THEN RAISE EXCEPTION 'Invalid movement income or fee.'; END IF;
 END IF;
 RETURN NEW;
END $function$
;
CREATE OR REPLACE FUNCTION public.guard_operation_record()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
 IF public.finance_restore_active() THEN
  IF TG_LEVEL='STATEMENT' THEN RETURN NULL; ELSIF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
 END IF;
 IF TG_OP='UPDATE' AND NEW.user_id=public.active_owner() AND (to_jsonb(NEW)-'custom_category_id')=(to_jsonb(OLD)-'custom_category_id') THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND NEW.user_id=public.active_owner() AND public.linked_category_change(OLD,NEW) THEN RETURN NEW; END IF;
 IF TG_OP='DELETE' AND NOT EXISTS(SELECT 1 FROM auth.users WHERE id=OLD.user_id) THEN RETURN OLD; END IF;
 IF TG_OP='DELETE' AND OLD.id::text=current_setting('finance.linked_delete',true) THEN RETURN OLD; END IF;
 IF OLD.operation_id IS NOT NULL THEN RAISE EXCEPTION 'Account operation fees cannot be edited or deleted.'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $function$
;

-- Helpers only SECURITY DEFINER functions call: a signed-in person has no business calling them directly. Where the
-- database grants new functions to authenticated by default (Supabase), revoking from PUBLIC and anon left that grant.
REVOKE ALL ON FUNCTION public.finance_backup_state(),public.finance_backup_tables(),public.schedule_day_in(integer,date),public.linked_category_change(public.finance_records,public.finance_records) FROM PUBLIC,anon,authenticated;
-- Preferences are read, created and changed by their owner; no policy lets anyone delete a row.
REVOKE DELETE,TRUNCATE,REFERENCES,TRIGGER ON public.user_preferences FROM authenticated;

-- A trade into a coin or a share the account does not hold yet: the empty holding and the trade that fills it, saved
-- together or not at all. Both are saved by the functions that save them apart (save_finance_record and
-- record_asset_movement), so validation, the household's rights and the answers are theirs. The same request sent
-- again finds the trade on file and is answered as record_asset_movement answers a repeat, with nothing saved twice.
CREATE OR REPLACE FUNCTION public.record_trade_with_holding(p_record jsonb,p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE owner uuid:=public.active_owner(); item uuid; holding uuid;
BEGIN
 IF owner IS NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
 IF p_record IS NULL OR p_data IS NULL OR jsonb_typeof(p_record)<>'object' OR jsonb_typeof(p_data)<>'object' THEN RAISE EXCEPTION 'Check the movement fields.'; END IF;
 item:=(p_data->>'id')::uuid; holding:=(p_record->>'id')::uuid;
 -- Only what the trade receives, and only as an empty holding of an investment account: the trade fills it.
 IF item IS NULL OR holding IS NULL OR holding IS DISTINCT FROM (p_data->>'target_id')::uuid
  OR coalesce(p_data->>'kind','') NOT IN ('buy','sell') OR coalesce(p_record->>'kind','') NOT IN ('Stock','Crypto')
  OR p_record->>'holding_account_id' IS NULL
  OR coalesce((p_record->>'quantity')::numeric,0)<>0 OR coalesce((p_record->>'amount')::numeric,0)<>0 OR coalesce((p_record->>'cost')::numeric,0)<>0
  THEN RAISE EXCEPTION 'Check the movement fields.'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(owner::text,0));
 IF EXISTS(SELECT 1 FROM public.asset_movements WHERE id=item) THEN RETURN public.record_asset_movement(p_data); END IF;
 PERFORM public.save_finance_record(p_record,NULL);
 RETURN public.record_asset_movement(p_data);
END $$;
REVOKE ALL ON FUNCTION public.record_trade_with_holding(jsonb,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.record_trade_with_holding(jsonb,jsonb) TO authenticated;

-- The capability version moves to 189, so the app can ask for this migration.
CREATE OR REPLACE FUNCTION public.finance_capabilities() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 SELECT jsonb_build_object('schema_version',189,'record_revisions',true,'verified_restore',true)
$$;

NOTIFY pgrst,'reload schema';
COMMIT;
