-- Live signals (docs/decisions/0042). Pages used to follow tables over "postgres_changes": the live server then read the
-- write-ahead log several times a second and checked the row rules for every reader of every change, which was 28 % of the
-- work of this database. Now the database says itself what changed, once, on private topics:
--   room:<unit_key>  whoever has that chat open
--   calls:<user>     every open page of one person (docs/decisions/0038)
-- A signal is never the only way: pages also ask, seldom while the line is up and often while it is down.

DO $$
BEGIN
  IF to_regclass('realtime.messages') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Listen to own chats" ON realtime.messages;
    CREATE POLICY "Listen to own chats" ON realtime.messages FOR SELECT TO authenticated
      USING (extension = 'broadcast' AND (SELECT realtime.topic()) LIKE 'room:%'
        AND substr((SELECT realtime.topic()), 6) = ANY ((SELECT private.my_chat_unit_keys())::TEXT[]));
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION private.tell_room(p_unit_key TEXT, p_event TEXT, p_what JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM realtime.send(p_what, p_event, 'room:' || p_unit_key, true);
EXCEPTION WHEN OTHERS THEN
  NULL; -- the pages also ask by themselves
END;
$$;
REVOKE ALL ON FUNCTION private.tell_room(TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.tell_people(p_people UUID[], p_event TEXT, p_what JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM realtime.send(p_what, p_event, 'calls:' || u, true) FROM unnest(p_people) u;
EXCEPTION WHEN OTHERS THEN
  NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.tell_people(UUID[], TEXT, JSONB) FROM PUBLIC, anon, authenticated;

-- A message, as locked as it is stored. The lists of up to 64 people hear that something is new; larger
-- groups learn it from the push notice and from asking, because each person is one more row to send.
CREATE OR REPLACE FUNCTION private.tell_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_people UUID[];
BEGIN
  PERFORM private.tell_room(NEW.unit_key, 'message', jsonb_build_object('op', TG_OP, 'row', to_jsonb(NEW) - '{files,mentions,seen_by}'::TEXT[]));
  IF TG_OP = 'INSERT' OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
    v_people := ARRAY(SELECT p FROM private.chat_unit_people(NEW.unit_key) p LIMIT 65);
    IF cardinality(v_people) <= 64 THEN
      PERFORM private.tell_people(v_people, 'chat', jsonb_build_object('key', NEW.unit_key));
    END IF;
  END IF;
  RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER trg_unit_chat_messages_live
  AFTER INSERT OR UPDATE ON public.unit_chat_messages FOR EACH ROW EXECUTE FUNCTION private.tell_message();

CREATE OR REPLACE FUNCTION private.tell_messages_gone()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.tell_room(x.unit_key, 'message', jsonb_build_object('op', 'DELETE', 'ids', x.ids))
  FROM (SELECT g.unit_key, jsonb_agg(g.id) AS ids FROM gone g GROUP BY g.unit_key LIMIT 200) x;
  RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER trg_unit_chat_messages_live_gone
  AFTER DELETE ON public.unit_chat_messages REFERENCING OLD TABLE AS gone FOR EACH STATEMENT EXECUTE FUNCTION private.tell_messages_gone();

-- Reactions, changed texts and votes; what is pinned.
CREATE OR REPLACE FUNCTION private.tell_mark()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.tell_room(NEW.unit_key, 'mark', jsonb_build_object('mark', to_jsonb(NEW)));
  RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER trg_chat_marks_live
  AFTER INSERT OR UPDATE ON public.chat_marks FOR EACH ROW EXECUTE FUNCTION private.tell_mark();

CREATE OR REPLACE FUNCTION private.tell_pin()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.tell_room(CASE WHEN TG_OP = 'DELETE' THEN OLD.unit_key ELSE NEW.unit_key END, 'state', '{}'::JSONB);
  RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER trg_chat_pins_live
  AFTER INSERT OR UPDATE OR DELETE ON public.chat_pins FOR EACH ROW EXECUTE FUNCTION private.tell_pin();

-- As before, and the newest message by name: a page that does not have it reads the chat again.
CREATE OR REPLACE FUNCTION public.unit_chat_state(p_unit_key TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.can_use_chat_unit(p_unit_key) THEN
    RAISE EXCEPTION 'Not your unit' USING ERRCODE = '42501';
  END IF;
  RETURN (
    WITH latest AS (
      SELECT m.id, m.sender_id, m.created_at, m.updated_at FROM public.unit_chat_messages m
      WHERE m.unit_key = p_unit_key ORDER BY m.created_at DESC LIMIT 200
    ), own AS (
      SELECT l.id, l.created_at FROM latest l WHERE l.sender_id = auth.uid() ORDER BY l.created_at DESC LIMIT 20
    )
    SELECT jsonb_build_object(
      'marker', (SELECT count(*)::TEXT || ':' || COALESCE(max(l.updated_at)::TEXT, '') FROM latest l)
        || ':' || COALESCE((SELECT max(k.updated_at)::TEXT FROM public.chat_marks k WHERE k.unit_key = p_unit_key AND k.message_at >= (SELECT min(l.created_at) FROM latest l)), ''),
      'last', (SELECT l.id FROM latest l ORDER BY l.created_at DESC LIMIT 1),
      'seen', (SELECT COALESCE(jsonb_object_agg(o.id, (SELECT count(*) FROM public.unit_chat_reads r
                 WHERE r.unit_key = p_unit_key AND r.seen_at >= o.created_at AND r.user_id <> auth.uid())), '{}'::JSONB) FROM own o),
      'pins', (SELECT COALESCE(jsonb_agg(x.message_id ORDER BY x.pinned_at DESC), '[]'::JSONB) FROM public.chat_pins x WHERE x.unit_key = p_unit_key AND x.until > now()),
      'starred', (SELECT COALESCE(jsonb_agg(o.message_id), '[]'::JSONB) FROM public.chat_own o WHERE o.user_id = auth.uid() AND o.unit_key = p_unit_key AND o.starred_at IS NOT NULL),
      'hidden', (SELECT COALESCE(jsonb_agg(o.message_id), '[]'::JSONB) FROM public.chat_own o WHERE o.user_id = auth.uid() AND o.unit_key = p_unit_key AND o.hidden))
  );
END;
$$;
REVOKE ALL ON FUNCTION public.unit_chat_state(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unit_chat_state(TEXT) TO authenticated;

-- The ticks: said to those who wrote, when somebody has read something new from them.
CREATE OR REPLACE FUNCTION public.mark_unit_chat_seen(target_unit_key TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_before TIMESTAMPTZ;
BEGIN
  IF auth.uid() IS NULL OR NOT private.can_use_chat_unit(target_unit_key) THEN
    RETURN 0;
  END IF;
  SELECT r.seen_at INTO v_before FROM public.unit_chat_reads r WHERE r.unit_key = target_unit_key AND r.user_id = auth.uid();
  INSERT INTO public.unit_chat_reads (unit_key, user_id) VALUES (target_unit_key, auth.uid())
  ON CONFLICT (unit_key, user_id) DO UPDATE SET seen_at = now();
  UPDATE public.chat_prefs p SET unread = false WHERE p.user_id = auth.uid() AND p.unit_key = target_unit_key AND p.unread;
  PERFORM private.tell_people(ARRAY(
    SELECT DISTINCT m.sender_id FROM public.unit_chat_messages m
    WHERE m.unit_key = target_unit_key AND m.created_at > GREATEST(v_before, now() - interval '7 days')
      AND m.sender_id <> auth.uid() AND NOT m.is_event LIMIT 10), 'seen', jsonb_build_object('key', target_unit_key));
  RETURN 1;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_unit_chat_seen(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_unit_chat_seen(TEXT) TO authenticated;

-- Somebody waits for the keys of these chats: the twenty people who read there last are asked, instead of every open
-- page asking every minute whether somebody waits.
CREATE OR REPLACE FUNCTION private.ask_for_keys(p_units TEXT[])
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.tell_people(ARRAY(
    SELECT r.user_id FROM public.unit_chat_reads r WHERE r.unit_key = ANY (p_units)
    GROUP BY r.user_id ORDER BY max(r.seen_at) DESC LIMIT 20), 'keys', '{}'::JSONB);
$$;
REVOKE ALL ON FUNCTION private.ask_for_keys(TEXT[]) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.tell_new_reader()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.ask_for_keys(ARRAY(
    SELECT private.org_unit_keys(NEW.user_id)
    UNION SELECT 'chat:' || c.chat_id FROM public.chat_people c WHERE c.user_id = NEW.user_id));
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL; -- never in the way of a sign-in or a new position
END;
$$;
CREATE OR REPLACE TRIGGER trg_chat_identities_live
  AFTER INSERT ON public.chat_identities FOR EACH ROW EXECUTE FUNCTION private.tell_new_reader();
CREATE OR REPLACE TRIGGER trg_org_members_live
  AFTER INSERT ON public.org_members FOR EACH ROW EXECUTE FUNCTION private.tell_new_reader();
CREATE OR REPLACE TRIGGER trg_org_members_live_moved
  AFTER UPDATE ON public.org_members FOR EACH ROW
  WHEN (OLD.position_key IS DISTINCT FROM NEW.position_key OR OLD.dismissed_at IS DISTINCT FROM NEW.dismissed_at)
  EXECUTE FUNCTION private.tell_new_reader();

-- People who came into a chat or left it: the chat appears in their list or goes, at once.
CREATE OR REPLACE FUNCTION private.tell_chat_people()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.tell_people(ARRAY(SELECT DISTINCT c.user_id FROM changed c LIMIT 200), 'chat', '{}'::JSONB);
  IF TG_OP = 'INSERT' THEN
    PERFORM private.ask_for_keys(ARRAY(SELECT DISTINCT 'chat:' || c.chat_id FROM changed c LIMIT 20));
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER trg_chat_people_live_in
  AFTER INSERT ON public.chat_people REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION private.tell_chat_people();
CREATE OR REPLACE TRIGGER trg_chat_people_live_out
  AFTER DELETE ON public.chat_people REFERENCING OLD TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION private.tell_chat_people();

-- And whoever gets a key hears that it is there.
CREATE OR REPLACE FUNCTION public.give_chat_epoch_keys(p_epoch UUID, p_keys JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_unit TEXT;
  v_given INTEGER;
BEGIN
  SELECT e.unit_key INTO v_unit FROM public.chat_epochs e
  JOIN public.chat_epoch_keys k ON k.epoch_id = e.id AND k.identity_id = private.my_chat_identity_id() WHERE e.id = p_epoch;
  IF v_unit IS NULL OR NOT private.can_use_chat_unit(v_unit) THEN
    RAISE EXCEPTION 'You do not have this key' USING ERRCODE = '42501';
  END IF;
  v_given := private.give_chat_keys(p_epoch, v_unit, p_keys);
  IF v_given > 0 THEN
    PERFORM private.tell_people(ARRAY(
      SELECT DISTINCT i.user_id FROM jsonb_to_recordset(p_keys) AS x(identity UUID) JOIN public.chat_identities i ON i.id = x.identity LIMIT 200),
      'keys', jsonb_build_object('key', v_unit));
  END IF;
  RETURN v_given;
END;
$$;
REVOKE ALL ON FUNCTION public.give_chat_epoch_keys(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.give_chat_epoch_keys(UUID, JSONB) TO authenticated;

-- A new sign-up or a decision about one, for the people who decide.
CREATE OR REPLACE FUNCTION private.tell_signup()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.tell_people(ARRAY(
    SELECT p.id FROM public.profiles p
    WHERE lower(trim(p.role)) = 'admin' OR p.is_ceo OR lower(trim(p.position_title)) IN ('ceo', 'chief executive officer', 'interim ceo', 'chairman')
    LIMIT 50), 'signup', '{}'::JSONB);
  RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER trg_signup_requests_live
  AFTER INSERT OR UPDATE OR DELETE ON public.signup_requests FOR EACH STATEMENT EXECUTE FUNCTION private.tell_signup();

-- The number on the bell.
CREATE OR REPLACE FUNCTION private.tell_inbox()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.tell_people(ARRAY(SELECT DISTINCT f.user_id FROM fresh f LIMIT 200), 'inbox', '{}'::JSONB);
  RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER trg_user_notifications_live
  AFTER INSERT ON public.user_notifications REFERENCING NEW TABLE AS fresh FOR EACH STATEMENT EXECUTE FUNCTION private.tell_inbox();

DO $$
DECLARE
  f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['tell_message', 'tell_messages_gone', 'tell_mark', 'tell_pin', 'tell_new_reader', 'tell_chat_people', 'tell_signup', 'tell_inbox'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION private.%I() FROM PUBLIC, anon, authenticated', f);
  END LOOP;
END;
$$;

-- Two jobs called an edge function every minute, also with nothing to do: 86,000 calls a month.
-- They now look first, and still run every tenth minute, which is when the offload cleans up.
DO $$
DECLARE
  j RECORD;
BEGIN
  IF to_regclass('cron.job') IS NULL THEN
    RETURN;
  END IF;
  FOR j IN
    SELECT c.jobid, rtrim(c.command, E' ;\n\r\t') || w.look AS command
    FROM cron.job c
    JOIN (VALUES
      ('r2-archive-offload', E'\nWHERE extract(minute FROM now())::INT % 10 = 0\n   OR EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = ''corpus-archives'')'),
      ('upload-server-screen', E'\nWHERE extract(minute FROM now())::INT % 10 = 1\n   OR EXISTS (SELECT 1 FROM public.list_unscreened_corpus_uploads(GREATEST(''2026-12-19T15:00:00Z''::TIMESTAMPTZ, now() - interval ''6 hours''), 1))')
    ) AS w(jobname, look) ON w.jobname = c.jobname
    WHERE c.command NOT LIKE '%extract(minute%'
  LOOP
    PERFORM cron.alter_job(job_id := j.jobid, command := j.command);
  END LOOP;
END;
$$;

-- Foreign keys that were looked up without an index when the row they point to goes.
CREATE INDEX IF NOT EXISTS idx_case_intake_hashes_upload_id ON private.case_intake_hashes (upload_id);
CREATE INDEX IF NOT EXISTS idx_meeting_keys_made_by ON private.meeting_keys (made_by);
CREATE INDEX IF NOT EXISTS idx_meeting_notes_from_user ON private.meeting_notes (from_user);
CREATE INDEX IF NOT EXISTS idx_chat_catalog_changed_by ON private.chat_catalog (changed_by);
