-- Three earlier changes are stated again, and the Telegram bot learns which updates it has handled. Apply after 187.
-- * The live database reported version 186 while missing parts of 057, 080 and 138: a cash account kind, fourteen of
--   the thirty languages, and the check that names the reason when two recurring bills meet in one category. Each is
--   written here as database/setup.sql has it today, so a database that already has them does not change.
-- * telegram_updates keeps the last update taken for each chat. Telegram delivers an update again when the webhook
--   dies or answers with an error, and a typed answer applied twice would answer the next question too.
--   claim_telegram_update takes an update for a minute; the webhook marks it handled, and one never marked can be
--   taken again once the minute has passed, so an update nobody handled is not lost.
-- * telegram_unlinked_account finds an account whose sign-up in Telegram stopped after the account was created and
--   before its chat was linked, so the same person can finish instead of being told the number is taken. Only what
--   the server wrote counts as proof: the Telegram user in app_metadata, a confirmed number, no email, never signed in.
-- No existing row changes. Re-runnable.
BEGIN;

-- Migration 057: cash accounts are a kind of holding account.
ALTER TABLE public.holding_accounts DROP CONSTRAINT IF EXISTS holding_accounts_kind_check;
ALTER TABLE public.holding_accounts ADD CONSTRAINT holding_accounts_kind_check CHECK(kind IN ('Cash','Stock','Crypto'));

-- Migration 080: thirty interface languages.
ALTER TABLE public.user_preferences DROP CONSTRAINT IF EXISTS user_preferences_language_check;
ALTER TABLE public.user_preferences ADD CONSTRAINT user_preferences_language_check
 CHECK (language IN ('en','es','es-MX','pt','fr','ru','ar','ur','hi','bn','zh','ja','ko','th','vi','uz','de','it','tr','id','ms','pl','uk','nl','cs','ro','fa','he','fil','sw'));

-- Migration 138: a category has one active bill, and moving a second one in says why it cannot.
CREATE OR REPLACE FUNCTION public.guard_category_bill_move() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF public.finance_restore_active() THEN RETURN NEW; END IF;
 IF EXISTS(SELECT 1 FROM public.finance_records other WHERE other.user_id=NEW.user_id AND other.id<>NEW.id AND other.custom_category_id=NEW.custom_category_id
  AND other.frequency<>'Once' AND NOT other.archived AND other.kind IN ('Rent expense','Living expense','Charity','Other expense')) THEN
  RAISE EXCEPTION 'Both categories have a recurring bill. Archive one of them first.';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_category_bill_move() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS guard_category_bill_move ON public.finance_records;
CREATE TRIGGER guard_category_bill_move BEFORE UPDATE OF custom_category_id ON public.finance_records
 FOR EACH ROW WHEN (NEW.custom_category_id IS NOT NULL AND NEW.custom_category_id IS DISTINCT FROM OLD.custom_category_id AND NEW.frequency<>'Once' AND NOT NEW.archived
  AND NEW.kind IN ('Rent expense','Living expense','Charity','Other expense')) EXECUTE FUNCTION public.guard_category_bill_move();

-- The last Telegram update taken for each chat. Server-only, like telegram_drafts; a chat needs no account to have a
-- row, so rows are removed by age (the daily digest run), not with an account.
CREATE TABLE IF NOT EXISTS public.telegram_updates (
 chat_id bigint PRIMARY KEY,
 update_id bigint NOT NULL,
 handled boolean NOT NULL DEFAULT false,
 lease_until timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.telegram_updates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.telegram_updates FROM PUBLIC,anon,authenticated;
CREATE INDEX IF NOT EXISTS telegram_updates_updated_at ON public.telegram_updates (updated_at);

-- Takes an update for its chat and says what to do with it:
--   new  - handle it. It is held for a minute, longer than the webhook may run.
--   done - already handled, or older than the chat's last: answer and do nothing.
--   busy - taken less than a minute ago and not marked handled: another delivery is at work, or died. Ask again later.
-- An update taken and never marked handled is given out again after its minute, so one that nobody handled is not
-- lost. Telegram numbers updates upwards, but starts from a random number after a week without any, so a row
-- untouched for three days gives way to any number.
CREATE OR REPLACE FUNCTION public.claim_telegram_update(p_chat_id bigint,p_update_id bigint) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE seen public.telegram_updates%ROWTYPE;
BEGIN
 INSERT INTO public.telegram_updates(chat_id,update_id,lease_until) VALUES(p_chat_id,p_update_id,now()+interval '60 seconds')
 ON CONFLICT (chat_id) DO NOTHING;
 IF FOUND THEN RETURN 'new'; END IF;
 SELECT * INTO seen FROM public.telegram_updates WHERE chat_id=p_chat_id FOR UPDATE;
 IF NOT FOUND THEN RETURN 'busy'; END IF;
 IF seen.update_id<p_update_id OR seen.updated_at<now()-interval '3 days' THEN
  UPDATE public.telegram_updates SET update_id=p_update_id,handled=false,lease_until=now()+interval '60 seconds',updated_at=now() WHERE chat_id=p_chat_id;
  RETURN 'new';
 END IF;
 IF seen.update_id>p_update_id OR seen.handled THEN RETURN 'done'; END IF;
 IF seen.lease_until>now() THEN RETURN 'busy'; END IF;
 UPDATE public.telegram_updates SET lease_until=now()+interval '60 seconds',updated_at=now() WHERE chat_id=p_chat_id;
 RETURN 'new';
END $$;
REVOKE ALL ON FUNCTION public.claim_telegram_update(bigint,bigint) FROM PUBLIC,anon,authenticated;

-- The account that holds a phone number and was left by a sign-up in Telegram that stopped before its chat was linked,
-- with the Telegram user it was created for. Everything it is recognised by is written by the server alone: the
-- Telegram user in app_metadata (user_metadata can be edited by the person signed in), a number the server confirmed,
-- no email, and no sign-in ever. An account in use, or one somebody prepared themselves, never matches.
CREATE OR REPLACE FUNCTION public.telegram_unlinked_account(p_phone text) RETURNS TABLE(user_id uuid,telegram_user_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT u.id,to_jsonb(u)->'raw_app_meta_data'->>'telegram_user_id' FROM auth.users u
 WHERE ltrim(to_jsonb(u)->>'phone','+')=ltrim(p_phone,'+') AND ltrim(p_phone,'+')<>''
  AND to_jsonb(u)->'raw_app_meta_data'->>'telegram_user_id' IS NOT NULL
  AND to_jsonb(u)->>'phone_confirmed_at' IS NOT NULL AND to_jsonb(u)->>'last_sign_in_at' IS NULL
  AND coalesce(to_jsonb(u)->>'email','')='' AND to_jsonb(u)->>'email_confirmed_at' IS NULL
  AND NOT EXISTS(SELECT 1 FROM public.telegram_subscriptions s WHERE s.user_id=u.id)
$$;
REVOKE ALL ON FUNCTION public.telegram_unlinked_account(text) FROM PUBLIC,anon,authenticated;

DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
 GRANT SELECT,INSERT,UPDATE,DELETE ON public.telegram_updates TO service_role;
 GRANT EXECUTE ON FUNCTION public.claim_telegram_update(bigint,bigint) TO service_role;
 GRANT EXECUTE ON FUNCTION public.telegram_unlinked_account(text) TO service_role;
END IF; END $$;

-- The capability version moves to 188, so the app can ask for this migration.
CREATE OR REPLACE FUNCTION public.finance_capabilities() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 SELECT jsonb_build_object('schema_version',188,'record_revisions',true,'verified_restore',true)
$$;

NOTIFY pgrst,'reload schema';
COMMIT;
