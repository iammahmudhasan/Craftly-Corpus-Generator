-- Groups with everything people know from WhatsApp, and one group with everybody (docs/decisions/0040).
-- Reactions, changed texts, votes, the picture and the description of a group are locked like messages.
-- Safe to run twice.
SET lock_timeout = '3s';

ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS everyone BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS admins_send BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS members_edit BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS members_add BOOLEAN NOT NULL DEFAULT false;
-- New messages go after this many days.
ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS vanish_days INTEGER CHECK (vanish_days IN (1, 7, 90));
ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS invite UUID UNIQUE;
CREATE UNIQUE INDEX IF NOT EXISTS idx_chats_everyone ON public.chats (everyone) WHERE everyone;

ALTER TABLE public.unit_chat_messages ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
ALTER TABLE public.unit_chat_messages ADD COLUMN IF NOT EXISTS deleted_by UUID;
-- Who is called by name, so that a push also reaches somebody who muted the chat. The text stays locked.
ALTER TABLE public.unit_chat_messages ADD COLUMN IF NOT EXISTS mentions UUID[] NOT NULL DEFAULT '{}';
ALTER TABLE public.unit_chat_messages DROP CONSTRAINT IF EXISTS unit_chat_messages_mentions_check;
ALTER TABLE public.unit_chat_messages ADD CONSTRAINT unit_chat_messages_mentions_check CHECK (cardinality(mentions) <= 50);
GRANT INSERT (mentions) ON public.unit_chat_messages TO authenticated;
CREATE INDEX IF NOT EXISTS idx_unit_chat_messages_expires ON public.unit_chat_messages (expires_at) WHERE expires_at IS NOT NULL;

-- The picture and the description of a group, locked with a key of the group.
CREATE TABLE IF NOT EXISTS public.chat_about (
  chat_id UUID NOT NULL REFERENCES public.chats(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('text', 'photo')),
  note_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (body LIKE 'e1.%' AND char_length(body) <= 90000),
  PRIMARY KEY (chat_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_chat_about_user ON public.chat_about (user_id);

-- One reaction, one changed text and one vote for each person and message. Without a body it was taken back.
CREATE TABLE IF NOT EXISTS public.chat_marks (
  message_id UUID NOT NULL REFERENCES public.unit_chat_messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('react', 'edit', 'vote')),
  unit_key TEXT NOT NULL,
  message_at TIMESTAMPTZ NOT NULL,
  note_id UUID NOT NULL,
  body TEXT CHECK (body LIKE 'e1.%' AND char_length(body) <= CASE kind WHEN 'edit' THEN 40000 ELSE 2000 END),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_chat_marks_unit ON public.chat_marks (unit_key, message_at);
CREATE INDEX IF NOT EXISTS idx_chat_marks_user ON public.chat_marks (user_id);

CREATE TABLE IF NOT EXISTS public.chat_pins (
  message_id UUID PRIMARY KEY REFERENCES public.unit_chat_messages(id) ON DELETE CASCADE,
  unit_key TEXT NOT NULL,
  pinned_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  pinned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  until TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_pins_unit ON public.chat_pins (unit_key);
CREATE INDEX IF NOT EXISTS idx_chat_pins_by ON public.chat_pins (pinned_by);

-- What one person keeps for themselves: starred messages, and messages deleted only for them.
CREATE TABLE IF NOT EXISTS public.chat_own (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  message_id UUID NOT NULL REFERENCES public.unit_chat_messages(id) ON DELETE CASCADE,
  unit_key TEXT NOT NULL,
  starred_at TIMESTAMPTZ,
  hidden BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (user_id, message_id)
);
CREATE INDEX IF NOT EXISTS idx_chat_own_unit ON public.chat_own (user_id, unit_key);
CREATE INDEX IF NOT EXISTS idx_chat_own_message ON public.chat_own (message_id);

CREATE TABLE IF NOT EXISTS public.chat_prefs (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  unit_key TEXT NOT NULL,
  muted_until TIMESTAMPTZ,
  pinned_at TIMESTAMPTZ,
  archived BOOLEAN NOT NULL DEFAULT false,
  unread BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (user_id, unit_key)
);

ALTER TABLE public.chat_about ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_pins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_own ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_prefs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chat_about, public.chat_marks, public.chat_pins, public.chat_own, public.chat_prefs FROM PUBLIC, anon, authenticated;
-- Marks also arrive live, so they can be read; they are written only through set_chat_mark.
GRANT SELECT ON public.chat_marks TO authenticated;
DROP POLICY IF EXISTS "People in a chat read its marks" ON public.chat_marks;
CREATE POLICY "People in a chat read its marks" ON public.chat_marks FOR SELECT TO authenticated
  USING (unit_key = ANY ((SELECT private.my_chat_unit_keys())::TEXT[]));
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables t WHERE t.pubname = 'supabase_realtime' AND t.schemaname = 'public' AND t.tablename = 'chat_marks') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_marks;
  END IF;
END $$;

-- Helpers -----------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.check_chat_lock(p_unit_key TEXT, p_body TEXT)
RETURNS VOID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_key TEXT := substring(p_body FROM '^e1\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.[A-Za-z0-9+/]{40,}={0,2}$');
BEGIN
  IF v_key IS NULL OR v_key::UUID IS DISTINCT FROM (SELECT e.id FROM public.chat_epochs e WHERE e.unit_key = p_unit_key ORDER BY e.seq DESC LIMIT 1) THEN
    RAISE EXCEPTION 'The key of this chat has changed' USING ERRCODE = 'CH001';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION private.check_chat_lock(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- A message the caller can read. Lines of the database and deleted messages take nothing.
CREATE OR REPLACE FUNCTION private.my_chat_message(p_message UUID)
RETURNS public.unit_chat_messages
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.unit_chat_messages;
BEGIN
  SELECT * INTO v_row FROM public.unit_chat_messages m WHERE m.id = p_message AND NOT m.is_event AND m.deleted_at IS NULL;
  IF NOT FOUND OR NOT private.can_use_chat_unit(v_row.unit_key) THEN
    RAISE EXCEPTION 'This message is no longer here' USING ERRCODE = '42501';
  END IF;
  RETURN v_row;
END;
$$;
REVOKE ALL ON FUNCTION private.my_chat_message(UUID) FROM PUBLIC, anon, authenticated;

-- Changing a group: always its admins, and everybody in it where the admins allow that.
CREATE OR REPLACE FUNCTION private.chat_group_may(p_chat UUID, p_what TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM 1 FROM public.chats c WHERE c.id = p_chat AND c.kind = 'group' FOR UPDATE;
  IF NOT private.can_use_chat_unit('chat:' || p_chat)
     OR NOT EXISTS (SELECT 1 FROM public.chats c JOIN public.chat_people p ON p.chat_id = c.id
                    WHERE c.id = p_chat AND c.kind = 'group' AND p.user_id = auth.uid()
                      AND (p.is_admin OR (p_what = 'edit' AND c.members_edit) OR (p_what = 'add' AND c.members_add))) THEN
    RAISE EXCEPTION 'Only an admin of the group can change it' USING ERRCODE = '42501';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION private.chat_group_may(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- The group with everybody ------------------------------------------------------------------------

-- Everyone who signed the conduct and can sign in. The Chairman and the Interim CEO are its admins.
CREATE OR REPLACE FUNCTION private.fill_everyone_group()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id UUID;
  v_first UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('chat_everyone', 0));
  SELECT c.id INTO v_id FROM public.chats c WHERE c.everyone;
  IF v_id IS NULL THEN
    SELECT s.user_id INTO v_first FROM private.org_seats s WHERE NOT s.side AND s.level = 'ceo' AND s.interim ORDER BY s.user_id LIMIT 1;
    INSERT INTO public.chats (kind, name, everyone, created_by) VALUES ('group', 'All of Craftly', true, v_first) RETURNING id INTO v_id;
    IF v_first IS NOT NULL THEN
      INSERT INTO public.unit_chat_messages (unit_key, sender_id, body, is_event) VALUES ('chat:' || v_id, v_first, 'created the group "All of Craftly"', true);
    END IF;
  END IF;
  INSERT INTO public.chat_people (chat_id, user_id, is_admin)
  SELECT v_id, r, EXISTS (SELECT 1 FROM private.org_seats s WHERE s.user_id = r AND NOT s.side AND (s.level = 'chairman' OR (s.level = 'ceo' AND s.interim)))
  FROM private.reachable_people(ARRAY(SELECT s.user_id FROM public.conduct_signatures s)) r
  ON CONFLICT DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION private.fill_everyone_group() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.join_everyone_group()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  BEGIN
    PERFORM private.fill_everyone_group();
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Everyone group: %', SQLERRM; -- never stops somebody from signing
  END;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.join_everyone_group() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER trg_conduct_signatures_everyone
  AFTER INSERT ON public.conduct_signatures FOR EACH STATEMENT EXECUTE FUNCTION private.join_everyone_group();
CREATE OR REPLACE TRIGGER trg_org_members_back_in_everyone
  AFTER UPDATE OF dismissed_at ON public.org_members FOR EACH ROW
  WHEN (NEW.dismissed_at IS NULL AND OLD.dismissed_at IS NOT NULL) EXECUTE FUNCTION private.join_everyone_group();
SELECT private.fill_everyone_group() WHERE EXISTS (SELECT 1 FROM public.conduct_signatures);

-- Changing a group --------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.add_chat_people(p_chat_id UUID, p_user_ids UUID[])
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_added UUID[];
BEGIN
  PERFORM private.chat_group_may(p_chat_id, 'add');
  WITH added AS (
    INSERT INTO public.chat_people (chat_id, user_id) SELECT p_chat_id, r FROM private.reachable_people(p_user_ids) r
    ON CONFLICT DO NOTHING RETURNING user_id
  ) SELECT array_agg(user_id) INTO v_added FROM added;
  IF (SELECT count(*) FROM public.chat_people c WHERE c.chat_id = p_chat_id) > 256 AND NOT EXISTS (SELECT 1 FROM public.chats c WHERE c.id = p_chat_id AND c.everyone) THEN
    RAISE EXCEPTION 'A group has at most 256 people' USING ERRCODE = '22023';
  END IF;
  IF v_added IS NOT NULL THEN
    -- Back in a group they were in before: it counts as new for them.
    DELETE FROM public.unit_chat_reads r WHERE r.unit_key = 'chat:' || p_chat_id AND r.user_id = ANY (v_added);
    PERFORM private.chat_event(p_chat_id, 'added ' || private.chat_names(v_added));
  END IF;
  RETURN COALESCE(cardinality(v_added), 0);
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_chat_person(p_chat_id UUID, p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.chats c WHERE c.id = p_chat_id AND c.everyone) THEN
    RAISE EXCEPTION 'Everybody stays in this group. You can mute it' USING ERRCODE = '22023';
  END IF;
  IF p_user_id = auth.uid() THEN
    PERFORM 1 FROM public.chats c WHERE c.id = p_chat_id AND c.kind = 'group' FOR UPDATE;
    IF NOT FOUND OR NOT private.can_use_chat_unit('chat:' || p_chat_id) THEN
      RAISE EXCEPTION 'You are not in this group' USING ERRCODE = '42501';
    END IF;
    PERFORM private.chat_event(p_chat_id, 'left');
  ELSE
    PERFORM private.chat_group_change(p_chat_id);
    IF NOT EXISTS (SELECT 1 FROM public.chat_people c WHERE c.chat_id = p_chat_id AND c.user_id = p_user_id) THEN
      RETURN;
    END IF;
    -- A link the removed person still has must not bring them back.
    UPDATE public.chats c SET invite = NULL WHERE c.id = p_chat_id;
    PERFORM private.chat_event(p_chat_id, 'removed ' || private.chat_names(ARRAY[p_user_id]));
  END IF;
  DELETE FROM public.chat_people c WHERE c.chat_id = p_chat_id AND c.user_id = p_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rename_chat_group(p_chat_id UUID, p_name TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_name TEXT := private.clean_group_name(p_name);
BEGIN
  PERFORM private.chat_group_may(p_chat_id, 'edit');
  UPDATE public.chats c SET name = v_name WHERE c.id = p_chat_id AND c.name <> v_name;
  IF FOUND THEN
    PERFORM private.chat_event(p_chat_id, 'named the group "' || v_name || '"');
  END IF;
END;
$$;

-- The locked picture or description; without a body it is taken away.
CREATE OR REPLACE FUNCTION public.set_chat_about(p_chat_id UUID, p_kind TEXT, p_note UUID, p_body TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_what TEXT := CASE p_kind WHEN 'photo' THEN 'picture' ELSE 'description' END;
BEGIN
  PERFORM private.chat_group_may(p_chat_id, 'edit');
  IF p_body IS NULL THEN
    DELETE FROM public.chat_about a WHERE a.chat_id = p_chat_id AND a.kind = p_kind;
    IF FOUND THEN
      PERFORM private.chat_event(p_chat_id, 'removed the group ' || v_what);
    END IF;
    RETURN;
  END IF;
  PERFORM private.check_chat_lock('chat:' || p_chat_id, p_body);
  INSERT INTO public.chat_about (chat_id, kind, note_id, user_id, body) VALUES (p_chat_id, p_kind, p_note, auth.uid(), p_body)
  ON CONFLICT (chat_id, kind) DO UPDATE SET note_id = EXCLUDED.note_id, user_id = EXCLUDED.user_id, body = EXCLUDED.body;
  PERFORM private.chat_event(p_chat_id, 'changed the group ' || v_what);
END;
$$;
REVOKE ALL ON FUNCTION public.set_chat_about(UUID, TEXT, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_chat_about(UUID, TEXT, UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.chat_about(p_chat_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_object_agg(a.kind, jsonb_build_object('note', a.note_id, 'by', a.user_id, 'body', a.body)), '{}'::JSONB)
  FROM public.chat_about a WHERE a.chat_id = p_chat_id AND private.can_use_chat_unit('chat:' || p_chat_id);
$$;
REVOKE ALL ON FUNCTION public.chat_about(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_about(UUID) TO authenticated;

-- One setting at a time. Both people of a private chat may let its messages vanish; the rest is for a group's admins.
CREATE OR REPLACE FUNCTION public.set_chat_option(p_chat_id UUID, p_option TEXT, p_value INTEGER)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_on BOOLEAN := COALESCE(p_value, 0) > 0;
BEGIN
  IF p_option = 'vanish_days' AND EXISTS (SELECT 1 FROM public.chats c WHERE c.id = p_chat_id AND c.kind = 'direct') THEN
    IF NOT private.can_use_chat_unit('chat:' || p_chat_id) THEN
      RAISE EXCEPTION 'You are not in this chat' USING ERRCODE = '42501';
    END IF;
  ELSE
    PERFORM private.chat_group_change(p_chat_id);
  END IF;
  CASE p_option
    WHEN 'admins_send' THEN
      UPDATE public.chats c SET admins_send = v_on WHERE c.id = p_chat_id AND c.admins_send <> v_on;
      IF FOUND THEN PERFORM private.chat_event(p_chat_id, CASE WHEN v_on THEN 'let only admins write' ELSE 'let everyone write' END); END IF;
    WHEN 'members_edit' THEN
      UPDATE public.chats c SET members_edit = v_on WHERE c.id = p_chat_id AND c.members_edit <> v_on;
      IF FOUND THEN PERFORM private.chat_event(p_chat_id, CASE WHEN v_on THEN 'let everyone change the group info' ELSE 'let only admins change the group info' END); END IF;
    WHEN 'members_add' THEN
      UPDATE public.chats c SET members_add = v_on WHERE c.id = p_chat_id AND c.members_add <> v_on;
      IF FOUND THEN PERFORM private.chat_event(p_chat_id, CASE WHEN v_on THEN 'let everyone add people' ELSE 'let only admins add people' END); END IF;
    WHEN 'vanish_days' THEN
      UPDATE public.chats c SET vanish_days = NULLIF(p_value, 0) WHERE c.id = p_chat_id AND c.vanish_days IS DISTINCT FROM NULLIF(p_value, 0);
      IF FOUND THEN PERFORM private.chat_event(p_chat_id, CASE WHEN v_on THEN 'let new messages disappear after ' || p_value || CASE WHEN p_value = 1 THEN ' day' ELSE ' days' END ELSE 'turned disappearing messages off' END); END IF;
    ELSE
      RAISE EXCEPTION 'Unknown setting' USING ERRCODE = '22023';
  END CASE;
END;
$$;
REVOKE ALL ON FUNCTION public.set_chat_option(UUID, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_chat_option(UUID, TEXT, INTEGER) TO authenticated;

-- A link with which a colleague joins by themselves. 'get' makes one when there is none.
CREATE OR REPLACE FUNCTION public.chat_invite(p_chat_id UUID, p_do TEXT DEFAULT 'get')
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_invite UUID;
BEGIN
  PERFORM private.chat_group_change(p_chat_id);
  UPDATE public.chats c SET invite = CASE p_do WHEN 'off' THEN NULL WHEN 'new' THEN gen_random_uuid() ELSE COALESCE(c.invite, gen_random_uuid()) END
  WHERE c.id = p_chat_id RETURNING c.invite INTO v_invite;
  RETURN v_invite;
END;
$$;
REVOKE ALL ON FUNCTION public.chat_invite(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_invite(UUID, TEXT) TO authenticated;

-- What a link leads to; with p_join the caller goes in.
CREATE OR REPLACE FUNCTION public.open_chat_invite(p_invite UUID, p_join BOOLEAN DEFAULT false)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_chat public.chats;
  v_in BOOLEAN;
  v_count INTEGER;
BEGIN
  IF NOT private.conduct_signed(auth.uid()) OR NOT EXISTS (SELECT 1 FROM private.reachable_people(ARRAY[auth.uid()])) THEN
    RAISE EXCEPTION 'Members only' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_chat FROM public.chats c WHERE c.invite = p_invite AND c.kind = 'group' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This link no longer works. Ask an admin of the group for a new one' USING ERRCODE = '22023';
  END IF;
  v_in := EXISTS (SELECT 1 FROM public.chat_people p WHERE p.chat_id = v_chat.id AND p.user_id = auth.uid());
  SELECT count(*) INTO v_count FROM public.chat_people p WHERE p.chat_id = v_chat.id;
  IF p_join AND NOT v_in THEN
    IF v_count >= 256 THEN
      RAISE EXCEPTION 'A group has at most 256 people' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.chat_people (chat_id, user_id) VALUES (v_chat.id, auth.uid());
    PERFORM private.chat_event(v_chat.id, 'joined with the link');
    v_in := true;
  END IF;
  RETURN jsonb_build_object('name', v_chat.name, 'people', v_count, 'key', CASE WHEN v_in THEN 'chat:' || v_chat.id END);
END;
$$;
REVOKE ALL ON FUNCTION public.open_chat_invite(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.open_chat_invite(UUID, BOOLEAN) TO authenticated;

-- Messages ----------------------------------------------------------------------------------------

-- Runs after the check of the lock (by name).
CREATE OR REPLACE FUNCTION private.apply_group_rules()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_chat public.chats;
BEGIN
  SELECT * INTO v_chat FROM public.chats c WHERE c.id = substr(NEW.unit_key, 6)::UUID;
  IF NOT NEW.is_event AND v_chat.admins_send
     AND NOT EXISTS (SELECT 1 FROM public.chat_people p WHERE p.chat_id = v_chat.id AND p.user_id = NEW.sender_id AND p.is_admin) THEN
    RAISE EXCEPTION 'Only admins write in this group' USING ERRCODE = '42501';
  END IF;
  NEW.expires_at := CASE WHEN NOT NEW.is_event THEN now() + make_interval(days => v_chat.vanish_days) END;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.apply_group_rules() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER trg_unit_chat_messages_zy_rules
  BEFORE INSERT ON public.unit_chat_messages FOR EACH ROW
  WHEN (NEW.unit_key LIKE 'chat:%') EXECUTE FUNCTION private.apply_group_rules();

SELECT cron.unschedule('chat-vanish') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'chat-vanish');
SELECT cron.schedule('chat-vanish', '*/10 * * * *',
  $job$DELETE FROM public.unit_chat_messages m WHERE m.id IN (SELECT x.id FROM public.unit_chat_messages x WHERE x.expires_at < now() ORDER BY x.expires_at LIMIT 1000);$job$);

-- A reaction, a changed text or a vote. Whoever changes a text has fifteen minutes.
CREATE OR REPLACE FUNCTION public.set_chat_mark(p_message UUID, p_kind TEXT, p_note UUID, p_body TEXT)
RETURNS public.chat_marks
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_message public.unit_chat_messages := private.my_chat_message(p_message);
  v_mark public.chat_marks;
BEGIN
  IF p_kind = 'edit' AND (v_message.sender_id <> auth.uid() OR p_body IS NULL) THEN
    RAISE EXCEPTION 'Only your own message can be changed' USING ERRCODE = '42501';
  END IF;
  IF p_kind = 'edit' AND v_message.created_at < now() - interval '15 minutes' THEN
    RAISE EXCEPTION 'A message can be changed for 15 minutes' USING ERRCODE = '22023';
  END IF;
  IF p_body IS NOT NULL THEN
    PERFORM private.check_chat_lock(v_message.unit_key, p_body);
  END IF;
  INSERT INTO public.chat_marks (message_id, user_id, kind, unit_key, message_at, note_id, body)
  VALUES (p_message, auth.uid(), p_kind, v_message.unit_key, v_message.created_at, p_note, p_body)
  ON CONFLICT (message_id, user_id, kind) DO UPDATE SET note_id = EXCLUDED.note_id, body = EXCLUDED.body, updated_at = now()
  RETURNING * INTO v_mark;
  RETURN v_mark;
END;
$$;
REVOKE ALL ON FUNCTION public.set_chat_mark(UUID, TEXT, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_chat_mark(UUID, TEXT, UUID, TEXT) TO authenticated;

-- The marks of the messages from a time on.
CREATE OR REPLACE FUNCTION public.chat_marks_since(p_unit_key TEXT, p_from TIMESTAMPTZ)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_agg(to_jsonb(m)), '[]'::JSONB) FROM public.chat_marks m
  WHERE m.unit_key = p_unit_key AND m.message_at >= p_from AND m.body IS NOT NULL AND private.can_use_chat_unit(p_unit_key);
$$;
REVOKE ALL ON FUNCTION public.chat_marks_since(TEXT, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_marks_since(TEXT, TIMESTAMPTZ) TO authenticated;

-- Pinned for some days; zero takes the pin away. A chat has three pins, a fourth replaces the oldest.
CREATE OR REPLACE FUNCTION public.pin_chat_message(p_message UUID, p_days INTEGER)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_message public.unit_chat_messages := private.my_chat_message(p_message);
  v_group UUID := CASE WHEN v_message.unit_key LIKE 'chat:%' THEN substr(v_message.unit_key, 6)::UUID END;
BEGIN
  IF EXISTS (SELECT 1 FROM public.chats c WHERE c.id = v_group AND c.kind = 'group') THEN
    PERFORM private.chat_group_may(v_group, 'edit');
  END IF;
  IF COALESCE(p_days, 0) <= 0 THEN
    DELETE FROM public.chat_pins p WHERE p.message_id = p_message;
    RETURN;
  END IF;
  INSERT INTO public.chat_pins (message_id, unit_key, pinned_by, until) VALUES (p_message, v_message.unit_key, auth.uid(), now() + make_interval(days => LEAST(p_days, 30)))
  ON CONFLICT (message_id) DO UPDATE SET pinned_by = EXCLUDED.pinned_by, pinned_at = now(), until = EXCLUDED.until;
  DELETE FROM public.chat_pins p WHERE p.unit_key = v_message.unit_key AND (p.until < now() OR p.message_id NOT IN (
    SELECT x.message_id FROM public.chat_pins x WHERE x.unit_key = v_message.unit_key AND x.until >= now() ORDER BY x.pinned_at DESC LIMIT 3));
  INSERT INTO public.unit_chat_messages (unit_key, sender_id, body, is_event) VALUES (v_message.unit_key, auth.uid(), 'pinned a message', true);
END;
$$;
REVOKE ALL ON FUNCTION public.pin_chat_message(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pin_chat_message(UUID, INTEGER) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_chat_own(p_message UUID, p_starred BOOLEAN DEFAULT NULL, p_hidden BOOLEAN DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_unit TEXT;
BEGIN
  SELECT m.unit_key INTO v_unit FROM public.unit_chat_messages m WHERE m.id = p_message;
  IF v_unit IS NULL OR NOT private.can_use_chat_unit(v_unit) THEN
    RAISE EXCEPTION 'This message is no longer here' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.chat_own AS o (user_id, message_id, unit_key, starred_at, hidden)
  VALUES (auth.uid(), p_message, v_unit, CASE WHEN p_starred THEN now() END, COALESCE(p_hidden, false))
  ON CONFLICT (user_id, message_id) DO UPDATE SET
    starred_at = CASE WHEN p_hidden OR p_starred = false THEN NULL WHEN p_starred THEN now() ELSE o.starred_at END,
    hidden = COALESCE(p_hidden, o.hidden);
END;
$$;
REVOKE ALL ON FUNCTION public.set_chat_own(UUID, BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_chat_own(UUID, BOOLEAN, BOOLEAN) TO authenticated;

-- The caller's starred messages, of one chat or of all, with the last change of their text.
CREATE OR REPLACE FUNCTION public.my_starred_messages(p_unit_key TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_agg(s.row ORDER BY s.starred_at DESC), '[]'::JSONB) FROM (
    SELECT o.starred_at, to_jsonb(m) - 'seen_by' - 'bumped_by' || jsonb_build_object('edit', to_jsonb(e)) AS row
    FROM public.chat_own o JOIN public.unit_chat_messages m ON m.id = o.message_id
    LEFT JOIN public.chat_marks e ON e.message_id = m.id AND e.kind = 'edit' AND e.user_id = m.sender_id
    WHERE o.user_id = (SELECT auth.uid()) AND o.starred_at IS NOT NULL AND NOT o.hidden AND m.deleted_at IS NULL
      AND (p_unit_key IS NULL OR o.unit_key = p_unit_key) AND o.unit_key = ANY ((SELECT private.my_chat_unit_keys())::TEXT[])
    ORDER BY o.starred_at DESC LIMIT 100
  ) s;
$$;
REVOKE ALL ON FUNCTION public.my_starred_messages(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_starred_messages(TEXT) TO authenticated;

-- Who has opened the chat since the caller's message was sent, and who has not.
CREATE OR REPLACE FUNCTION public.chat_message_info(p_message UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_message public.unit_chat_messages := private.my_chat_message(p_message);
BEGIN
  IF v_message.sender_id <> auth.uid() THEN
    RAISE EXCEPTION 'Only the sender sees this' USING ERRCODE = '42501';
  END IF;
  RETURN (
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'name', COALESCE(NULLIF(trim(p.full_name), ''), 'Member'), 'title', COALESCE(NULLIF(trim(p.position_title), ''), 'Member'),
      'avatar_url', p.avatar_url, 'seen', COALESCE(r.seen_at >= v_message.created_at, false)) ORDER BY lower(p.full_name), p.id), '[]'::JSONB)
    FROM private.chat_unit_people(v_message.unit_key) u JOIN public.profiles p ON p.id = u
    LEFT JOIN public.unit_chat_reads r ON r.unit_key = v_message.unit_key AND r.user_id = u
    WHERE u <> auth.uid());
END;
$$;
REVOKE ALL ON FUNCTION public.chat_message_info(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_message_info(UUID) TO authenticated;

-- "Delete for everyone": the writer, and in a group also an admin. Marks, pins and stars go with the text.
CREATE OR REPLACE FUNCTION public.delete_chat_message(p_message_id UUID)
RETURNS public.unit_chat_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.unit_chat_messages;
BEGIN
  SELECT * INTO v_row FROM public.unit_chat_messages m WHERE m.id = p_message_id AND NOT m.is_event;
  IF NOT FOUND OR NOT private.can_use_chat_unit(v_row.unit_key) OR NOT (v_row.sender_id = auth.uid() OR EXISTS (
       SELECT 1 FROM public.chat_people p JOIN public.chats c ON c.id = p.chat_id
       WHERE c.kind = 'group' AND 'chat:' || c.id = v_row.unit_key AND p.user_id = auth.uid() AND p.is_admin)) THEN
    RAISE EXCEPTION 'Only your own message can be deleted' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.chat_marks k WHERE k.message_id = p_message_id;
  DELETE FROM public.chat_pins k WHERE k.message_id = p_message_id;
  UPDATE public.unit_chat_messages m SET reply_preview = 'Deleted message' WHERE m.reply_to_id = p_message_id;
  UPDATE public.unit_chat_messages m SET body = 'Deleted message', reply_to_id = NULL, reply_preview = NULL, bump_count = 0, bumped_by = '{}', files = '{}', mentions = '{}',
    deleted_at = now(), deleted_by = auth.uid()
  WHERE m.id = p_message_id RETURNING * INTO v_row;
  RETURN v_row;
END;
$$;

-- "Somebody is writing", to the pages of the others; nothing is kept.
CREATE OR REPLACE FUNCTION public.chat_typing(p_unit_key TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_people UUID[];
BEGIN
  IF NOT private.can_use_chat_unit(p_unit_key) THEN
    RETURN;
  END IF;
  v_people := ARRAY(SELECT private.chat_unit_people(p_unit_key));
  IF cardinality(v_people) > 32 THEN
    RETURN;
  END IF;
  PERFORM realtime.send(jsonb_build_object('key', p_unit_key, 'by', auth.uid()), 'typing', 'calls:' || u, true) FROM unnest(v_people) u WHERE u <> auth.uid();
EXCEPTION WHEN OTHERS THEN
  NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.chat_typing(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_typing(TEXT) TO authenticated;

-- The list and the state of a chat ----------------------------------------------------------------

-- p_change has any of mute_hours (0 is off, -1 is for good), pinned, archived and unread.
CREATE OR REPLACE FUNCTION public.set_chat_prefs(p_unit_key TEXT, p_change JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_hours INTEGER := (p_change ->> 'mute_hours')::INTEGER;
BEGIN
  IF NOT private.can_use_chat_unit(p_unit_key) THEN
    RAISE EXCEPTION 'You are not in this chat' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.chat_prefs (user_id, unit_key) VALUES (auth.uid(), p_unit_key) ON CONFLICT DO NOTHING;
  UPDATE public.chat_prefs p SET
    muted_until = CASE WHEN v_hours IS NULL THEN p.muted_until WHEN v_hours < 0 THEN 'infinity' WHEN v_hours > 0 THEN now() + make_interval(hours => LEAST(v_hours, 8760)) END,
    pinned_at = CASE WHEN p_change ? 'pinned' THEN CASE WHEN (p_change ->> 'pinned')::BOOLEAN THEN now() END ELSE p.pinned_at END,
    archived = COALESCE((p_change ->> 'archived')::BOOLEAN, p.archived),
    unread = COALESCE((p_change ->> 'unread')::BOOLEAN, p.unread)
  WHERE p.user_id = auth.uid() AND p.unit_key = p_unit_key;
END;
$$;
REVOKE ALL ON FUNCTION public.set_chat_prefs(TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_chat_prefs(TEXT, JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_unit_chat_seen(target_unit_key TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT private.can_use_chat_unit(target_unit_key) THEN
    RETURN 0;
  END IF;
  INSERT INTO public.unit_chat_reads (unit_key, user_id) VALUES (target_unit_key, auth.uid())
  ON CONFLICT (unit_key, user_id) DO UPDATE SET seen_at = now();
  UPDATE public.chat_prefs p SET unread = false WHERE p.user_id = auth.uid() AND p.unit_key = target_unit_key AND p.unread;
  RETURN 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.my_unread_chat_count()
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT count(*)::INTEGER FROM private.my_chat_unread() u
  LEFT JOIN public.chat_prefs p ON p.unit_key = u.unit_key AND p.user_id = (SELECT auth.uid())
  WHERE (u.unread > 0 OR p.unread) AND p.archived IS NOT TRUE;
$$;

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
      'seen', (SELECT COALESCE(jsonb_object_agg(o.id, (SELECT count(*) FROM public.unit_chat_reads r
                 WHERE r.unit_key = p_unit_key AND r.seen_at >= o.created_at AND r.user_id <> auth.uid())), '{}'::JSONB) FROM own o),
      'pins', (SELECT COALESCE(jsonb_agg(x.message_id ORDER BY x.pinned_at DESC), '[]'::JSONB) FROM public.chat_pins x WHERE x.unit_key = p_unit_key AND x.until > now()),
      'starred', (SELECT COALESCE(jsonb_agg(o.message_id), '[]'::JSONB) FROM public.chat_own o WHERE o.user_id = auth.uid() AND o.unit_key = p_unit_key AND o.starred_at IS NOT NULL),
      'hidden', (SELECT COALESCE(jsonb_agg(o.message_id), '[]'::JSONB) FROM public.chat_own o WHERE o.user_id = auth.uid() AND o.unit_key = p_unit_key AND o.hidden))
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.my_chat_list()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH rows AS (
    SELECT u.unit_key AS key, u.unread, g.id AS chat_id, COALESCE(g.kind, 'room') AS kind, g.name AS group_name, g.created_by, g.created_at, g.everyone, g.admins_send, g.members_edit, g.members_add, g.vanish_days,
           me.is_admin, last.id AS message_id, last.body, last.sender_id, last.sender_name, last.at, last.is_event, last.deleted, last.edit, o.id AS other_id, o.name AS other_name,
           o.title AS other_title, o.avatar_url AS other_avatar, o.gone, pr.muted_until, pr.pinned_at, pr.archived, pr.unread AS marked, r.seen_at
    FROM private.my_chat_unread() u
    LEFT JOIN public.chats g ON g.id = CASE WHEN u.unit_key LIKE 'chat:%' THEN substr(u.unit_key, 6)::UUID END
    LEFT JOIN public.chat_people me ON me.chat_id = g.id AND me.user_id = (SELECT auth.uid())
    LEFT JOIN public.chat_prefs pr ON pr.unit_key = u.unit_key AND pr.user_id = (SELECT auth.uid())
    LEFT JOIN public.unit_chat_reads r ON r.unit_key = u.unit_key AND r.user_id = (SELECT auth.uid())
    LEFT JOIN LATERAL (
      SELECT m.id, CASE WHEN m.body NOT LIKE 'e1.%' THEN left(m.body, 160) ELSE m.body END AS body, m.sender_id, m.sender_name, m.created_at AS at, m.is_event, m.deleted_at IS NOT NULL AS deleted,
             (SELECT jsonb_build_object('note', k.note_id, 'body', k.body) FROM public.chat_marks k WHERE k.message_id = m.id AND k.user_id = m.sender_id AND k.kind = 'edit') AS edit
      FROM public.unit_chat_messages m
      WHERE m.unit_key = u.unit_key AND NOT EXISTS (SELECT 1 FROM public.chat_own h WHERE h.user_id = (SELECT auth.uid()) AND h.message_id = m.id AND h.hidden)
      ORDER BY m.created_at DESC LIMIT 1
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
      'photo', (SELECT a.note_id FROM public.chat_about a WHERE a.chat_id = r.chat_id AND a.kind = 'photo'),
      'everyone', COALESCE(r.everyone, false), 'admins_send', COALESCE(r.admins_send, false), 'members_edit', COALESCE(r.members_edit, false),
      'members_add', COALESCE(r.members_add, false), 'vanish_days', r.vanish_days,
      'muted', COALESCE(r.muted_until > now(), false), 'pinned_at', r.pinned_at, 'archived', COALESCE(r.archived, false), 'marked', COALESCE(r.marked, false),
      'mentioned', r.unread > 0 AND EXISTS (SELECT 1 FROM public.unit_chat_messages x WHERE x.unit_key = r.key AND x.created_at > COALESCE(r.seen_at, now() - interval '7 days') AND (SELECT auth.uid()) = ANY (x.mentions)),
      'last', CASE WHEN r.at IS NOT NULL THEN jsonb_build_object('id', r.message_id, 'body', r.body, 'sender_id', r.sender_id, 'sender_name', r.sender_name, 'event', r.is_event, 'deleted', r.deleted, 'edit', r.edit) END)
      ORDER BY r.pinned_at DESC NULLS LAST, COALESCE(r.at, r.created_at) DESC NULLS LAST, r.key)
    FROM rows r
    -- As on any phone: an opened chat without a message does not reach the other person.
    WHERE r.kind <> 'direct' OR r.at IS NOT NULL OR r.created_by = (SELECT auth.uid())
  ), '[]'::JSONB));
$$;

-- Who muted a chat gets no push from it, except when somebody calls them by name.
CREATE OR REPLACE FUNCTION public.claim_chat_notices()
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH taken AS (
    DELETE FROM private.chat_notices n WHERE n.message_id IN (
      SELECT w.message_id FROM private.chat_notices w ORDER BY w.created_at LIMIT 200 FOR UPDATE SKIP LOCKED)
    RETURNING n.message_id
  ), latest AS (
    -- Several messages in a row of one person are one notice.
    SELECT m.unit_key, m.sender_id, max(m.sender_name) AS sender_name, max(m.created_at) AS created_at,
           ARRAY(SELECT DISTINCT x FROM public.unit_chat_messages y JOIN taken z ON z.message_id = y.id, unnest(y.mentions) x WHERE y.unit_key = m.unit_key AND y.sender_id = m.sender_id) AS mentions
    FROM public.unit_chat_messages m JOIN taken t ON t.message_id = m.id
    WHERE m.deleted_at IS NULL AND m.created_at > now() - interval '1 hour'
    GROUP BY m.unit_key, m.sender_id
  )
  SELECT COALESCE(jsonb_agg(x.notice), '[]'::JSONB) FROM (
    SELECT jsonb_build_object('key', l.unit_key,
             'title', CASE WHEN g.kind = 'group' THEN l.sender_name || ' in ' || g.name ELSE l.sender_name END,
             'body', CASE WHEN p.user_id = ANY (l.mentions) THEN 'Mentioned you' ELSE 'New message' END, 'user_ids', jsonb_agg(p.user_id)) AS notice
    FROM latest l
    JOIN public.chats g ON 'chat:' || g.id::TEXT = l.unit_key
    JOIN public.chat_people p ON p.chat_id = g.id AND p.user_id <> l.sender_id
    WHERE NOT EXISTS (SELECT 1 FROM public.unit_chat_reads r WHERE r.unit_key = l.unit_key AND r.user_id = p.user_id AND r.seen_at >= l.created_at)
      AND NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = p.user_id AND m.dismissed_at IS NOT NULL)
      AND (p.user_id = ANY (l.mentions) OR NOT EXISTS (SELECT 1 FROM public.chat_prefs f WHERE f.user_id = p.user_id AND f.unit_key = l.unit_key AND f.muted_until > now()))
    GROUP BY l.unit_key, l.sender_id, l.sender_name, g.kind, g.name, p.user_id = ANY (l.mentions)
  ) x;
$$;
