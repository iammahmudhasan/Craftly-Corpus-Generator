-- Voice and video calls in private chats and groups (docs/decisions/0038). Sound and picture go from
-- browser to browser. Here is who is in a call, whom it still rings, and the locked notes with which
-- two browsers find each other. Safe to run twice.
SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS private.calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id UUID NOT NULL REFERENCES public.chats(id) ON DELETE CASCADE,
  video BOOLEAN NOT NULL,
  started_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  answered_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_calls_live ON private.calls (chat_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_calls_starter ON private.calls (started_by, started_at);

CREATE TABLE IF NOT EXISTS private.call_people (
  call_id UUID NOT NULL REFERENCES private.calls(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state IN ('ringing', 'in', 'left', 'declined')),
  -- The page they are in with. Joining on another device takes over.
  device UUID,
  joined_at TIMESTAMPTZ,
  seen_at TIMESTAMPTZ,
  PRIMARY KEY (call_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_call_people_user ON private.call_people (user_id) WHERE state = 'in';

CREATE TABLE IF NOT EXISTS private.call_signals (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  call_id UUID NOT NULL REFERENCES private.calls(id) ON DELETE CASCADE,
  note_id UUID NOT NULL,
  to_device UUID NOT NULL,
  from_user UUID NOT NULL,
  from_device UUID NOT NULL,
  body TEXT NOT NULL CHECK (body LIKE 'e1.%' AND char_length(body) <= 60000)
);
CREATE INDEX IF NOT EXISTS idx_call_signals_to ON private.call_signals (call_id, to_device, id);
REVOKE ALL ON private.calls, private.call_people, private.call_signals FROM PUBLIC, anon, authenticated;

-- Each person listens on a topic of their own; what arrives says only "look again".
DO $$
BEGIN
  IF to_regclass('realtime.messages') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Listen to own calls" ON realtime.messages;
    CREATE POLICY "Listen to own calls" ON realtime.messages FOR SELECT TO authenticated
      USING (extension = 'broadcast' AND (SELECT realtime.topic()) = 'calls:' || (SELECT auth.uid())::TEXT);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION private.nudge_call(p_call UUID, p_except UUID DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM realtime.send(jsonb_build_object('call', p_call), 'call', 'calls:' || p.user_id, true)
  FROM private.call_people p WHERE p.call_id = p_call AND p.user_id IS DISTINCT FROM p_except;
EXCEPTION WHEN OTHERS THEN
  NULL; -- the pages also ask by themselves
END;
$$;
REVOKE ALL ON FUNCTION private.nudge_call(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- prompt-push?action=call_notice rings phones, or says that a call was missed.
CREATE OR REPLACE FUNCTION private.push_call(p_call UUID, p_kind TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job j WHERE j.jobname = 'chat-notice' AND j.active) THEN
    PERFORM net.http_post(
      url := 'https://vtvxsofkpbtreuzprfxg.supabase.co/functions/v1/prompt-push?action=call_notice',
      headers := jsonb_build_object('Content-Type', 'application/json',
        'x-dispatch-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'prompt_push_dispatch_secret')),
      body := jsonb_build_object('call', p_call, 'kind', p_kind),
      timeout_milliseconds := 15000);
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL; -- a push never stops a call
END;
$$;
REVOKE ALL ON FUNCTION private.push_call(UUID, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.call_notice(p_call UUID, p_kind TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object('key', 'chat:' || c.chat_id, 'video', c.video,
    'title', COALESCE(NULLIF(trim(s.full_name), ''), 'Member') || CASE WHEN g.kind = 'group' THEN ' in ' || g.name ELSE '' END,
    'user_ids', COALESCE((SELECT jsonb_agg(p.user_id) FROM private.call_people p WHERE p.call_id = c.id AND p.state = 'ringing'), '[]'::JSONB))
  FROM private.calls c JOIN public.chats g ON g.id = c.chat_id JOIN public.profiles s ON s.id = c.started_by
  WHERE c.id = p_call AND (p_kind = 'missed') = (c.ended_at IS NOT NULL);
$$;
REVOKE ALL ON FUNCTION public.call_notice(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.call_notice(UUID, TEXT) TO service_role;

-- Marks who has gone silent, and ends a call in which nobody is left to talk to.
CREATE OR REPLACE FUNCTION private.settle_call(p_call UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_call private.calls;
  v_in INTEGER;
  v_ringing INTEGER;
  v_seconds INTEGER;
BEGIN
  SELECT * INTO v_call FROM private.calls c WHERE c.id = p_call AND c.ended_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  UPDATE private.call_people p SET state = 'left' WHERE p.call_id = p_call AND p.state = 'in' AND p.seen_at < now() - interval '40 seconds';
  SELECT count(*) FILTER (WHERE p.state = 'in'), count(*) FILTER (WHERE p.state = 'ringing' AND v_call.started_at > now() - interval '45 seconds')
    INTO v_in, v_ringing FROM private.call_people p WHERE p.call_id = p_call;
  IF v_in > 1 OR (v_in = 1 AND v_ringing > 0) THEN
    RETURN;
  END IF;
  UPDATE private.calls c SET ended_at = now() WHERE c.id = p_call;
  DELETE FROM private.call_signals s WHERE s.call_id = p_call;
  v_seconds := extract(epoch FROM now() - v_call.answered_at)::INTEGER;
  INSERT INTO public.unit_chat_messages (unit_key, sender_id, body, is_event)
  VALUES ('chat:' || v_call.chat_id, v_call.started_by, CASE WHEN v_call.answered_at IS NULL
    THEN 'made a ' || CASE WHEN v_call.video THEN 'video' ELSE 'voice' END || ' call, no answer'
    ELSE 'made a ' || CASE WHEN v_call.video THEN 'video' ELSE 'voice' END || ' call, ' || CASE WHEN v_seconds < 60 THEN v_seconds || ' s' ELSE (v_seconds / 60) || ' min' END END, true);
  PERFORM private.nudge_call(p_call);
  IF v_call.answered_at IS NULL THEN
    PERFORM private.push_call(p_call, 'missed');
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION private.settle_call(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.call_view(p_call UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object('id', c.id, 'unit_key', 'chat:' || c.chat_id, 'kind', g.kind, 'group_name', g.name, 'video', c.video, 'started_by', c.started_by,
    'answered', c.answered_at IS NOT NULL, 'ended', c.ended_at IS NOT NULL, 'rings', c.ended_at IS NULL AND c.started_at > now() - interval '45 seconds',
    'people', (SELECT jsonb_agg(jsonb_build_object('user_id', p.user_id, 'state', p.state, 'device', p.device, 'joined_at', p.joined_at,
        'name', COALESCE(NULLIF(trim(f.full_name), ''), 'Member'), 'avatar_url', f.avatar_url) ORDER BY p.joined_at NULLS LAST, f.full_name)
      FROM private.call_people p JOIN public.profiles f ON f.id = p.user_id WHERE p.call_id = c.id))
  FROM private.calls c JOIN public.chats g ON g.id = c.chat_id WHERE c.id = p_call;
$$;
REVOKE ALL ON FUNCTION private.call_view(UUID) FROM PUBLIC, anon, authenticated;

-- Puts the caller into a call with this device, out of any other.
CREATE OR REPLACE FUNCTION private.enter_call(p_call UUID, p_device UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_other UUID;
BEGIN
  FOR v_other IN SELECT p.call_id FROM private.call_people p WHERE p.user_id = auth.uid() AND p.state = 'in' AND p.call_id <> p_call LOOP
    UPDATE private.call_people p SET state = 'left' WHERE p.call_id = v_other AND p.user_id = auth.uid();
    PERFORM private.settle_call(v_other);
  END LOOP;
  IF (SELECT count(*) FROM private.call_people p WHERE p.call_id = p_call AND p.state = 'in' AND p.user_id <> auth.uid()) >= 8 THEN
    RAISE EXCEPTION 'This call is full: 8 people fit' USING ERRCODE = '54000';
  END IF;
  INSERT INTO private.call_people (call_id, user_id, state, device, joined_at, seen_at) VALUES (p_call, auth.uid(), 'in', p_device, clock_timestamp(), now())
  ON CONFLICT (call_id, user_id) DO UPDATE SET state = 'in', device = EXCLUDED.device, joined_at = EXCLUDED.joined_at, seen_at = EXCLUDED.seen_at;
  UPDATE private.calls c SET answered_at = now() WHERE c.id = p_call AND c.answered_at IS NULL AND c.started_by <> auth.uid();
  PERFORM private.nudge_call(p_call, auth.uid());
END;
$$;
REVOKE ALL ON FUNCTION private.enter_call(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- Rings everyone in the chat, or joins the call that is already there.
CREATE OR REPLACE FUNCTION public.start_call(p_unit_key TEXT, p_video BOOLEAN, p_device UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_chat UUID;
  v_call UUID;
  v_people UUID[];
BEGIN
  IF p_unit_key NOT LIKE 'chat:%' OR NOT private.can_use_chat_unit(p_unit_key) THEN
    RAISE EXCEPTION 'You are not in this chat' USING ERRCODE = '42501';
  END IF;
  v_chat := substr(p_unit_key, 6)::UUID;
  PERFORM pg_advisory_xact_lock(hashtextextended('call:' || v_chat, 0));
  SELECT c.id INTO v_call FROM private.calls c WHERE c.chat_id = v_chat AND c.ended_at IS NULL;
  IF v_call IS NOT NULL THEN
    PERFORM private.settle_call(v_call);
    SELECT c.id INTO v_call FROM private.calls c WHERE c.id = v_call AND c.ended_at IS NULL;
  END IF;
  IF v_call IS NULL THEN
    SELECT array_agg(r) INTO v_people FROM private.reachable_people((SELECT array_agg(p.user_id) FROM public.chat_people p WHERE p.chat_id = v_chat AND p.user_id <> auth.uid())) r;
    IF v_people IS NULL THEN
      RAISE EXCEPTION 'Nobody here can be called' USING ERRCODE = '22023';
    END IF;
    IF cardinality(v_people) > 31 THEN
      RAISE EXCEPTION 'Groups of up to 32 people can call' USING ERRCODE = '22023';
    END IF;
    IF (SELECT count(*) FROM private.calls c WHERE c.started_by = auth.uid() AND c.started_at > now() - interval '1 hour') >= 40 THEN
      RAISE EXCEPTION 'Very many calls in an hour. Try again later' USING ERRCODE = '54000';
    END IF;
    INSERT INTO private.calls (chat_id, video, started_by) VALUES (v_chat, p_video, auth.uid()) RETURNING id INTO v_call;
    INSERT INTO private.call_people (call_id, user_id, state) SELECT v_call, u, 'ringing' FROM unnest(v_people) u;
    PERFORM private.push_call(v_call, 'ring');
  END IF;
  PERFORM private.enter_call(v_call, p_device);
  RETURN private.call_view(v_call);
END;
$$;
REVOKE ALL ON FUNCTION public.start_call(TEXT, BOOLEAN, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_call(TEXT, BOOLEAN, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.join_call(p_call UUID, p_device UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_call private.calls;
BEGIN
  SELECT * INTO v_call FROM private.calls c WHERE c.id = p_call FOR UPDATE;
  IF v_call.id IS NULL OR NOT private.can_use_chat_unit('chat:' || v_call.chat_id) THEN
    RAISE EXCEPTION 'You are not in this chat' USING ERRCODE = '42501';
  END IF;
  IF v_call.ended_at IS NOT NULL THEN
    RAISE EXCEPTION 'The call has ended' USING ERRCODE = 'CH003';
  END IF;
  PERFORM private.enter_call(p_call, p_device);
  RETURN private.call_view(p_call);
END;
$$;
REVOKE ALL ON FUNCTION public.join_call(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_call(UUID, UUID) TO authenticated;

-- "I am still here", and what is new since the last note this device read.
CREATE OR REPLACE FUNCTION public.call_state(p_call UUID, p_device UUID, p_after BIGINT DEFAULT 0)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM private.calls c WHERE c.id = p_call AND private.can_use_chat_unit('chat:' || c.chat_id)) THEN
    RAISE EXCEPTION 'You are not in this chat' USING ERRCODE = '42501';
  END IF;
  UPDATE private.call_people p SET seen_at = now() WHERE p.call_id = p_call AND p.user_id = auth.uid() AND p.device = p_device AND p.state = 'in';
  PERFORM private.settle_call(p_call);
  RETURN private.call_view(p_call) || jsonb_build_object(
    'here', EXISTS (SELECT 1 FROM private.call_people p WHERE p.call_id = p_call AND p.user_id = auth.uid() AND p.device = p_device AND p.state = 'in'),
    'notes', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'note_id', s.note_id, 'from_user', s.from_user, 'from_device', s.from_device, 'body', s.body) ORDER BY s.id)
      FROM private.call_signals s JOIN private.call_people me ON me.call_id = s.call_id AND me.user_id = auth.uid() AND me.device = p_device
      WHERE s.call_id = p_call AND s.to_device = p_device AND s.id > p_after), '[]'::JSONB));
END;
$$;
REVOKE ALL ON FUNCTION public.call_state(UUID, UUID, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.call_state(UUID, UUID, BIGINT) TO authenticated;

CREATE OR REPLACE FUNCTION public.send_call_note(p_call UUID, p_device UUID, p_to_device UUID, p_note_id UUID, p_body TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_to UUID;
  v_id BIGINT;
BEGIN
  SELECT t.user_id INTO v_to FROM private.call_people t JOIN private.call_people me ON me.call_id = t.call_id
  WHERE t.call_id = p_call AND t.device = p_to_device AND t.state = 'in' AND me.user_id = auth.uid() AND me.device = p_device AND me.state = 'in';
  IF v_to IS NULL THEN
    RETURN; -- one of the two has just left
  END IF;
  IF (SELECT count(*) FROM private.call_signals s WHERE s.call_id = p_call AND s.from_device = p_device) > 3000 THEN
    RAISE EXCEPTION 'Too many notes in this call' USING ERRCODE = '54000';
  END IF;
  INSERT INTO private.call_signals (call_id, note_id, to_device, from_user, from_device, body) VALUES (p_call, p_note_id, p_to_device, auth.uid(), p_device, p_body) RETURNING id INTO v_id;
  BEGIN
    -- The locked note goes along, which saves the other page a question.
    PERFORM realtime.send(jsonb_build_object('call', p_call, 'to', p_to_device, 'note', jsonb_build_object('id', v_id, 'note_id', p_note_id, 'from_user', auth.uid(), 'from_device', p_device, 'body', p_body)), 'call', 'calls:' || v_to, true);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
END;
$$;
REVOKE ALL ON FUNCTION public.send_call_note(UUID, UUID, UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_call_note(UUID, UUID, UUID, UUID, TEXT) TO authenticated;

-- Hang up (with the device), or decline a call that rings (without).
CREATE OR REPLACE FUNCTION public.leave_call(p_call UUID, p_device UUID DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE private.call_people p SET state = CASE WHEN p.state = 'in' THEN 'left' ELSE 'declined' END
  WHERE p.call_id = p_call AND p.user_id = auth.uid()
    AND ((p.state = 'in' AND p.device = p_device) OR (p.state = 'ringing' AND p_device IS NULL));
  IF FOUND THEN
    PERFORM private.nudge_call(p_call);
    PERFORM private.settle_call(p_call);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.leave_call(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_call(UUID, UUID) TO authenticated;

-- Calls going on in the caller's chats, ringing or not.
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
  RETURN COALESCE((SELECT jsonb_agg(private.call_view(c.id) ORDER BY c.started_at DESC) FROM private.calls c
    WHERE c.id = ANY (v_ids) AND c.ended_at IS NULL AND private.can_use_chat_unit('chat:' || c.chat_id)), '[]'::JSONB);
END;
$$;
REVOKE ALL ON FUNCTION public.my_calls() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_calls() TO authenticated;

-- Whether the caller is in a call or being called now: only then a relay address is given out.
CREATE OR REPLACE FUNCTION public.can_get_relay()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM private.calls c JOIN private.call_people p ON p.call_id = c.id
    WHERE c.ended_at IS NULL AND p.user_id = (SELECT auth.uid()) AND private.can_use_chat_unit('chat:' || c.chat_id));
$$;
REVOKE ALL ON FUNCTION public.can_get_relay() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_get_relay() TO authenticated;

-- A call whose pages were all closed still gets its end and its line in the chat.
SELECT cron.unschedule('chat-calls-settle') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'chat-calls-settle');
SELECT cron.schedule('chat-calls-settle', '* * * * *', $job$SELECT private.settle_call(c.id) FROM private.calls c WHERE c.ended_at IS NULL;$job$);
