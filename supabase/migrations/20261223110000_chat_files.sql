-- Photos, files and voice messages in chats (docs/decisions/0037). The browser locks a file before it is
-- sent; the key travels inside the locked message. Here is only who may fetch which file, and what
-- has to be deleted from R2 (key chat/<id>). Safe to run twice.
SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.chat_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_key TEXT NOT NULL,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  size BIGINT NOT NULL CHECK (size > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- When a message with it was sent. Until then only its owner sees it.
  sent_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_chat_files_owner ON public.chat_files (owner_id, created_at);
CREATE INDEX IF NOT EXISTS idx_chat_files_unsent ON public.chat_files (created_at) WHERE sent_at IS NULL;
ALTER TABLE public.chat_files ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chat_files FROM PUBLIC, anon, authenticated;

-- Files whose copy in R2 still has to go.
CREATE TABLE IF NOT EXISTS private.chat_file_trash (
  id UUID PRIMARY KEY,
  queued_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
REVOKE ALL ON private.chat_file_trash FROM PUBLIC, anon, authenticated;

ALTER TABLE public.unit_chat_messages ADD COLUMN IF NOT EXISTS files UUID[] NOT NULL DEFAULT '{}' CHECK (cardinality(files) <= 10);
GRANT INSERT (files) ON public.unit_chat_messages TO authenticated;

-- Room for new files of the caller: one id for each size, in the same order.
CREATE OR REPLACE FUNCTION public.start_chat_files(p_unit_key TEXT, p_sizes BIGINT[])
RETURNS UUID[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ids UUID[];
BEGIN
  IF NOT private.can_use_chat_unit(p_unit_key) THEN
    RAISE EXCEPTION 'You are not in this chat' USING ERRCODE = '42501';
  END IF;
  -- 100 MB of file, and what the lock adds.
  IF COALESCE(cardinality(p_sizes), 0) NOT BETWEEN 1 AND 10 OR EXISTS (SELECT 1 FROM unnest(p_sizes) s WHERE s IS NULL OR s NOT BETWEEN 1 AND 104900000) THEN
    RAISE EXCEPTION 'A file can be up to 100 MB' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('chat_files:' || auth.uid(), 0));
  IF (SELECT count(*) + cardinality(p_sizes) > 500 OR COALESCE(sum(f.size), 0) + (SELECT sum(s) FROM unnest(p_sizes) s) > 2000000000
      FROM public.chat_files f WHERE f.owner_id = auth.uid() AND f.created_at > now() - interval '1 day') THEN
    RAISE EXCEPTION 'You have sent very many files today. Try again tomorrow' USING ERRCODE = '54000';
  END IF;
  SELECT array_agg(gen_random_uuid()) INTO v_ids FROM unnest(p_sizes);
  INSERT INTO public.chat_files (id, unit_key, owner_id, size)
  SELECT x.id, p_unit_key, auth.uid(), x.size FROM unnest(v_ids, p_sizes) AS x(id, size);
  RETURN v_ids;
END;
$$;
REVOKE ALL ON FUNCTION public.start_chat_files(TEXT, BIGINT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_chat_files(TEXT, BIGINT[]) TO authenticated;

-- Which of these files the caller may fetch now.
CREATE OR REPLACE FUNCTION public.open_chat_files(p_ids UUID[])
RETURNS SETOF UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT f.id FROM public.chat_files f
  WHERE f.id = ANY (p_ids[1:50]) AND (f.sent_at IS NOT NULL OR f.owner_id = (SELECT auth.uid()))
    AND f.unit_key = ANY ((SELECT private.my_chat_unit_keys())::TEXT[]);
$$;
REVOKE ALL ON FUNCTION public.open_chat_files(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.open_chat_files(UUID[]) TO authenticated;

-- A message carries only new files that its writer put into this chat.
CREATE OR REPLACE FUNCTION private.attach_chat_files()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.chat_files f SET sent_at = now()
  WHERE f.id = ANY (NEW.files) AND f.unit_key = NEW.unit_key AND f.owner_id = NEW.sender_id AND f.sent_at IS NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> cardinality(NEW.files) THEN
    RAISE EXCEPTION 'The file has to be sent again' USING ERRCODE = 'CH002';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.attach_chat_files() FROM PUBLIC, anon, authenticated;
-- After the checks of the message itself (by name).
CREATE OR REPLACE TRIGGER trg_unit_chat_messages_zz_files
  BEFORE INSERT ON public.unit_chat_messages FOR EACH ROW WHEN (cardinality(NEW.files) > 0) EXECUTE FUNCTION private.attach_chat_files();

-- The files go with their message, however it goes.
CREATE OR REPLACE FUNCTION private.drop_chat_files()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  WITH gone AS (DELETE FROM public.chat_files f WHERE f.id = ANY (OLD.files) RETURNING f.id)
  INSERT INTO private.chat_file_trash (id) SELECT g.id FROM gone g ON CONFLICT DO NOTHING;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.drop_chat_files() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER trg_unit_chat_messages_files_gone
  AFTER DELETE ON public.unit_chat_messages FOR EACH ROW WHEN (cardinality(OLD.files) > 0) EXECUTE FUNCTION private.drop_chat_files();
CREATE OR REPLACE TRIGGER trg_unit_chat_messages_files_deleted
  AFTER UPDATE OF deleted_at ON public.unit_chat_messages FOR EACH ROW
  WHEN (cardinality(OLD.files) > 0 AND NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL) EXECUTE FUNCTION private.drop_chat_files();

-- As before, and without the list of files.
CREATE OR REPLACE FUNCTION public.delete_chat_message(p_message_id UUID)
RETURNS public.unit_chat_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.unit_chat_messages;
BEGIN
  SELECT * INTO v_row FROM public.unit_chat_messages m WHERE m.id = p_message_id AND m.sender_id = auth.uid() AND NOT m.is_event;
  IF NOT FOUND OR NOT private.can_use_chat_unit(v_row.unit_key) THEN
    RAISE EXCEPTION 'Only your own message can be deleted' USING ERRCODE = '42501';
  END IF;
  UPDATE public.unit_chat_messages m SET reply_preview = 'Deleted message' WHERE m.reply_to_id = p_message_id;
  UPDATE public.unit_chat_messages m SET body = 'Deleted message', reply_to_id = NULL, reply_preview = NULL, bump_count = 0, bumped_by = '{}', files = '{}', deleted_at = now()
  WHERE m.id = p_message_id RETURNING * INTO v_row;
  RETURN v_row;
END;
$$;

-- As before, but a last message with files comes whole too.
CREATE OR REPLACE FUNCTION public.my_chat_list()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH rows AS (
    SELECT u.unit_key AS key, u.unread, g.id AS chat_id, COALESCE(g.kind, 'room') AS kind, g.name AS group_name, g.created_by, g.created_at,
           me.is_admin, last.id AS message_id, last.body, last.sender_id, last.sender_name, last.at, last.is_event, last.deleted, o.id AS other_id, o.name AS other_name,
           o.title AS other_title, o.avatar_url AS other_avatar, o.gone
    FROM private.my_chat_unread() u
    LEFT JOIN public.chats g ON g.id = CASE WHEN u.unit_key LIKE 'chat:%' THEN substr(u.unit_key, 6)::UUID END
    LEFT JOIN public.chat_people me ON me.chat_id = g.id AND me.user_id = (SELECT auth.uid())
    LEFT JOIN LATERAL (
      SELECT m.id, CASE WHEN m.body NOT LIKE 'e1.%' THEN left(m.body, 160) ELSE m.body END AS body, m.sender_id, m.sender_name, m.created_at AS at, m.is_event, m.deleted_at IS NOT NULL AS deleted
      FROM public.unit_chat_messages m WHERE m.unit_key = u.unit_key ORDER BY m.created_at DESC LIMIT 1
    ) last ON true
    LEFT JOIN LATERAL (
      SELECT p.id, COALESCE(NULLIF(trim(p.full_name), ''), 'Member') AS name, COALESCE(NULLIF(trim(p.position_title), ''), 'Member') AS title, p.avatar_url,
             EXISTS (SELECT 1 FROM public.org_members x WHERE x.user_id = p.id AND x.dismissed_at IS NOT NULL) AS gone
      FROM public.chat_people c JOIN public.profiles p ON p.id = c.user_id
      WHERE g.kind = 'direct' AND c.chat_id = g.id AND c.user_id <> (SELECT auth.uid())
    ) o ON true
  )
  SELECT jsonb_build_object('can_start', private.can_start_chat(), 'chats', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'key', r.key, 'kind', r.kind, 'unread', r.unread,
      'name', COALESCE(r.group_name, r.other_name, CASE WHEN r.kind = 'direct' THEN 'Deleted account' END), 'title', r.other_title, 'avatar_url', r.other_avatar,
      'other_id', r.other_id, 'gone', CASE WHEN r.kind = 'direct' THEN COALESCE(r.gone, true) ELSE false END,
      'admin', COALESCE(r.is_admin, false), 'people', CASE WHEN r.kind = 'group' THEN (SELECT count(*) FROM public.chat_people c WHERE c.chat_id = r.chat_id) END,
      'at', COALESCE(r.at, r.created_at),
      'last', CASE WHEN r.at IS NOT NULL THEN jsonb_build_object('id', r.message_id, 'body', r.body, 'sender_id', r.sender_id, 'sender_name', r.sender_name, 'event', r.is_event, 'deleted', r.deleted) END)
      ORDER BY COALESCE(r.at, r.created_at) DESC NULLS LAST, r.key)
    FROM rows r
    -- As on any phone: an opened chat without a message does not reach the other person.
    WHERE r.kind <> 'direct' OR r.at IS NOT NULL OR r.created_by = (SELECT auth.uid())
  ), '[]'::JSONB));
$$;

-- chat-files?action=sweep: what to delete from R2 next. A file without a message goes after a day.
CREATE OR REPLACE FUNCTION public.claim_chat_file_trash()
RETURNS UUID[]
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH unsent AS (
    DELETE FROM public.chat_files f WHERE f.sent_at IS NULL AND f.created_at < now() - interval '1 day' RETURNING f.id
  ), queued AS (
    INSERT INTO private.chat_file_trash (id) SELECT u.id FROM unsent u ON CONFLICT DO NOTHING RETURNING id
  )
  SELECT COALESCE(array_agg(x.id), '{}') FROM (
    SELECT id FROM queued UNION SELECT t.id FROM private.chat_file_trash t LIMIT 200
  ) x;
$$;
REVOKE ALL ON FUNCTION public.claim_chat_file_trash() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_chat_file_trash() TO service_role;

CREATE OR REPLACE FUNCTION public.chat_files_deleted(p_ids UUID[])
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$ DELETE FROM private.chat_file_trash t WHERE t.id = ANY (p_ids); $$;
REVOKE ALL ON FUNCTION public.chat_files_deleted(UUID[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat_files_deleted(UUID[]) TO service_role;

SELECT cron.unschedule('chat-files-sweep') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'chat-files-sweep');
SELECT cron.schedule(
  'chat-files-sweep',
  '*/5 * * * *',
  $job$SELECT net.http_post(
    url := 'https://vtvxsofkpbtreuzprfxg.supabase.co/functions/v1/chat-files?action=sweep',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-dispatch-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'prompt_push_dispatch_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 25000
  ) WHERE EXISTS (SELECT 1 FROM private.chat_file_trash)
       OR EXISTS (SELECT 1 FROM public.chat_files f WHERE f.sent_at IS NULL AND f.created_at < now() - interval '1 day');$job$
);
