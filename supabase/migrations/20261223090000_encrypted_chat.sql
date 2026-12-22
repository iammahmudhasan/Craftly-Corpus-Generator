-- End-to-end encrypted chat (docs/decisions/0036). The browsers make the keys and lock the messages;
-- the database keeps public keys, locked keys and locked text, and can open none of it.
-- Safe to run twice.
SET lock_timeout = '3s';

-- The public keys of a person (ML-KEM-768 + X25519, ML-DSA-65, Ed25519). Replaced ones stay: they prove old messages.
CREATE TABLE IF NOT EXISTS public.chat_identities (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  public_keys TEXT NOT NULL CHECK (char_length(public_keys) = 4268),
  replaces UUID REFERENCES public.chat_identities(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  retired_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_identities_active ON public.chat_identities (user_id) WHERE retired_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_chat_identities_user ON public.chat_identities (user_id);
CREATE INDEX IF NOT EXISTS idx_chat_identities_replaces ON public.chat_identities (replaces);

-- The private key of a person, locked with a recovery code that only they have.
CREATE TABLE IF NOT EXISTS public.chat_key_backups (
  identity_id UUID PRIMARY KEY REFERENCES public.chat_identities(id) ON DELETE CASCADE,
  sealed TEXT NOT NULL CHECK (char_length(sealed) BETWEEN 40 AND 400),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One key of a conversation, used until somebody leaves or a week has passed. "proof" and "signature"
-- are from the browser that made it, so nobody can slip in another key.
CREATE TABLE IF NOT EXISTS public.chat_epochs (
  id UUID PRIMARY KEY,
  unit_key TEXT NOT NULL,
  seq INTEGER NOT NULL CHECK (seq > 0),
  made_by UUID NOT NULL REFERENCES public.chat_identities(id) ON DELETE CASCADE,
  proof TEXT NOT NULL CHECK (char_length(proof) = 44),
  signature TEXT NOT NULL CHECK (char_length(signature) = 4500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (unit_key, seq)
);
CREATE INDEX IF NOT EXISTS idx_chat_epochs_made_by ON public.chat_epochs (made_by);

-- That key, locked for each person in the conversation.
CREATE TABLE IF NOT EXISTS public.chat_epoch_keys (
  epoch_id UUID NOT NULL REFERENCES public.chat_epochs(id) ON DELETE CASCADE,
  identity_id UUID NOT NULL REFERENCES public.chat_identities(id) ON DELETE CASCADE,
  sealed TEXT NOT NULL CHECK (char_length(sealed) = 1576),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (epoch_id, identity_id)
);
CREATE INDEX IF NOT EXISTS idx_chat_epoch_keys_identity ON public.chat_epoch_keys (identity_id);

ALTER TABLE public.chat_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_key_backups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_epochs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_epoch_keys ENABLE ROW LEVEL SECURITY;
-- Read and written only through the functions below.
REVOKE ALL ON public.chat_identities, public.chat_key_backups, public.chat_epochs, public.chat_epoch_keys FROM PUBLIC, anon, authenticated;

-- A person's keys ---------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.my_chat_identity_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT i.id FROM public.chat_identities i WHERE i.user_id = (SELECT auth.uid()) AND i.retired_at IS NULL;
$$;
REVOKE ALL ON FUNCTION private.my_chat_identity_id() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.my_chat_identity()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object('id', i.id, 'public_keys', i.public_keys, 'backup', b.sealed)
  FROM public.chat_identities i LEFT JOIN public.chat_key_backups b ON b.identity_id = i.id
  WHERE i.id = private.my_chat_identity_id();
$$;
REVOKE ALL ON FUNCTION public.my_chat_identity() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_chat_identity() TO authenticated;

-- The first keys, or new ones after every device and the recovery code were lost (p_replaces).
CREATE OR REPLACE FUNCTION public.register_chat_identity(p_id UUID, p_public_keys TEXT, p_replaces UUID DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_now UUID;
BEGIN
  IF v_uid IS NULL OR NOT private.conduct_signed(v_uid)
     OR EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = v_uid AND m.dismissed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Members only' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('chat_identity:' || v_uid, 0));
  v_now := private.my_chat_identity_id();
  IF v_now IS DISTINCT FROM p_replaces THEN
    RAISE EXCEPTION 'This account has chat keys on another device' USING ERRCODE = '23505';
  END IF;
  IF v_now IS NOT NULL THEN
    IF COALESCE(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' THEN
      RAISE EXCEPTION 'Confirm the sign-in with your second step first' USING ERRCODE = '42501';
    END IF;
    UPDATE public.chat_identities i SET retired_at = now() WHERE i.id = v_now;
  END IF;
  INSERT INTO public.chat_identities (id, user_id, public_keys, replaces) VALUES (p_id, v_uid, p_public_keys, v_now);
END;
$$;
REVOKE ALL ON FUNCTION public.register_chat_identity(UUID, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_chat_identity(UUID, TEXT, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_chat_backup(p_identity UUID, p_sealed TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_identity IS DISTINCT FROM private.my_chat_identity_id() OR p_identity IS NULL THEN
    RAISE EXCEPTION 'These are not your chat keys' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.chat_key_backups (identity_id, sealed) VALUES (p_identity, p_sealed)
  ON CONFLICT (identity_id) DO UPDATE SET sealed = EXCLUDED.sealed, created_at = now();
END;
$$;
REVOKE ALL ON FUNCTION public.save_chat_backup(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_chat_backup(UUID, TEXT) TO authenticated;

-- Public keys, for locking and for checking who wrote.
CREATE OR REPLACE FUNCTION public.chat_public_keys(p_ids UUID[])
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', i.id, 'user_id', i.user_id, 'public_keys', i.public_keys)), '[]'::JSONB)
  FROM public.chat_identities i
  WHERE i.id = ANY (p_ids[1:200]) AND private.conduct_signed((SELECT auth.uid()));
$$;
REVOKE ALL ON FUNCTION public.chat_public_keys(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_public_keys(UUID[]) TO authenticated;

-- The keys of a conversation ----------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.chat_unit_people(p_unit_key TEXT)
RETURNS SETOF UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_unit_key LIKE 'chat:%' THEN
    RETURN QUERY SELECT c.user_id FROM public.chat_people c
      WHERE c.chat_id = substr(p_unit_key, 6)::UUID
        AND NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = c.user_id AND m.dismissed_at IS NOT NULL);
  ELSE
    RETURN QUERY SELECT DISTINCT v.user_id FROM private.org_unit_members v WHERE v.unit_key = p_unit_key;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION private.chat_unit_people(TEXT) FROM PUBLIC, anon, authenticated;

-- Who is in the conversation with which keys, and the locked keys the caller does not have yet.
CREATE OR REPLACE FUNCTION public.chat_keyring(p_unit_key TEXT, p_have UUID[] DEFAULT '{}')
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := private.my_chat_identity_id();
  v_last public.chat_epochs;
BEGIN
  IF NOT private.can_use_chat_unit(p_unit_key) THEN
    RAISE EXCEPTION 'You are not in this chat' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_last FROM public.chat_epochs e WHERE e.unit_key = p_unit_key ORDER BY e.seq DESC LIMIT 1;
  RETURN jsonb_build_object(
    'me', v_me,
    'last', CASE WHEN v_last.id IS NOT NULL THEN jsonb_build_object('id', v_last.id, 'made_by', v_last.made_by, 'created_at', v_last.created_at) END,
    'people', (SELECT COALESCE(jsonb_agg(jsonb_build_object('user_id', i.user_id, 'identity', i.id)), '[]'::JSONB)
      FROM private.chat_unit_people(p_unit_key) u JOIN public.chat_identities i ON i.user_id = u AND i.retired_at IS NULL),
    'holders', (SELECT COALESCE(jsonb_agg(k.identity_id), '[]'::JSONB) FROM public.chat_epoch_keys k WHERE k.epoch_id = v_last.id),
    'epochs', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', e.id, 'seq', e.seq, 'made_by', e.made_by, 'proof', e.proof,
        'signature', e.signature, 'created_at', e.created_at, 'sealed', k.sealed) ORDER BY e.seq), '[]'::JSONB)
      FROM public.chat_epochs e JOIN public.chat_epoch_keys k ON k.epoch_id = e.id AND k.identity_id = v_me
      WHERE e.unit_key = p_unit_key AND e.id <> ALL (COALESCE(p_have, '{}')))
  );
END;
$$;
REVOKE ALL ON FUNCTION public.chat_keyring(TEXT, UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_keyring(TEXT, UUID[]) TO authenticated;

-- Hands a key on, only from somebody who has it and only to people in the conversation.
CREATE OR REPLACE FUNCTION private.give_chat_keys(p_epoch UUID, p_unit_key TEXT, p_keys JSONB)
RETURNS INTEGER
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH given AS (
    INSERT INTO public.chat_epoch_keys (epoch_id, identity_id, sealed)
    SELECT p_epoch, i.id, x.sealed
    FROM jsonb_to_recordset(p_keys) AS x(identity UUID, sealed TEXT)
    JOIN public.chat_identities i ON i.id = x.identity AND i.retired_at IS NULL
    WHERE i.user_id IN (SELECT private.chat_unit_people(p_unit_key))
    ON CONFLICT DO NOTHING RETURNING 1
  ) SELECT count(*)::INTEGER FROM given;
$$;
REVOKE ALL ON FUNCTION private.give_chat_keys(UUID, TEXT, JSONB) FROM PUBLIC, anon, authenticated;

-- A new key for a conversation. False when somebody else was first: the caller then takes theirs.
CREATE OR REPLACE FUNCTION public.start_chat_epoch(p_unit_key TEXT, p_id UUID, p_after UUID, p_proof TEXT, p_signature TEXT, p_keys JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := private.my_chat_identity_id();
  v_last public.chat_epochs;
BEGIN
  IF v_me IS NULL OR NOT private.can_use_chat_unit(p_unit_key) THEN
    RAISE EXCEPTION 'You are not in this chat' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('chat_epoch:' || p_unit_key, 0));
  SELECT * INTO v_last FROM public.chat_epochs e WHERE e.unit_key = p_unit_key ORDER BY e.seq DESC LIMIT 1;
  IF v_last.id IS DISTINCT FROM p_after THEN
    RETURN false;
  END IF;
  INSERT INTO public.chat_epochs (id, unit_key, seq, made_by, proof, signature)
  VALUES (p_id, p_unit_key, COALESCE(v_last.seq, 0) + 1, v_me, p_proof, p_signature);
  PERFORM private.give_chat_keys(p_id, p_unit_key, p_keys);
  IF NOT EXISTS (SELECT 1 FROM public.chat_epoch_keys k WHERE k.epoch_id = p_id AND k.identity_id = v_me) THEN
    RAISE EXCEPTION 'The key must open for the person who made it' USING ERRCODE = '22023';
  END IF;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.start_chat_epoch(TEXT, UUID, UUID, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_chat_epoch(TEXT, UUID, UUID, TEXT, TEXT, JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.give_chat_epoch_keys(p_epoch UUID, p_keys JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_unit TEXT;
BEGIN
  SELECT e.unit_key INTO v_unit FROM public.chat_epochs e
  JOIN public.chat_epoch_keys k ON k.epoch_id = e.id AND k.identity_id = private.my_chat_identity_id() WHERE e.id = p_epoch;
  IF v_unit IS NULL OR NOT private.can_use_chat_unit(v_unit) THEN
    RAISE EXCEPTION 'You do not have this key' USING ERRCODE = '42501';
  END IF;
  RETURN private.give_chat_keys(p_epoch, v_unit, p_keys);
END;
$$;
REVOKE ALL ON FUNCTION public.give_chat_epoch_keys(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.give_chat_epoch_keys(UUID, JSONB) TO authenticated;

-- People who wait for a key the caller has: new in the conversation, or here with keys for the first time.
-- Somebody who started over gets only what was made after that.
CREATE OR REPLACE FUNCTION public.chat_keys_wanted()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH mine AS MATERIALIZED (
    SELECT e.id, e.unit_key, e.created_at FROM public.chat_epoch_keys k JOIN public.chat_epochs e ON e.id = k.epoch_id
    WHERE k.identity_id = (SELECT private.my_chat_identity_id()) AND e.unit_key = ANY ((SELECT private.my_chat_unit_keys())::TEXT[])
  ), here AS MATERIALIZED (
    SELECT u.unit_key, i.id, i.replaces, i.created_at
    FROM (SELECT DISTINCT m.unit_key FROM mine m) u CROSS JOIN LATERAL private.chat_unit_people(u.unit_key) p
    JOIN public.chat_identities i ON i.user_id = p AND i.retired_at IS NULL
  ), given AS MATERIALIZED (
    SELECT k.epoch_id, k.identity_id FROM public.chat_epoch_keys k WHERE k.epoch_id IN (SELECT m.id FROM mine m)
  ), wanted AS (
    SELECT m.unit_key, m.id AS epoch, m.created_at, h.id AS identity
    FROM mine m JOIN here h ON h.unit_key = m.unit_key
    LEFT JOIN given g ON g.epoch_id = m.id AND g.identity_id = h.id
    WHERE g.epoch_id IS NULL AND (h.replaces IS NULL OR m.created_at >= h.created_at)
    ORDER BY m.created_at DESC LIMIT 200
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('unit_key', w.unit_key, 'epoch', w.epoch, 'created_at', w.created_at, 'identity', w.identity)), '[]'::JSONB) FROM wanted w;
$$;
REVOKE ALL ON FUNCTION public.chat_keys_wanted() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_keys_wanted() TO authenticated;

-- The messages ------------------------------------------------------------------------------------

-- A locked message is 'e1.<key id>.<base64>', longer than its text.
ALTER TABLE public.unit_chat_messages DROP CONSTRAINT IF EXISTS unit_chat_messages_body_check;
ALTER TABLE public.unit_chat_messages ADD CONSTRAINT unit_chat_messages_body_check
  CHECK (char_length(trim(body)) >= 1 AND (char_length(body) <= 4000 OR (body LIKE 'e1.%' AND char_length(body) <= 40000)));

-- Runs after trg_unit_chat_messages_stamp (by name): takes the quote out, and refuses an old key.
CREATE OR REPLACE FUNCTION private.check_locked_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_key TEXT := substring(NEW.body FROM '^e1\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.[A-Za-z0-9+/]{40,}={0,2}$');
BEGIN
  IF NEW.is_event THEN
    RETURN NEW;
  END IF;
  -- Never copy text of a message into another row.
  NEW.reply_preview := NULL;
  IF NEW.body LIKE 'e1.%' AND (v_key IS NULL
     OR v_key::UUID IS DISTINCT FROM (SELECT e.id FROM public.chat_epochs e WHERE e.unit_key = NEW.unit_key ORDER BY e.seq DESC LIMIT 1)) THEN
    RAISE EXCEPTION 'The key of this chat has changed' USING ERRCODE = 'CH001';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.check_locked_message() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER trg_unit_chat_messages_z_locked
  BEFORE INSERT ON public.unit_chat_messages FOR EACH ROW EXECUTE FUNCTION private.check_locked_message();

-- The list gives the last message whole, so the browser can unlock it.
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
      SELECT m.id, CASE WHEN m.body NOT LIKE 'e1.%' THEN left(m.body, 160) WHEN char_length(m.body) <= 8000 THEN m.body ELSE 'e1.' END AS body, m.sender_id, m.sender_name, m.created_at AS at, m.is_event, m.deleted_at IS NOT NULL AS deleted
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

-- A push says who wrote, never what: the server does not know it.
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
             'body', 'New message', 'user_ids', jsonb_agg(p.user_id)) AS notice
    FROM latest l
    JOIN public.chats g ON 'chat:' || g.id::TEXT = l.unit_key
    JOIN public.chat_people p ON p.chat_id = g.id AND p.user_id <> l.sender_id
    WHERE NOT EXISTS (SELECT 1 FROM public.unit_chat_reads r WHERE r.unit_key = l.unit_key AND r.user_id = p.user_id AND r.seen_at >= l.created_at)
      AND NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = p.user_id AND m.dismissed_at IS NOT NULL)
    GROUP BY l.unit_key, l.sender_id, l.sender_name, l.body, g.kind, g.name
  ) x;
$$;
