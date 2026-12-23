-- A trade records what the holding was worth at the trade's own price. record_asset_movement valued the units left on
-- each side at the record's saved price, which for a quoted coin or share is the price of the day it was typed: a swap
-- into Bitcoin weeks later drew the whole holding at that old price until the next live quote. The app now says which
-- sides have a market price (source_quoted, target_quoted in p_data), and those are valued at the trade's price before
-- its fee. A holding valued by hand keeps its saved price, and so does a call that says nothing. The saved price itself
-- does not change. Deleting a trade then finds a last snapshot that is right at its own price, not the saved one, so
-- restore_linked_balance no longer adds a value at the old price when the units match what the last trade left.
-- No existing row changes. Re-runnable.
BEGIN;

DO $patch$
DECLARE definition text; item record; found integer;
BEGIN
 FOR item IN SELECT * FROM (VALUES
  ('public.record_asset_movement(jsonb)',
   $old$CASE WHEN a_units THEN aa*a.amount ELSE aa END,memo)$old$,
   $new$CASE WHEN a_units THEN aa*CASE WHEN coalesce((p_data->>'source_quoted')::boolean,false) THEN (av+CASE WHEN action='sell' THEN fee ELSE 0 END)/sent ELSE a.amount END ELSE aa END,memo)$new$),
  ('public.record_asset_movement(jsonb)',
   $old$CASE WHEN bb=0 THEN bv/received ELSE b.amount END ELSE ba END,memo)$old$,
   $new$CASE WHEN bb=0 THEN bv/received WHEN coalesce((p_data->>'target_quoted')::boolean,false) AND (action<>'buy' OR bv>fee) THEN (bv-CASE WHEN action='buy' THEN fee ELSE 0 END)/received ELSE b.amount END ELSE ba END,memo)$new$),
  ('public.restore_linked_balance(uuid,numeric,numeric,numeric)',
   $old$THEN p_quantity ELSE 1 END THEN '1' ELSE '0' END,true)$old$,
   $new$THEN p_quantity ELSE 1 END OR (units AND public.last_trade_left(r.id,p_quantity)) THEN '1' ELSE '0' END,true)$new$)
 ) AS patches(fn,old_text,new_text) LOOP
  definition:=pg_get_functiondef(item.fn::regprocedure);
  IF position(item.new_text IN definition)>0 THEN CONTINUE; END IF;
  found:=(length(definition)-length(replace(definition,item.old_text,'')))/length(item.old_text);
  IF found<>1 THEN RAISE EXCEPTION 'Unexpected function definition: % (% matches)',item.fn,found; END IF;
  EXECUTE replace(definition,item.old_text,item.new_text);
 END LOOP;
END $patch$;

-- Whether the holding's last recorded value was written by its last remaining trade, and that trade left these units.
CREATE OR REPLACE FUNCTION public.last_trade_left(p_record uuid,p_quantity numeric) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT coalesce((SELECT CASE WHEN m.source_id=p_record THEN m.source_after ELSE m.target_after END=p_quantity
   AND h.occurred_on=m.occurred_on AND h.created_at>=m.created_at AND h.created_at<m.created_at+interval '1 minute'
  FROM (SELECT * FROM public.asset_movements WHERE user_id=public.active_owner() AND (source_id=p_record OR target_id=p_record) ORDER BY created_at DESC,id DESC LIMIT 1) m
  CROSS JOIN (SELECT * FROM public.investment_history WHERE user_id=public.active_owner() AND record_id=p_record AND balance IS NOT NULL ORDER BY occurred_on DESC,created_at DESC,id DESC LIMIT 1) h),false)
$$;
REVOKE ALL ON FUNCTION public.last_trade_left(uuid,numeric) FROM PUBLIC,anon,authenticated;

-- The capability version moves to 180, so the app can ask for this migration.
CREATE OR REPLACE FUNCTION public.finance_capabilities() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 SELECT jsonb_build_object('schema_version',180,'record_revisions',true,'verified_restore',true)
$$;

NOTIFY pgrst,'reload schema';
COMMIT;
