-- One person's loans are renamed together. Apply after 177.
-- Loans & debts gathers every loan of one kind under one name on one card (lib/loan-cards.ts): the name, spaces
-- squeezed and case ignored, is the person. Each loan stays its own row, with its own dates, amount, account and
-- history; no table is added. `rename_loan_person` gives every Money lent, Loan, Debt or Mortgage of one kind whose
-- name matches `p_from` that way the name `p_to`, in one statement, so a typo ("Uncle Sherzot") is fixed or merged into
-- the right person at once. It touches only the name of the active workspace's loans of that kind and returns how
-- many changed. No existing row changes when this is applied. Re-runnable.
BEGIN;

CREATE OR REPLACE FUNCTION public.loan_person_key(p_name text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=public AS $$
 SELECT lower(regexp_replace(btrim(coalesce(p_name,'')),'\s+',' ','g'))
$$;
REVOKE ALL ON FUNCTION public.loan_person_key(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.loan_person_key(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.rename_loan_person(p_kind text,p_from text,p_to text) RETURNS integer
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE owner uuid:=public.active_owner(); next_name text:=regexp_replace(btrim(coalesce(p_to,'')),'\s+',' ','g'); changed integer;
BEGIN
 IF owner IS NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
 IF p_kind IS NULL OR p_kind NOT IN ('Money lent','Loan','Debt','Mortgage') OR public.loan_person_key(p_from)='' THEN RAISE EXCEPTION 'Check the record fields.'; END IF;
 IF next_name='' OR length(next_name)>120 THEN RAISE EXCEPTION 'Enter a name.'; END IF;
 UPDATE public.finance_records SET name=next_name
  WHERE user_id=owner AND kind=p_kind AND public.loan_person_key(name)=public.loan_person_key(p_from) AND name IS DISTINCT FROM next_name;
 GET DIAGNOSTICS changed=ROW_COUNT;
 RETURN changed;
END $$;
REVOKE ALL ON FUNCTION public.rename_loan_person(text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.rename_loan_person(text,text,text) TO authenticated;

-- The capability version moves to 178, so the app can ask for this migration.
CREATE OR REPLACE FUNCTION public.finance_capabilities() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 SELECT jsonb_build_object('schema_version',178,'record_revisions',true,'verified_restore',true)
$$;

NOTIFY pgrst,'reload schema';
COMMIT;
