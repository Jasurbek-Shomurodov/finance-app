-- A transaction's comment changes right in its details. Apply after 175.
-- * set_transaction_note writes one transaction's notes and nothing else, returning 1 when it changed and 0 when the
--   comment was already that text. It reaches the transactions a larger action wrote too (transfer and trade fees,
--   account operation fees, tracker income and expenses), because a comment moves no balance. A mortgage payment keeps
--   its comment on the payment itself and changes it through its own Edit, so it is left alone here.
-- * linked_category_change (migration 164) lets the notes of such a linked transaction change, besides its category,
--   business and owner; a mortgage payment's stay guarded.
-- No existing row changes. Re-runnable.
BEGIN;

-- What may change on a linked transaction without touching a balance.
CREATE OR REPLACE FUNCTION public.linked_category_change(o public.finance_records,n public.finance_records) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=public AS $$
 SELECT (o.mortgage_payment_id IS NOT NULL OR o.movement_id IS NOT NULL OR o.operation_id IS NOT NULL OR o.history_event_id IS NOT NULL)
  AND (n.kind=o.kind OR (o.kind IN ('Rent expense','Living expense','Charity','Other expense') AND n.kind IN ('Rent expense','Living expense','Charity','Other expense')))
  AND (n.business_id IS NOT DISTINCT FROM o.business_id OR o.history_event_id IS NULL)
  -- A mortgage payment's comment lives on the payment (edit_mortgage_payment), so only the others' notes change here.
  AND (to_jsonb(n)-ARRAY['kind','custom_category_id','name','business_id','member_id','shared',CASE WHEN o.mortgage_payment_id IS NULL THEN 'notes' ELSE 'kind' END])=(to_jsonb(o)-ARRAY['kind','custom_category_id','name','business_id','member_id','shared',CASE WHEN o.mortgage_payment_id IS NULL THEN 'notes' ELSE 'kind' END])
$$;
REVOKE ALL ON FUNCTION public.linked_category_change(public.finance_records,public.finance_records) FROM PUBLIC,anon;

CREATE OR REPLACE FUNCTION public.set_transaction_note(p_id uuid,p_note text) RETURNS integer
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE owner uuid:=public.active_owner(); changed integer;
BEGIN
 IF owner IS NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
 IF p_id IS NULL OR p_note IS NULL THEN RAISE EXCEPTION 'Check the record fields.'; END IF;
 IF length(p_note)>2000 THEN RAISE EXCEPTION 'Notes are too long.'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.finance_records WHERE id=p_id AND user_id=owner AND frequency='Once' AND mortgage_payment_id IS NULL
   AND kind IN ('Salary','Rent income','Business income','Other income','Rent expense','Living expense','Charity','Other expense')) THEN
  RAISE EXCEPTION 'Choose one of your transactions.';
 END IF;
 UPDATE public.finance_records SET notes=p_note WHERE id=p_id AND user_id=owner AND notes IS DISTINCT FROM p_note;
 GET DIAGNOSTICS changed=ROW_COUNT;
 RETURN changed;
END $$;
REVOKE ALL ON FUNCTION public.set_transaction_note(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.set_transaction_note(uuid,text) TO authenticated;

-- The capability version moves to 176, so the app can ask for this migration.
CREATE OR REPLACE FUNCTION public.finance_capabilities() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 SELECT jsonb_build_object('schema_version',176,'record_revisions',true,'verified_restore',true)
$$;

NOTIFY pgrst,'reload schema';
COMMIT;
