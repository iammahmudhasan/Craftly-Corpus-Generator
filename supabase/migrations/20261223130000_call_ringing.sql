-- Calls (docs/decisions/0038): "Calling" until a device of the other person really rings, their position
-- under the name, and how a connection came about. Safe to run twice.
SET lock_timeout = '3s';

ALTER TABLE private.call_people
  ADD COLUMN IF NOT EXISTS rang_at TIMESTAMPTZ,
  -- Goes out with the push to this person only; the phone sends it back when it rings.
  ADD COLUMN IF NOT EXISTS ring_token UUID NOT NULL DEFAULT gen_random_uuid(),
  -- Milliseconds until connected, and whether over the relay. Nothing of what was said.
  ADD COLUMN IF NOT EXISTS report JSONB;
CREATE UNIQUE INDEX IF NOT EXISTS idx_call_people_ring ON private.call_people (ring_token);

CREATE OR REPLACE FUNCTION private.call_view(p_call UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object('id', c.id, 'unit_key', 'chat:' || c.chat_id, 'kind', g.kind, 'group_name', g.name, 'video', c.video, 'started_by', c.started_by,
    'answered', c.answered_at IS NOT NULL, 'ended', c.ended_at IS NOT NULL, 'rings', c.ended_at IS NULL AND c.started_at > now() - interval '45 seconds',
    'people', (SELECT jsonb_agg(jsonb_build_object('user_id', p.user_id, 'state', p.state, 'device', p.device, 'joined_at', p.joined_at, 'rang', p.rang_at IS NOT NULL,
        'name', COALESCE(NULLIF(trim(f.full_name), ''), 'Member'), 'title', COALESCE(NULLIF(trim(f.position_title), ''), 'Member'), 'avatar_url', f.avatar_url) ORDER BY p.joined_at NULLS LAST, f.full_name)
      FROM private.call_people p JOIN public.profiles f ON f.id = p.user_id WHERE p.call_id = c.id))
  FROM private.calls c JOIN public.chats g ON g.id = c.chat_id WHERE c.id = p_call;
$$;
REVOKE ALL ON FUNCTION private.call_view(UUID) FROM PUBLIC, anon, authenticated;

-- A device rings: whoever is calling now reads "Ringing".
CREATE OR REPLACE FUNCTION private.mark_rang(p_call UUID, p_user UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE private.call_people p SET rang_at = now() FROM private.calls c
  WHERE c.id = p.call_id AND c.ended_at IS NULL AND p.call_id = p_call AND p.user_id = p_user AND p.state = 'ringing' AND p.rang_at IS NULL;
  IF FOUND THEN
    PERFORM realtime.send(jsonb_build_object('call', c.id), 'call', 'calls:' || c.started_by, true) FROM private.calls c WHERE c.id = p_call;
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL; -- only a word on the screen depends on it
END;
$$;
REVOKE ALL ON FUNCTION private.mark_rang(UUID, UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.call_rang(p_token UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.mark_rang(p.call_id, p.user_id) FROM private.call_people p WHERE p.ring_token = p_token;
$$;
REVOKE ALL ON FUNCTION public.call_rang(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.call_rang(UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.call_notice(p_call UUID, p_kind TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object('key', 'chat:' || c.chat_id, 'video', c.video,
    'title', COALESCE(NULLIF(trim(s.full_name), ''), 'Member') || CASE WHEN g.kind = 'group' THEN ' in ' || g.name ELSE '' END,
    'user_ids', COALESCE((SELECT jsonb_agg(p.user_id) FROM private.call_people p WHERE p.call_id = c.id AND p.state = 'ringing'), '[]'::JSONB),
    'people', COALESCE((SELECT jsonb_agg(jsonb_build_object('user_id', p.user_id, 'token', p.ring_token)) FROM private.call_people p WHERE p.call_id = c.id AND p.state = 'ringing'), '[]'::JSONB))
  FROM private.calls c JOIN public.chats g ON g.id = c.chat_id JOIN public.profiles s ON s.id = c.started_by
  WHERE c.id = p_call AND (p_kind = 'missed') = (c.ended_at IS NOT NULL);
$$;
REVOKE ALL ON FUNCTION public.call_notice(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.call_notice(UUID, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.my_calls()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ids UUID[];
BEGIN
  SELECT array_agg(c.id) INTO v_ids FROM private.calls c JOIN public.chat_people p ON p.chat_id = c.chat_id AND p.user_id = auth.uid() WHERE c.ended_at IS NULL;
  IF v_ids IS NULL THEN
    RETURN '[]'::JSONB;
  END IF;
  PERFORM private.settle_call(i) FROM unnest(v_ids) i;
  -- The page that asks shows the call.
  PERFORM private.mark_rang(i, auth.uid()) FROM unnest(v_ids) i;
  RETURN COALESCE((SELECT jsonb_agg(private.call_view(c.id) ORDER BY c.started_at DESC) FROM private.calls c
    WHERE c.id = ANY (v_ids) AND c.ended_at IS NULL AND private.can_use_chat_unit('chat:' || c.chat_id)), '[]'::JSONB);
END;
$$;
REVOKE ALL ON FUNCTION public.my_calls() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_calls() TO authenticated;

-- How the connection went, so a bad network can be told from a bug.
CREATE OR REPLACE FUNCTION public.report_call(p_call UUID, p_device UUID, p_ms INTEGER, p_path TEXT)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE private.call_people p SET report = jsonb_build_object('ms', LEAST(GREATEST(p_ms, 0), 600000), 'path', CASE WHEN p_path IN ('direct', 'relay', 'none') THEN p_path END)
  WHERE p.call_id = p_call AND p.user_id = (SELECT auth.uid()) AND p.device = p_device;
$$;
REVOKE ALL ON FUNCTION public.report_call(UUID, UUID, INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_call(UUID, UUID, INTEGER, TEXT) TO authenticated;
