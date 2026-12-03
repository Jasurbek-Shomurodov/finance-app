-- Every loan says which account its money moved through. Apply after 176.
-- Money lent leaves a cash account; a loan or debt taken lands in one. Until now only new money lent could name its
-- account (lend_from_account, migrations 121 and 170), so a loan saved without one, and every loan or debt, showed no
-- account at all. `link_loan_account` ties a saved Money lent, Loan or Debt to a cash account, new or old: the opening
-- amount (the record's first tracked balance, on its own day) moves through the account on that day, the way
-- lend_from_account records it: the opening balance becomes zero and a tracker addition of that amount, linked to the
-- account, follows it at once. Every later balance stays as it was, so the record's amount does not change. A back-dated
-- movement leaves the account's balance to today's snapshot, as migration 159 does. One transaction; the link takes
-- the record's id, so a retry after a lost response moves no more cash, and a record is linked once.
-- `save_loan_with_account` saves the record and links it together, for a new loan or debt and for Edit record.
BEGIN;

CREATE OR REPLACE FUNCTION public.link_loan_account(p_record uuid,p_account uuid,p_rate numeric,p_rate_date date,p_account_currency text,p_record_currency text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE owner uuid:=public.active_owner(); a public.finance_records; r public.finance_records; opening public.investment_history;
 prior public.investment_account_links; delta numeric; last_day date; dated boolean;
BEGIN
 IF owner IS NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(owner::text,0));
 PERFORM id FROM public.finance_records WHERE id IN(p_account,p_record) AND user_id=owner ORDER BY id FOR UPDATE;
 SELECT * INTO a FROM public.finance_records WHERE id=p_account AND user_id=owner AND kind='Cash';
 SELECT * INTO r FROM public.finance_records WHERE id=p_record AND user_id=owner AND kind IN ('Money lent','Loan','Debt');
 IF a.id IS NULL OR r.id IS NULL THEN RAISE EXCEPTION 'Choose one of your cash accounts.'; END IF;
 IF p_rate IS NULL OR p_rate<=0 OR p_rate>1e15 OR p_rate::text IN ('NaN','Infinity','-Infinity') OR p_rate_date IS NULL
 OR p_account_currency IS DISTINCT FROM a.currency OR p_record_currency IS DISTINCT FROM r.currency
 OR (a.currency=r.currency AND p_rate<>1) THEN RAISE EXCEPTION 'Check the dated exchange rate.'; END IF;
 SELECT * INTO prior FROM public.investment_account_links WHERE id=r.id;
 IF FOUND THEN
  IF prior.account_id<>a.id OR coalesce(prior.exchange_rate,1)<>p_rate THEN RAISE EXCEPTION 'This loan is already linked to an account.'; END IF;
  RETURN (SELECT jsonb_build_array(to_jsonb(x)) FROM public.finance_records x WHERE x.id=r.id);
 END IF;
 -- The opening amount is the first tracked balance; a record opened at zero has nothing to move.
 SELECT * INTO opening FROM public.investment_history WHERE record_id=r.id AND balance IS NOT NULL ORDER BY occurred_on,created_at,id LIMIT 1;
 IF opening.id IS NULL OR opening.event_type<>'baseline' OR opening.balance<=0 OR EXISTS(SELECT 1 FROM public.investment_history WHERE id=r.id)
  THEN RAISE EXCEPTION 'This loan has no opening amount to link.'; END IF;
 IF p_rate_date>opening.occurred_on THEN RAISE EXCEPTION 'Check the dated exchange rate.'; END IF;
 delta:=CASE WHEN r.kind='Money lent' THEN -opening.balance ELSE opening.balance END/p_rate;
 IF a.amount+delta<0 THEN RAISE EXCEPTION 'Not enough money in the selected cash account.'; END IF;
 IF a.amount+delta>1e15 THEN RAISE EXCEPTION 'Check the tracker fields.'; END IF;
 -- The loan: it opens at zero and the opening amount is added through the account straight after.
 UPDATE public.investment_history SET balance=0 WHERE id=opening.id;
 INSERT INTO public.investment_history(id,user_id,record_id,event_type,occurred_on,amount,balance,notes,created_at)
 VALUES(r.id,owner,r.id,'contribution',opening.occurred_on,opening.balance,opening.balance,'',opening.created_at+interval '1 microsecond');
 -- The account, as record_investment_with_fx moves it (migration 159 for a day before its latest balance).
 SELECT max(occurred_on) INTO last_day FROM public.investment_history WHERE record_id=a.id AND balance IS NOT NULL;
 dated:=opening.occurred_on>=coalesce(last_day,opening.occurred_on);
 IF dated THEN PERFORM set_config('finance.history_write','1',true); END IF;
 UPDATE public.finance_records SET amount=amount+delta WHERE id=a.id;
 PERFORM set_config('finance.history_write','0',true);
 INSERT INTO public.investment_history(user_id,record_id,event_type,occurred_on,amount,balance,notes)
 VALUES(owner,a.id,CASE WHEN delta<0 THEN 'withdrawal' ELSE 'contribution' END,opening.occurred_on,abs(delta),CASE WHEN dated THEN a.amount+delta END,'');
 INSERT INTO public.investment_account_links(id,user_id,account_id,amount,exchange_rate,rate_date,account_currency,record_currency)
 VALUES(r.id,owner,a.id,delta,p_rate,p_rate_date,a.currency,r.currency);
 RETURN (SELECT jsonb_build_array(to_jsonb(x)) FROM public.finance_records x WHERE x.id=r.id);
END $$;
REVOKE ALL ON FUNCTION public.link_loan_account(uuid,uuid,numeric,date,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.link_loan_account(uuid,uuid,numeric,date,text,text) TO authenticated;

-- A loan or debt saved, new or edited, and linked to its account in the same transaction.
CREATE OR REPLACE FUNCTION public.save_loan_with_account(p_record jsonb,p_expected_revision bigint,p_account uuid,p_rate numeric,p_rate_date date,p_account_currency text,p_record_currency text) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
 IF jsonb_typeof(p_record)<>'object' OR NOT (p_record->>'kind')=ANY(ARRAY['Money lent','Loan','Debt']) OR p_account IS NULL
 OR p_record->>'currency' IS DISTINCT FROM p_record_currency THEN RAISE EXCEPTION 'Check the record fields.'; END IF;
 -- A retry of a save that already went through finds the link and changes nothing.
 IF NOT EXISTS(SELECT 1 FROM public.investment_account_links WHERE id=(p_record->>'id')::uuid) THEN
  PERFORM public.save_finance_record(p_record,p_expected_revision);
 END IF;
 RETURN public.link_loan_account((p_record->>'id')::uuid,p_account,p_rate,p_rate_date,p_account_currency,p_record_currency);
END $$;
REVOKE ALL ON FUNCTION public.save_loan_with_account(jsonb,bigint,uuid,numeric,date,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_loan_with_account(jsonb,bigint,uuid,numeric,date,text,text) TO authenticated;

-- The capability version moves to 177, so the app can ask for this migration.
CREATE OR REPLACE FUNCTION public.finance_capabilities() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 SELECT jsonb_build_object('schema_version',177,'record_revisions',true,'verified_restore',true)
$$;

NOTIFY pgrst,'reload schema';
COMMIT;
