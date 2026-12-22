-- Private chats and groups (docs/decisions/0035). They use the messages, "seen" rows and live
-- updates of the rooms; the key of such a conversation is 'chat:<id>'. Only the people in
-- chat_people read it: no admin or CEO right opens it. Safe to run twice.
SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.chats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('direct', 'group')),
  name TEXT CHECK (name IS NULL OR char_length(name) BETWEEN 1 AND 60),
  -- The two people of a private chat, the smaller id first: one chat for each pair.
  pair TEXT UNIQUE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((kind = 'direct') = (pair IS NOT NULL) AND (kind = 'group') = (name IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_chats_created_by ON public.chats (created_by);

CREATE TABLE IF NOT EXISTS public.chat_people (
  chat_id UUID NOT NULL REFERENCES public.chats(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  is_admin BOOLEAN NOT NULL DEFAULT false,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (chat_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_chat_people_user ON public.chat_people (user_id);

-- Messages whose push is still to be sent. The text stays in unit_chat_messages.
CREATE TABLE IF NOT EXISTS private.chat_notices (
  message_id UUID PRIMARY KEY REFERENCES public.unit_chat_messages(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_people ENABLE ROW LEVEL SECURITY;
-- Read and written only through the functions below.
REVOKE ALL ON public.chats, public.chat_people FROM PUBLIC, anon, authenticated;
REVOKE ALL ON private.chat_notices FROM PUBLIC, anon, authenticated;

ALTER TABLE public.unit_chat_messages ADD COLUMN IF NOT EXISTS is_event BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.unit_chat_messages ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
-- A browser writes a message, never a line such as "added Rafi" or a deletion mark.
REVOKE INSERT, UPDATE ON public.unit_chat_messages FROM authenticated;
GRANT INSERT (id, unit_key, unit_title, sender_id, sender_name, sender_avatar_url, sender_role_title, body, reply_to_id, reply_preview)
  ON public.unit_chat_messages TO authenticated;

-- Who is in it -----------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.can_use_chat_unit(p_unit_key TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE WHEN p_unit_key LIKE 'chat:%' THEN
      EXISTS (SELECT 1 FROM public.chat_people c WHERE c.user_id = (SELECT auth.uid()) AND 'chat:' || c.chat_id::TEXT = p_unit_key)
      AND NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = (SELECT auth.uid()) AND m.dismissed_at IS NOT NULL)
    ELSE p_unit_key IN (SELECT private.org_unit_keys((SELECT auth.uid()))) END
    AND private.conduct_signed((SELECT auth.uid()));
$$;

CREATE OR REPLACE FUNCTION private.my_chat_unit_keys()
RETURNS TEXT[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(array_agg(k), '{}') FROM (
    SELECT private.org_unit_keys((SELECT auth.uid())) AS k
    UNION ALL
    SELECT 'chat:' || c.chat_id::TEXT FROM public.chat_people c
    WHERE c.user_id = (SELECT auth.uid())
      AND NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = c.user_id AND m.dismissed_at IS NOT NULL)
  ) mine
  WHERE (SELECT private.conduct_signed((SELECT auth.uid())));
$$;

-- A CEO still cleans up a room; in a private chat or a group each person deletes only their own.
DROP POLICY IF EXISTS "Senders or CEO delete unit chat messages" ON public.unit_chat_messages;
CREATE POLICY "Senders or CEO delete unit chat messages"
  ON public.unit_chat_messages FOR DELETE TO authenticated
  USING (
    (SELECT auth.uid()) = sender_id
    OR (unit_key NOT LIKE 'chat:%' AND (SELECT private.is_current_user_ceo()))
  );

-- Who may write first: the board, the CEOs, the chiefs and the heads of a department, with the
-- second sign-in step. The other person can always answer.
CREATE OR REPLACE FUNCTION private.can_start_chat()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((SELECT auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    AND private.conduct_signed((SELECT auth.uid()))
    AND EXISTS (
      SELECT 1 FROM private.org_seats s
      WHERE s.user_id = (SELECT auth.uid()) AND NOT s.side
        AND s.level IN ('chairman', 'vice_chairman', 'director', 'ceo', 'chief', 'head')
    );
$$;
REVOKE ALL ON FUNCTION private.can_start_chat() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.can_start_chat()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$ SELECT private.can_start_chat(); $$;
REVOKE ALL ON FUNCTION public.can_start_chat() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_start_chat() TO authenticated;

-- Everyone who can sign in: not removed, and not a sign-up still waiting or refused (those are held in auth.users).
CREATE OR REPLACE FUNCTION private.reachable_people(p_ids UUID[])
RETURNS SETOF UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.id FROM public.profiles p
  WHERE p.id = ANY (p_ids)
    AND NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = p.id AND m.dismissed_at IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p.id AND u.banned_until > now());
$$;
REVOKE ALL ON FUNCTION private.reachable_people(UUID[]) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.chat_find_people(p_search TEXT DEFAULT '')
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_like TEXT := '%' || replace(replace(replace(left(trim(COALESCE(p_search, '')), 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
BEGIN
  IF NOT private.can_start_chat()
     AND NOT EXISTS (SELECT 1 FROM public.chat_people c WHERE c.user_id = auth.uid() AND c.is_admin AND private.conduct_signed(auth.uid())) THEN
    RAISE EXCEPTION 'Only heads, chiefs, CEOs and the board can start a chat for now' USING ERRCODE = '42501';
  END IF;
  RETURN (
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'title', f.title, 'avatar_url', f.avatar_url) ORDER BY lower(f.name), f.id), '[]'::JSONB)
    FROM (
      SELECT p.id, COALESCE(NULLIF(trim(p.full_name), ''), 'Member') AS name, COALESCE(NULLIF(trim(p.position_title), ''), 'Member') AS title, p.avatar_url
      FROM public.profiles p
      WHERE p.id <> auth.uid() AND (p.full_name ILIKE v_like OR p.position_title ILIKE v_like)
        AND NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = p.id AND m.dismissed_at IS NOT NULL)
        AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p.id AND u.banned_until > now())
      ORDER BY lower(p.full_name), p.id LIMIT 100
    ) f
  );
END;
$$;
REVOKE ALL ON FUNCTION public.chat_find_people(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_find_people(TEXT) TO authenticated;

-- Private chat ------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.start_direct_chat(p_user_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_pair TEXT := LEAST(v_uid::TEXT, p_user_id::TEXT) || ':' || GREATEST(v_uid::TEXT, p_user_id::TEXT);
  v_id UUID;
BEGIN
  SELECT c.id INTO v_id FROM public.chats c WHERE c.pair = v_pair;
  IF v_id IS NOT NULL AND private.can_use_chat_unit('chat:' || v_id) THEN
    RETURN 'chat:' || v_id;
  END IF;
  IF NOT private.can_start_chat() THEN
    RAISE EXCEPTION 'Only heads, chiefs, CEOs and the board can start a chat for now' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR p_user_id = v_uid OR NOT EXISTS (SELECT 1 FROM private.reachable_people(ARRAY[p_user_id])) THEN
    RAISE EXCEPTION 'This person cannot get messages' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.chats (kind, pair, created_by) VALUES ('direct', v_pair, v_uid)
  ON CONFLICT (pair) DO UPDATE SET pair = EXCLUDED.pair RETURNING id INTO v_id;
  INSERT INTO public.chat_people (chat_id, user_id) VALUES (v_id, v_uid), (v_id, p_user_id) ON CONFLICT DO NOTHING;
  RETURN 'chat:' || v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.start_direct_chat(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_direct_chat(UUID) TO authenticated;

-- Groups ------------------------------------------------------------------------------------------

-- "Rafi added Nadia": a line in the group, written by the database.
CREATE OR REPLACE FUNCTION private.chat_event(p_chat UUID, p_body TEXT)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO public.unit_chat_messages (unit_key, sender_id, body, is_event) VALUES ('chat:' || p_chat, auth.uid(), left(p_body, 1000), true);
$$;
REVOKE ALL ON FUNCTION private.chat_event(UUID, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.chat_names(p_ids UUID[])
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT string_agg(n.name, ', ' ORDER BY n.place) FILTER (WHERE n.place <= 5)
         || CASE WHEN count(*) > 5 THEN ' and ' || (count(*) - 5) || ' more' ELSE '' END
  FROM (SELECT COALESCE(NULLIF(trim(p.full_name), ''), 'Member') AS name, row_number() OVER (ORDER BY lower(p.full_name), p.id) AS place
        FROM public.profiles p
        WHERE p.id = ANY (p_ids)) n;
$$;
REVOKE ALL ON FUNCTION private.chat_names(UUID[]) FROM PUBLIC, anon, authenticated;

-- Locks the group, so two admins changing it at once do not leave it without one.
CREATE OR REPLACE FUNCTION private.chat_group_change(p_chat UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM 1 FROM public.chats c WHERE c.id = p_chat AND c.kind = 'group' FOR UPDATE;
  IF NOT private.can_use_chat_unit('chat:' || p_chat)
     OR NOT EXISTS (SELECT 1 FROM public.chats c JOIN public.chat_people p ON p.chat_id = c.id
                    WHERE c.id = p_chat AND c.kind = 'group' AND p.user_id = auth.uid() AND p.is_admin) THEN
    RAISE EXCEPTION 'Only an admin of the group can change it' USING ERRCODE = '42501';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION private.chat_group_change(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.clean_group_name(p_name TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_name TEXT := trim(regexp_replace(COALESCE(p_name, ''), '\s+', ' ', 'g'));
BEGIN
  IF char_length(v_name) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'Give the group a name of up to 60 letters' USING ERRCODE = '22023';
  END IF;
  RETURN v_name;
END;
$$;
REVOKE ALL ON FUNCTION private.clean_group_name(TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_chat_group(p_name TEXT, p_user_ids UUID[])
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_name TEXT := private.clean_group_name(p_name);
  v_ids UUID[];
  v_id UUID;
BEGIN
  IF NOT private.can_start_chat() THEN
    RAISE EXCEPTION 'Only heads, chiefs, CEOs and the board can make a group for now' USING ERRCODE = '42501';
  END IF;
  SELECT array_agg(DISTINCT r) INTO v_ids FROM private.reachable_people(p_user_ids) r WHERE r <> v_uid;
  IF COALESCE(cardinality(v_ids), 0) NOT BETWEEN 1 AND 255 THEN
    RAISE EXCEPTION 'A group has 2 to 256 people' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.chats (kind, name, created_by) VALUES ('group', v_name, v_uid) RETURNING id INTO v_id;
  INSERT INTO public.chat_people (chat_id, user_id, is_admin) SELECT v_id, x, x = v_uid FROM unnest(v_ids || v_uid) x;
  PERFORM private.chat_event(v_id, 'created the group "' || v_name || '"');
  INSERT INTO public.unit_chat_reads (unit_key, user_id) VALUES ('chat:' || v_id, v_uid) ON CONFLICT DO NOTHING;
  RETURN 'chat:' || v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.create_chat_group(TEXT, UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_chat_group(TEXT, UUID[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.add_chat_people(p_chat_id UUID, p_user_ids UUID[])
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_added UUID[];
BEGIN
  PERFORM private.chat_group_change(p_chat_id);
  WITH added AS (
    INSERT INTO public.chat_people (chat_id, user_id) SELECT p_chat_id, r FROM private.reachable_people(p_user_ids) r
    ON CONFLICT DO NOTHING RETURNING user_id
  ) SELECT array_agg(user_id) INTO v_added FROM added;
  IF (SELECT count(*) FROM public.chat_people c WHERE c.chat_id = p_chat_id) > 256 THEN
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
REVOKE ALL ON FUNCTION public.add_chat_people(UUID, UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_chat_people(UUID, UUID[]) TO authenticated;

-- An admin takes somebody out; anybody leaves. The last admin's place goes to who has been there longest.
CREATE OR REPLACE FUNCTION public.remove_chat_person(p_chat_id UUID, p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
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
    PERFORM private.chat_event(p_chat_id, 'removed ' || private.chat_names(ARRAY[p_user_id]));
  END IF;
  DELETE FROM public.chat_people c WHERE c.chat_id = p_chat_id AND c.user_id = p_user_id;
END;
$$;
REVOKE ALL ON FUNCTION public.remove_chat_person(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_chat_person(UUID, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION private.keep_group_admin()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.chat_people p SET is_admin = true
  FROM (SELECT c.user_id FROM public.chat_people c WHERE c.chat_id = OLD.chat_id ORDER BY c.joined_at, c.user_id LIMIT 1) next_one
  WHERE p.chat_id = OLD.chat_id AND p.user_id = next_one.user_id
    AND EXISTS (SELECT 1 FROM public.chats c WHERE c.id = OLD.chat_id AND c.kind = 'group')
    AND NOT EXISTS (SELECT 1 FROM public.chat_people a WHERE a.chat_id = OLD.chat_id AND a.is_admin);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.keep_group_admin() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER trg_chat_people_keep_admin
  AFTER DELETE ON public.chat_people FOR EACH ROW WHEN (OLD.is_admin) EXECUTE FUNCTION private.keep_group_admin();

CREATE OR REPLACE FUNCTION public.set_chat_admin(p_chat_id UUID, p_user_id UUID, p_admin BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.chat_group_change(p_chat_id);
  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'Another admin changes this for you' USING ERRCODE = '22023';
  END IF;
  UPDATE public.chat_people c SET is_admin = COALESCE(p_admin, false) WHERE c.chat_id = p_chat_id AND c.user_id = p_user_id;
END;
$$;
REVOKE ALL ON FUNCTION public.set_chat_admin(UUID, UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_chat_admin(UUID, UUID, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.rename_chat_group(p_chat_id UUID, p_name TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_name TEXT := private.clean_group_name(p_name);
BEGIN
  PERFORM private.chat_group_change(p_chat_id);
  UPDATE public.chats c SET name = v_name WHERE c.id = p_chat_id AND c.name <> v_name;
  IF FOUND THEN
    PERFORM private.chat_event(p_chat_id, 'named the group "' || v_name || '"');
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.rename_chat_group(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rename_chat_group(UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.chat_members(p_chat_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.can_use_chat_unit('chat:' || p_chat_id) THEN
    RAISE EXCEPTION 'You are not in this chat' USING ERRCODE = '42501';
  END IF;
  RETURN (
    SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', COALESCE(NULLIF(trim(p.full_name), ''), 'Member'),
             'title', COALESCE(NULLIF(trim(p.position_title), ''), 'Member'), 'avatar_url', p.avatar_url, 'admin', c.is_admin)
           ORDER BY p.id <> auth.uid(), NOT c.is_admin, lower(p.full_name), p.id)
    FROM public.chat_people c JOIN public.profiles p ON p.id = c.user_id WHERE c.chat_id = p_chat_id
  );
END;
$$;
REVOKE ALL ON FUNCTION public.chat_members(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_members(UUID) TO authenticated;

-- Somebody removed from the company leaves the groups; their private chats stay with the other person.
CREATE OR REPLACE FUNCTION private.leave_groups_on_dismissal()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM public.chat_people c USING public.chats g WHERE g.id = c.chat_id AND g.kind = 'group' AND c.user_id = NEW.user_id;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.leave_groups_on_dismissal() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER trg_org_members_leave_groups
  AFTER UPDATE OF dismissed_at ON public.org_members FOR EACH ROW
  WHEN (NEW.dismissed_at IS NOT NULL AND OLD.dismissed_at IS NULL) EXECUTE FUNCTION private.leave_groups_on_dismissal();

-- The list of chats and the unread counts ---------------------------------------------------------

-- A room never opened counts the last seven days only, a group never opened at least one.
CREATE OR REPLACE FUNCTION private.my_chat_unread()
RETURNS TABLE (unit_key TEXT, unread INTEGER)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT k.key, CASE WHEN g.kind = 'group' AND r.seen_at IS NULL THEN GREATEST(n.unread, 1) ELSE n.unread END
  FROM unnest((SELECT private.my_chat_unit_keys())) AS k(key)
  LEFT JOIN public.unit_chat_reads r ON r.unit_key = k.key AND r.user_id = (SELECT auth.uid())
  LEFT JOIN public.chats g ON k.key LIKE 'chat:%' AND g.id = CASE WHEN k.key LIKE 'chat:%' THEN substr(k.key, 6)::UUID END
  LEFT JOIN public.chat_people me ON me.chat_id = g.id AND me.user_id = (SELECT auth.uid())
  CROSS JOIN LATERAL (
    SELECT count(*)::INTEGER AS unread FROM (
      SELECT 1 FROM public.unit_chat_messages m
      WHERE m.unit_key = k.key AND m.created_at > COALESCE(r.seen_at, me.joined_at - interval '1 second', now() - interval '7 days')
        AND m.sender_id <> (SELECT auth.uid()) AND NOT m.is_event AND m.deleted_at IS NULL
      LIMIT 100
    ) x
  ) n;
$$;
REVOKE ALL ON FUNCTION private.my_chat_unread() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.my_unread_chat_count()
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$ SELECT count(*)::INTEGER FROM private.my_chat_unread() u WHERE u.unread > 0; $$;
REVOKE ALL ON FUNCTION public.my_unread_chat_count() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_unread_chat_count() TO authenticated;

CREATE OR REPLACE FUNCTION public.my_chat_list()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH rows AS (
    SELECT u.unit_key AS key, u.unread, g.id AS chat_id, COALESCE(g.kind, 'room') AS kind, g.name AS group_name, g.created_by, g.created_at,
           me.is_admin, last.body, last.sender_id, last.sender_name, last.at, last.is_event, last.deleted, o.id AS other_id, o.name AS other_name,
           o.title AS other_title, o.avatar_url AS other_avatar, o.gone
    FROM private.my_chat_unread() u
    LEFT JOIN public.chats g ON g.id = CASE WHEN u.unit_key LIKE 'chat:%' THEN substr(u.unit_key, 6)::UUID END
    LEFT JOIN public.chat_people me ON me.chat_id = g.id AND me.user_id = (SELECT auth.uid())
    LEFT JOIN LATERAL (
      SELECT left(m.body, 160) AS body, m.sender_id, m.sender_name, m.created_at AS at, m.is_event, m.deleted_at IS NOT NULL AS deleted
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
      'last', CASE WHEN r.at IS NOT NULL THEN jsonb_build_object('body', r.body, 'sender_id', r.sender_id, 'sender_name', r.sender_name, 'event', r.is_event, 'deleted', r.deleted) END)
      ORDER BY COALESCE(r.at, r.created_at) DESC NULLS LAST, r.key)
    FROM rows r
    -- As on any phone: an opened chat without a message does not reach the other person.
    WHERE r.kind <> 'direct' OR r.at IS NOT NULL OR r.created_by = (SELECT auth.uid())
  ), '[]'::JSONB));
$$;
REVOKE ALL ON FUNCTION public.my_chat_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_chat_list() TO authenticated;

-- "Delete for everyone": the text is gone, also where it was quoted; a mark stays.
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
  UPDATE public.unit_chat_messages m SET body = 'Deleted message', reply_to_id = NULL, reply_preview = NULL, bump_count = 0, bumped_by = '{}', deleted_at = now()
  WHERE m.id = p_message_id RETURNING * INTO v_row;
  RETURN v_row;
END;
$$;
REVOKE ALL ON FUNCTION public.delete_chat_message(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_chat_message(UUID) TO authenticated;

-- Push notifications of private chats and groups --------------------------------------------------

-- prompt-push takes the waiting messages, with the people who have not seen them, once.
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
    SELECT DISTINCT ON (m.unit_key, m.sender_id) m.* FROM public.unit_chat_messages m JOIN taken t ON t.message_id = m.id
    WHERE m.deleted_at IS NULL AND m.created_at > now() - interval '1 hour'
    ORDER BY m.unit_key, m.sender_id, m.created_at DESC
  )
  SELECT COALESCE(jsonb_agg(x.notice), '[]'::JSONB) FROM (
    SELECT jsonb_build_object('key', l.unit_key,
             'title', CASE WHEN g.kind = 'group' THEN l.sender_name || ' in ' || g.name ELSE l.sender_name END,
             'body', left(l.body, 180), 'user_ids', jsonb_agg(p.user_id)) AS notice
    FROM latest l
    JOIN public.chats g ON 'chat:' || g.id::TEXT = l.unit_key
    JOIN public.chat_people p ON p.chat_id = g.id AND p.user_id <> l.sender_id
    WHERE NOT EXISTS (SELECT 1 FROM public.unit_chat_reads r WHERE r.unit_key = l.unit_key AND r.user_id = p.user_id AND r.seen_at >= l.created_at)
      AND NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = p.user_id AND m.dismissed_at IS NOT NULL)
    GROUP BY l.unit_key, l.sender_id, l.sender_name, l.body, g.kind, g.name
  ) x;
$$;
REVOKE ALL ON FUNCTION public.claim_chat_notices() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_chat_notices() TO service_role;

SELECT cron.unschedule('chat-notice') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'chat-notice');
SELECT cron.schedule(
  'chat-notice',
  '* * * * *',
  $job$SELECT net.http_post(
    url := 'https://vtvxsofkpbtreuzprfxg.supabase.co/functions/v1/prompt-push?action=chat_notice',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-dispatch-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'prompt_push_dispatch_secret')
    ),
    body := '{"action":"chat_notice"}'::jsonb,
    timeout_milliseconds := 25000
  ) WHERE EXISTS (SELECT 1 FROM private.chat_notices);$job$
);

-- Each message asks for its push at once, with the job's own command; the job is there for what was missed.
CREATE OR REPLACE FUNCTION private.queue_chat_notice()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_command TEXT;
BEGIN
  BEGIN
    INSERT INTO private.chat_notices (message_id) VALUES (NEW.id);
    SELECT j.command INTO v_command FROM cron.job j WHERE j.jobname = 'chat-notice' AND j.active;
    IF v_command IS NOT NULL THEN
      EXECUTE v_command;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL; -- a push never stops a message
  END;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.queue_chat_notice() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER trg_unit_chat_messages_push
  AFTER INSERT ON public.unit_chat_messages FOR EACH ROW
  WHEN (NEW.unit_key LIKE 'chat:%' AND NOT NEW.is_event) EXECUTE FUNCTION private.queue_chat_notice();
