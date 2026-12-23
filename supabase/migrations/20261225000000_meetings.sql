-- Meetings (docs/decisions/0041). Here is who is invited, who is in, the locked keys and the locked
-- messages of a meeting. Sound and picture go over Cloudflare, locked in the browser. Safe to run twice.
SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS private.meetings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE CHECK (code ~ '^[a-z]{3}-[a-z]{4}-[a-z]{3}$'),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Without a plan it was started at once.
  planned BOOLEAN NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  minutes INTEGER NOT NULL DEFAULT 60 CHECK (minutes BETWEEN 5 AND 1440),
  repeats TEXT NOT NULL DEFAULT 'none' CHECK (repeats IN ('none', 'daily', 'weekly')),
  everyone BOOLEAN NOT NULL DEFAULT false,
  -- Who has only the link must be let in by a host.
  lobby BOOLEAN NOT NULL DEFAULT true,
  locked BOOLEAN NOT NULL DEFAULT false,
  members_share BOOLEAN NOT NULL DEFAULT true,
  begun_at TIMESTAMPTZ,
  empty_since TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  canceled BOOLEAN NOT NULL DEFAULT false,
  reminded_for TIMESTAMPTZ,
  -- Counts every change, so a page notices when it missed one.
  rev BIGINT NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_meetings_open ON private.meetings (starts_at) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_meetings_by ON private.meetings (created_by, created_at);

CREATE TABLE IF NOT EXISTS private.meeting_people (
  meeting_id UUID NOT NULL REFERENCES private.meetings(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  host BOOLEAN NOT NULL DEFAULT false,
  invited BOOLEAN NOT NULL DEFAULT false,
  -- Was taken out by a host, and comes back only through one.
  barred BOOLEAN NOT NULL DEFAULT false,
  state TEXT NOT NULL DEFAULT 'away' CHECK (state IN ('away', 'waiting', 'in', 'removed')),
  device UUID,
  joined_at TIMESTAMPTZ,
  seen_at TIMESTAMPTZ,
  mic BOOLEAN NOT NULL DEFAULT false,
  hand_at TIMESTAMPTZ,
  -- Connections at the media server. Pages see only the counters, which grow with each new one.
  mic_session TEXT, cam_session TEXT, screen_session TEXT, recv_session TEXT,
  mic_v INTEGER, cam_v INTEGER, screen_v INTEGER,
  media_count INTEGER NOT NULL DEFAULT 0,
  screen_sound BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (meeting_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_meeting_people_user ON private.meeting_people (user_id);

-- One key at a time. Whoever comes or goes changes it.
CREATE TABLE IF NOT EXISTS private.meeting_keys (
  meeting_id UUID PRIMARY KEY REFERENCES private.meetings(id) ON DELETE CASCADE,
  id UUID NOT NULL,
  seq INTEGER NOT NULL,
  made_by UUID NOT NULL REFERENCES public.chat_identities(id) ON DELETE CASCADE,
  proof TEXT NOT NULL CHECK (char_length(proof) = 44),
  signature TEXT NOT NULL CHECK (char_length(signature) = 4500),
  -- user id: {device, sealed}
  parts JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS private.meeting_notes (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  meeting_id UUID NOT NULL REFERENCES private.meetings(id) ON DELETE CASCADE,
  note_id UUID NOT NULL UNIQUE,
  from_user UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (body LIKE 'e1.%' AND char_length(body) <= 20000),
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_meeting_notes ON private.meeting_notes (meeting_id, id);
REVOKE ALL ON private.meetings, private.meeting_people, private.meeting_keys, private.meeting_notes FROM PUBLIC, anon, authenticated;

-- Who may do what -----------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.in_company()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.conduct_signed((SELECT auth.uid())) AND EXISTS (SELECT 1 FROM private.reachable_people(ARRAY[(SELECT auth.uid())]));
$$;
REVOKE ALL ON FUNCTION private.in_company() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.meeting_invites(p_meeting UUID, p_user UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM private.meetings m LEFT JOIN private.meeting_people p ON p.meeting_id = m.id AND p.user_id = p_user
    WHERE m.id = p_meeting AND NOT COALESCE(p.barred, false) AND (m.everyone OR p.host OR p.invited));
$$;
REVOKE ALL ON FUNCTION private.meeting_invites(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- Locks the meeting for a change by a host.
CREATE OR REPLACE FUNCTION private.hosted_meeting(p_meeting UUID)
RETURNS private.meetings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_meeting private.meetings;
BEGIN
  SELECT * INTO v_meeting FROM private.meetings m WHERE m.id = p_meeting FOR UPDATE;
  IF v_meeting.id IS NULL OR NOT private.in_company()
     OR NOT EXISTS (SELECT 1 FROM private.meeting_people p WHERE p.meeting_id = p_meeting AND p.user_id = auth.uid() AND p.host) THEN
    RAISE EXCEPTION 'Only a host can do this' USING ERRCODE = '42501';
  END IF;
  RETURN v_meeting;
END;
$$;
REVOKE ALL ON FUNCTION private.hosted_meeting(UUID) FROM PUBLIC, anon, authenticated;

-- The page of the caller that is in the meeting; anything else is refused.
CREATE OR REPLACE FUNCTION private.check_in_meeting(p_meeting UUID, p_device UUID)
RETURNS VOID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM private.meeting_people p WHERE p.meeting_id = p_meeting AND p.user_id = auth.uid() AND p.device = p_device AND p.state = 'in') THEN
    RAISE EXCEPTION 'You are not in this meeting' USING ERRCODE = '42501';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION private.check_in_meeting(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- What the pages see --------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.meeting_person(p private.meeting_people)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object('user_id', p.user_id, 'name', COALESCE(NULLIF(trim(f.full_name), ''), 'Member'), 'title', COALESCE(NULLIF(trim(f.position_title), ''), 'Member'),
    'avatar_url', f.avatar_url, 'host', p.host, 'state', p.state, 'device', p.device, 'joined_at', p.joined_at, 'mic', p.mic, 'hand_at', p.hand_at,
    'mic_v', p.mic_v, 'cam_v', p.cam_v, 'screen_v', p.screen_v, 'screen_sound', p.screen_sound,
    'identity', (SELECT i.id FROM public.chat_identities i WHERE i.user_id = p.user_id AND i.retired_at IS NULL))
  FROM public.profiles f WHERE f.id = p.user_id;
$$;
REVOKE ALL ON FUNCTION private.meeting_person(private.meeting_people) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.meeting_key_for(p_meeting UUID, p_user UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object('id', k.id, 'seq', k.seq, 'made_by', k.made_by, 'proof', k.proof, 'signature', k.signature,
    'sealed', k.parts -> p_user::TEXT ->> 'sealed',
    'devices', (SELECT COALESCE(jsonb_agg(x.value ->> 'device'), '[]'::JSONB) FROM jsonb_each(k.parts) x))
  FROM private.meeting_keys k WHERE k.meeting_id = p_meeting;
$$;
REVOKE ALL ON FUNCTION private.meeting_key_for(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- Tells the pages in the meeting over their own live topic. Of who waits outside only the hosts hear.
CREATE OR REPLACE FUNCTION private.tell_meeting(p_meeting UUID, p_change JSONB, p_waiting BOOLEAN DEFAULT false)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rev BIGINT;
BEGIN
  UPDATE private.meetings m SET rev = m.rev + 1 WHERE m.id = p_meeting RETURNING m.rev INTO v_rev;
  PERFORM private.tell_person(p.user_id, jsonb_build_object('meet', p_meeting, 'rev', v_rev) || CASE WHEN p_waiting AND NOT p.host THEN '{}'::JSONB ELSE p_change END)
  FROM private.meeting_people p WHERE p.meeting_id = p_meeting AND p.state = 'in';
END;
$$;
REVOKE ALL ON FUNCTION private.tell_meeting(UUID, JSONB, BOOLEAN) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.tell_person(p_user UUID, p_change JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM realtime.send(p_change, 'meet', 'calls:' || p_user, true);
EXCEPTION WHEN OTHERS THEN
  NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.tell_person(UUID, JSONB) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.tell_about(p_meeting UUID, p_user UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.tell_meeting(p_meeting, jsonb_build_object('person', private.meeting_person(p)), p.state = 'waiting')
  FROM private.meeting_people p WHERE p.meeting_id = p_meeting AND p.user_id = p_user;
$$;
REVOKE ALL ON FUNCTION private.tell_about(UUID, UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.meeting_rules(m private.meetings)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT jsonb_build_object('locked', m.locked, 'lobby', m.lobby, 'members_share', m.members_share); $$;
REVOKE ALL ON FUNCTION private.meeting_rules(private.meetings) FROM PUBLIC, anon, authenticated;

-- Pushes --------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.push_meeting(p_meeting UUID, p_kind TEXT, p_users UUID[] DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job j WHERE j.jobname = 'chat-notice' AND j.active) THEN
    PERFORM net.http_post(
      url := 'https://vtvxsofkpbtreuzprfxg.supabase.co/functions/v1/prompt-push?action=meeting_notice',
      headers := jsonb_build_object('Content-Type', 'application/json',
        'x-dispatch-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'prompt_push_dispatch_secret')),
      body := jsonb_build_object('meeting', p_meeting, 'kind', p_kind, 'users', p_users),
      timeout_milliseconds := 15000);
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL; -- a push never stops a meeting
END;
$$;
REVOKE ALL ON FUNCTION private.push_meeting(UUID, TEXT, UUID[]) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.meeting_notice(p_meeting UUID, p_kind TEXT, p_users UUID[] DEFAULT NULL)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object('code', m.code, 'title', m.title, 'by', COALESCE(NULLIF(trim(f.full_name), ''), 'Member'), 'starts_at', m.starts_at,
    'user_ids', COALESCE((SELECT jsonb_agg(r) FROM private.reachable_people(COALESCE(p_users, ARRAY(
        SELECT p.user_id FROM private.meeting_people p WHERE p.meeting_id = m.id AND (p.invited OR p.host) AND p.state = 'away'
        UNION SELECT c.user_id FROM public.conduct_signatures c WHERE m.everyone
          AND NOT EXISTS (SELECT 1 FROM private.meeting_people p WHERE p.meeting_id = m.id AND p.user_id = c.user_id AND p.state <> 'away')))) r
      WHERE p_kind = 'soon' OR r <> m.created_by), '[]'::JSONB))
  FROM private.meetings m JOIN public.profiles f ON f.id = m.created_by
  WHERE m.id = p_meeting AND m.ended_at IS NULL;
$$;
REVOKE ALL ON FUNCTION public.meeting_notice(UUID, TEXT, UUID[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.meeting_notice(UUID, TEXT, UUID[]) TO service_role;

-- Course of a meeting -------------------------------------------------------------------------------

-- Takes out pages that went silent, and ends a meeting that is over.
CREATE OR REPLACE FUNCTION private.settle_meeting(p_meeting UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_meeting private.meetings;
  v_gone UUID;
BEGIN
  SELECT * INTO v_meeting FROM private.meetings m WHERE m.id = p_meeting AND m.ended_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  FOR v_gone IN
    UPDATE private.meeting_people p SET state = 'away', device = NULL, mic = false, hand_at = NULL, mic_v = NULL, cam_v = NULL, screen_v = NULL,
      mic_session = NULL, cam_session = NULL, screen_session = NULL, recv_session = NULL
    WHERE p.meeting_id = p_meeting AND p.state IN ('in', 'waiting') AND (p.seen_at < now() - interval '60 seconds'
      OR EXISTS (SELECT 1 FROM public.org_members o WHERE o.user_id = p.user_id AND o.dismissed_at IS NOT NULL))
    RETURNING p.user_id
  LOOP
    PERFORM private.tell_about(p_meeting, v_gone);
  END LOOP;
  IF EXISTS (SELECT 1 FROM private.meeting_people p WHERE p.meeting_id = p_meeting AND p.state = 'in') THEN
    UPDATE private.meetings m SET empty_since = NULL WHERE m.id = p_meeting AND m.empty_since IS NOT NULL;
    RETURN;
  END IF;
  DELETE FROM private.meeting_keys k WHERE k.meeting_id = p_meeting;
  DELETE FROM private.meeting_notes n WHERE n.meeting_id = p_meeting;
  IF v_meeting.empty_since IS NULL THEN
    UPDATE private.meetings m SET empty_since = now(), locked = false WHERE m.id = p_meeting;
    RETURN;
  END IF;
  IF v_meeting.empty_since < now() - interval '10 minutes'
     AND (NOT v_meeting.planned OR now() > v_meeting.starts_at + make_interval(mins => v_meeting.minutes)) THEN
    PERFORM private.close_meeting(p_meeting);
  END IF;
END;
$$;

-- The end; a meeting that repeats waits for its next day.
CREATE OR REPLACE FUNCTION private.close_meeting(p_meeting UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_meeting private.meetings;
  v_step INTERVAL;
BEGIN
  SELECT * INTO v_meeting FROM private.meetings m WHERE m.id = p_meeting FOR UPDATE;
  PERFORM private.tell_meeting(p_meeting, '{"ended": true}');
  UPDATE private.meeting_people p SET state = 'away', device = NULL, mic = false, hand_at = NULL, mic_v = NULL, cam_v = NULL, screen_v = NULL,
    mic_session = NULL, cam_session = NULL, screen_session = NULL, recv_session = NULL WHERE p.meeting_id = p_meeting;
  DELETE FROM private.meeting_keys k WHERE k.meeting_id = p_meeting;
  DELETE FROM private.meeting_notes n WHERE n.meeting_id = p_meeting;
  IF v_meeting.repeats = 'none' OR v_meeting.canceled THEN
    UPDATE private.meetings m SET ended_at = now() WHERE m.id = p_meeting;
  ELSE
    v_step := CASE v_meeting.repeats WHEN 'daily' THEN interval '1 day' ELSE interval '7 days' END;
    WHILE v_meeting.starts_at + make_interval(mins => v_meeting.minutes) <= now() OR v_meeting.starts_at <= now() LOOP
      v_meeting.starts_at := v_meeting.starts_at + v_step;
    END LOOP;
    UPDATE private.meetings m SET starts_at = v_meeting.starts_at, begun_at = NULL, empty_since = NULL, locked = false WHERE m.id = p_meeting;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION private.settle_meeting(UUID), private.close_meeting(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.meetings_tick()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id UUID;
BEGIN
  FOR v_id IN SELECT m.id FROM private.meetings m WHERE m.ended_at IS NULL AND (m.begun_at IS NOT NULL OR m.starts_at < now()) LOOP
    PERFORM private.settle_meeting(v_id);
  END LOOP;
  FOR v_id IN
    UPDATE private.meetings m SET reminded_for = m.starts_at
    WHERE m.ended_at IS NULL AND m.planned AND m.starts_at BETWEEN now() AND now() + interval '10 minutes' AND m.reminded_for IS DISTINCT FROM m.starts_at
    RETURNING m.id
  LOOP
    PERFORM private.push_meeting(v_id, 'soon');
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION private.meetings_tick() FROM PUBLIC, anon, authenticated;

-- Making and finding meetings -----------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.meeting_card(m private.meetings)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object('id', m.id, 'code', m.code, 'title', m.title, 'planned', m.planned, 'starts_at', m.starts_at, 'minutes', m.minutes, 'repeats', m.repeats,
    'everyone', m.everyone, 'lobby', m.lobby, 'begun_at', m.begun_at, 'ended_at', m.ended_at,
    'by', (SELECT COALESCE(NULLIF(trim(f.full_name), ''), 'Member') FROM public.profiles f WHERE f.id = m.created_by),
    'host', EXISTS (SELECT 1 FROM private.meeting_people p WHERE p.meeting_id = m.id AND p.user_id = auth.uid() AND p.host),
    'invited', (SELECT count(*) FROM private.meeting_people p WHERE p.meeting_id = m.id AND (p.invited OR p.host)),
    'here', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', p.user_id, 'name', COALESCE(NULLIF(trim(f.full_name), ''), 'Member'), 'title', COALESCE(NULLIF(trim(f.position_title), ''), 'Member'), 'avatar_url', f.avatar_url) ORDER BY p.joined_at)
      FROM private.meeting_people p JOIN public.profiles f ON f.id = p.user_id WHERE p.meeting_id = m.id AND p.state = 'in'), '[]'::JSONB));
$$;
REVOKE ALL ON FUNCTION private.meeting_card(private.meetings) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.new_meeting_code()
RETURNS TEXT
LANGUAGE sql
VOLATILE
SET search_path = ''
AS $$
  -- 10 letters out of 24, from the random bytes of a UUID.
  SELECT substr(t, 1, 3) || '-' || substr(t, 4, 4) || '-' || substr(t, 8, 3)
  FROM (SELECT string_agg(substr('abcdefghijkmnopqrstuvwxz', get_byte(b, i) % 24 + 1, 1), '' ORDER BY i) AS t
    FROM (SELECT extensions.gen_random_bytes(10) AS b) r, generate_series(0, 9) i) s;
$$;
REVOKE ALL ON FUNCTION private.new_meeting_code() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.save_meeting(p_id UUID, p_title TEXT, p_starts_at TIMESTAMPTZ, p_minutes INTEGER, p_repeats TEXT, p_everyone BOOLEAN, p_lobby BOOLEAN, p_user_ids UUID[], p_unit_key TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_title TEXT := regexp_replace(trim(COALESCE(p_title, '')), '\s+', ' ', 'g');
  v_meeting private.meetings;
  v_new UUID[];
  v_ids UUID[] := COALESCE(p_user_ids, '{}');
BEGIN
  IF v_title = '' OR char_length(v_title) > 80 THEN
    RAISE EXCEPTION 'Give the meeting a name of up to 80 letters' USING ERRCODE = '22023';
  END IF;
  IF cardinality(v_ids) > 500 THEN
    RAISE EXCEPTION 'Choose "Everyone" for so many people' USING ERRCODE = '22023';
  END IF;
  IF p_starts_at IS NOT NULL AND p_starts_at NOT BETWEEN now() - interval '5 minutes' AND now() + interval '1 year' THEN
    RAISE EXCEPTION 'Choose a time from now on, within a year' USING ERRCODE = '22023';
  END IF;
  IF p_id IS NULL THEN
    IF NOT private.can_start_chat() THEN
      RAISE EXCEPTION 'Only heads, chiefs, CEOs and the board can start a meeting for now' USING ERRCODE = '42501';
    END IF;
    IF (SELECT count(*) FROM private.meetings m WHERE m.created_by = auth.uid() AND m.created_at > now() - interval '1 hour') >= 30 THEN
      RAISE EXCEPTION 'Very many meetings in an hour. Try again later' USING ERRCODE = '54000';
    END IF;
    IF p_unit_key LIKE 'chat:%' AND private.can_use_chat_unit(p_unit_key) THEN
      v_ids := v_ids || ARRAY(SELECT c.user_id FROM public.chat_people c WHERE c.chat_id = substr(p_unit_key, 6)::UUID);
    END IF;
    INSERT INTO private.meetings (code, title, created_by, planned, starts_at, minutes, repeats, everyone, lobby)
    VALUES (private.new_meeting_code(), v_title, auth.uid(), p_starts_at IS NOT NULL, COALESCE(p_starts_at, now()), COALESCE(p_minutes, 60),
      CASE WHEN p_starts_at IS NULL THEN 'none' ELSE COALESCE(p_repeats, 'none') END, COALESCE(p_everyone, false), COALESCE(p_lobby, true)) RETURNING * INTO v_meeting;
    INSERT INTO private.meeting_people (meeting_id, user_id, host, invited) VALUES (v_meeting.id, auth.uid(), true, true);
  ELSE
    v_meeting := private.hosted_meeting(p_id);
    IF v_meeting.ended_at IS NOT NULL OR NOT v_meeting.planned OR p_starts_at IS NULL THEN
      RAISE EXCEPTION 'This meeting can no longer be changed' USING ERRCODE = '22023';
    END IF;
    UPDATE private.meetings m SET title = v_title, starts_at = p_starts_at, minutes = COALESCE(p_minutes, m.minutes), repeats = COALESCE(p_repeats, 'none'),
      everyone = COALESCE(p_everyone, false), lobby = COALESCE(p_lobby, true) WHERE m.id = p_id RETURNING * INTO v_meeting;
    UPDATE private.meeting_people p SET invited = false WHERE p.meeting_id = p_id AND NOT p.host AND p.user_id <> ALL (v_ids);
  END IF;
  WITH put AS (
    INSERT INTO private.meeting_people (meeting_id, user_id, invited)
    SELECT v_meeting.id, r, true FROM private.reachable_people(v_ids) r WHERE r <> auth.uid()
    ON CONFLICT (meeting_id, user_id) DO UPDATE SET invited = true, barred = false
      WHERE NOT private.meeting_people.invited
    RETURNING user_id
  ) SELECT array_agg(put.user_id) INTO v_new FROM put;
  IF v_meeting.planned AND (v_new IS NOT NULL OR (p_id IS NULL AND v_meeting.everyone)) THEN
    PERFORM private.push_meeting(v_meeting.id, 'invited', CASE WHEN v_meeting.everyone THEN NULL ELSE v_new END);
  END IF;
  IF p_id IS NULL AND p_unit_key LIKE 'chat:%' AND private.can_use_chat_unit(p_unit_key) THEN
    PERFORM private.chat_event(substr(p_unit_key, 6)::UUID, 'started the meeting "' || v_title || '" (' || v_meeting.code || ')');
  END IF;
  RETURN private.meeting_card(v_meeting);
END;
$$;
REVOKE ALL ON FUNCTION public.save_meeting(UUID, TEXT, TIMESTAMPTZ, INTEGER, TEXT, BOOLEAN, BOOLEAN, UUID[], TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_meeting(UUID, TEXT, TIMESTAMPTZ, INTEGER, TEXT, BOOLEAN, BOOLEAN, UUID[], TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.my_meetings()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object('can_start', private.can_start_chat(), 'meetings', COALESCE((
    SELECT jsonb_agg(private.meeting_card(m) ORDER BY m.starts_at) FROM (
      SELECT m.* FROM private.meetings m
      WHERE private.in_company() AND NOT m.canceled AND (m.ended_at IS NULL OR m.ended_at > now() - interval '7 days')
        AND (m.everyone OR m.id IN (SELECT p.meeting_id FROM private.meeting_people p WHERE p.user_id = (SELECT auth.uid()) AND (p.host OR p.invited OR p.state = 'in')))
      ORDER BY m.ended_at IS NULL DESC, m.starts_at DESC LIMIT 100) m), '[]'::JSONB));
$$;
REVOKE ALL ON FUNCTION public.my_meetings() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_meetings() TO authenticated;

-- Who is invited, for the hosts who change the plan.
CREATE OR REPLACE FUNCTION public.meeting_guests(p_meeting UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.hosted_meeting(p_meeting);
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', f.id, 'name', COALESCE(NULLIF(trim(f.full_name), ''), 'Member'), 'title', COALESCE(NULLIF(trim(f.position_title), ''), 'Member'), 'avatar_url', f.avatar_url) ORDER BY lower(f.full_name))
    FROM private.meeting_people p JOIN public.profiles f ON f.id = p.user_id WHERE p.meeting_id = p_meeting AND p.invited AND p.user_id <> auth.uid()), '[]'::JSONB);
END;
$$;
REVOKE ALL ON FUNCTION public.meeting_guests(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.meeting_guests(UUID) TO authenticated;

-- What the page before the door shows. `entry`: in, ask, early, locked or ended.
CREATE OR REPLACE FUNCTION public.find_meeting(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_meeting private.meetings;
  v_invited BOOLEAN;
  v_host BOOLEAN;
BEGIN
  IF NOT private.in_company() THEN
    RAISE EXCEPTION 'Sign the Code of Conduct first' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_meeting FROM private.meetings m WHERE m.code = lower(trim(p_code));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'There is no meeting with this link' USING ERRCODE = 'P0002';
  END IF;
  v_invited := private.meeting_invites(v_meeting.id, auth.uid());
  v_host := EXISTS (SELECT 1 FROM private.meeting_people p WHERE p.meeting_id = v_meeting.id AND p.user_id = auth.uid() AND p.host);
  RETURN private.meeting_card(v_meeting) || CASE WHEN v_invited THEN '{}'::JSONB ELSE '{"here": []}'::JSONB END
    || jsonb_build_object('entry', CASE
      WHEN v_meeting.ended_at IS NOT NULL THEN 'ended'
      WHEN v_host THEN 'in'
      WHEN v_meeting.begun_at IS NULL AND v_meeting.starts_at > now() + interval '15 minutes' THEN 'early'
      WHEN v_meeting.locked THEN 'locked'
      WHEN v_invited OR NOT v_meeting.lobby THEN 'in' ELSE 'ask' END);
END;
$$;
REVOKE ALL ON FUNCTION public.find_meeting(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_meeting(TEXT) TO authenticated;

-- In the meeting ------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.meeting_state(p_meeting UUID, p_device UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_meeting private.meetings;
  v_me private.meeting_people;
BEGIN
  -- Rows and counter are read together: a change meanwhile waits for this answer.
  SELECT * INTO v_meeting FROM private.meetings m WHERE m.id = p_meeting FOR SHARE;
  SELECT * INTO v_me FROM private.meeting_people p WHERE p.meeting_id = p_meeting AND p.user_id = auth.uid();
  IF v_me.user_id IS NULL THEN
    RAISE EXCEPTION 'You are not in this meeting' USING ERRCODE = '42501';
  END IF;
  IF v_me.state <> 'in' OR v_me.device IS DISTINCT FROM p_device THEN
    RETURN jsonb_build_object('id', p_meeting, 'state', CASE WHEN v_me.device = p_device OR v_me.state = 'removed' THEN v_me.state ELSE 'away' END, 'ended', v_meeting.ended_at IS NOT NULL);
  END IF;
  RETURN jsonb_build_object('id', p_meeting, 'state', 'in', 'ended', false, 'code', v_meeting.code, 'title', v_meeting.title, 'rev', v_meeting.rev, 'begun_at', v_meeting.begun_at,
    'rules', private.meeting_rules(v_meeting), 'key', private.meeting_key_for(p_meeting, auth.uid()),
    'people', (SELECT jsonb_agg(private.meeting_person(p) ORDER BY p.joined_at) FROM private.meeting_people p
      WHERE p.meeting_id = p_meeting AND (p.state = 'in' OR (v_me.host AND p.state = 'waiting'))));
END;
$$;
REVOKE ALL ON FUNCTION public.meeting_state(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.meeting_state(UUID, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.enter_meeting(p_meeting UUID, p_device UUID, p_mic BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_meeting private.meetings;
  v_me private.meeting_people;
  v_other UUID;
  v_state TEXT;
BEGIN
  IF NOT private.in_company() THEN
    RAISE EXCEPTION 'Sign the Code of Conduct first' USING ERRCODE = '42501';
  END IF;
  IF private.my_chat_identity_id() IS NULL THEN
    RAISE EXCEPTION 'Open your chats on this device first' USING ERRCODE = '42501';
  END IF;
  FOR v_other IN SELECT p.meeting_id FROM private.meeting_people p WHERE p.user_id = auth.uid() AND p.state IN ('in', 'waiting') AND p.meeting_id <> p_meeting LOOP
    PERFORM private.take_out(v_other, auth.uid(), 'away');
  END LOOP;
  SELECT * INTO v_meeting FROM private.meetings m WHERE m.id = p_meeting FOR UPDATE;
  IF v_meeting.id IS NULL OR v_meeting.ended_at IS NOT NULL THEN
    RAISE EXCEPTION 'This meeting has ended' USING ERRCODE = 'MT001';
  END IF;
  SELECT * INTO v_me FROM private.meeting_people p WHERE p.meeting_id = p_meeting AND p.user_id = auth.uid();
  IF COALESCE(v_me.host, false) THEN
    v_state := 'in';
  ELSIF v_meeting.begun_at IS NULL AND v_meeting.starts_at > now() + interval '15 minutes' THEN
    RAISE EXCEPTION 'The meeting opens 15 minutes before its time' USING ERRCODE = 'MT002';
  ELSIF v_meeting.locked AND COALESCE(v_me.state, '') <> 'in' THEN
    RAISE EXCEPTION 'The host has locked the meeting' USING ERRCODE = 'MT003';
  ELSE
    v_state := CASE WHEN COALESCE(v_me.state, '') = 'in' OR private.meeting_invites(p_meeting, auth.uid()) OR (NOT v_meeting.lobby AND NOT COALESCE(v_me.barred, false)) THEN 'in' ELSE 'waiting' END;
  END IF;
  IF v_state = 'in' AND (SELECT count(*) FROM private.meeting_people p WHERE p.meeting_id = p_meeting AND p.state = 'in' AND p.user_id <> auth.uid()) >= 60 THEN
    RAISE EXCEPTION 'The meeting is full: 60 people fit' USING ERRCODE = '54000';
  END IF;
  INSERT INTO private.meeting_people (meeting_id, user_id, state, device, joined_at, seen_at, mic)
  VALUES (p_meeting, auth.uid(), v_state, p_device, clock_timestamp(), now(), COALESCE(p_mic, false))
  ON CONFLICT (meeting_id, user_id) DO UPDATE SET state = EXCLUDED.state, device = EXCLUDED.device, joined_at = EXCLUDED.joined_at, seen_at = EXCLUDED.seen_at, mic = EXCLUDED.mic,
    hand_at = NULL, mic_v = NULL, cam_v = NULL, screen_v = NULL, mic_session = NULL, cam_session = NULL, screen_session = NULL, recv_session = NULL;
  IF v_state = 'in' THEN
    UPDATE private.meetings m SET begun_at = COALESCE(m.begun_at, now()), empty_since = NULL WHERE m.id = p_meeting;
    IF v_meeting.begun_at IS NULL THEN
      PERFORM private.push_meeting(p_meeting, 'started');
      -- Pages that are open show it at once.
      PERFORM private.tell_person(u::UUID, jsonb_build_object('begun', jsonb_build_object('code', n ->> 'code', 'title', n ->> 'title', 'by', n ->> 'by')))
      FROM (SELECT public.meeting_notice(p_meeting, 'started') AS n OFFSET 0) x, jsonb_array_elements_text(n -> 'user_ids') u WHERE u::UUID <> auth.uid();
    END IF;
  END IF;
  PERFORM private.tell_about(p_meeting, auth.uid());
  RETURN public.meeting_state(p_meeting, p_device);
END;
$$;
REVOKE ALL ON FUNCTION public.enter_meeting(UUID, UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enter_meeting(UUID, UUID, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION private.take_out(p_meeting UUID, p_user UUID, p_state TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM 1 FROM private.meetings m WHERE m.id = p_meeting FOR UPDATE;
  UPDATE private.meeting_people p SET state = p_state, device = NULL, mic = false, hand_at = NULL, mic_v = NULL, cam_v = NULL, screen_v = NULL,
    mic_session = NULL, cam_session = NULL, screen_session = NULL, recv_session = NULL
  WHERE p.meeting_id = p_meeting AND p.user_id = p_user AND p.state IN ('in', 'waiting');
  IF FOUND THEN
    PERFORM private.tell_about(p_meeting, p_user);
    PERFORM private.settle_meeting(p_meeting);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION private.take_out(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.leave_meeting(p_meeting UUID, p_device UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM private.meeting_people p WHERE p.meeting_id = p_meeting AND p.user_id = auth.uid() AND p.device = p_device) THEN
    PERFORM private.take_out(p_meeting, auth.uid(), 'away');
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.leave_meeting(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_meeting(UUID, UUID) TO authenticated;

-- "I am still here." The answer is small; the page asks for the rest only when the counter moved on.
CREATE OR REPLACE FUNCTION public.meeting_beat(p_meeting UUID, p_device UUID, p_after BIGINT DEFAULT 0)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_state TEXT;
BEGIN
  UPDATE private.meeting_people p SET seen_at = now() WHERE p.meeting_id = p_meeting AND p.user_id = auth.uid() AND p.device = p_device AND p.state IN ('in', 'waiting') RETURNING p.state INTO v_state;
  IF v_state IS DISTINCT FROM 'in' THEN
    RETURN public.meeting_state(p_meeting, p_device);
  END IF;
  RETURN jsonb_build_object('state', 'in', 'rev', (SELECT m.rev FROM private.meetings m WHERE m.id = p_meeting),
    'notes', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', n.id, 'note_id', n.note_id, 'from_user', n.from_user, 'body', n.body, 'at', n.at) ORDER BY n.id)
      FROM private.meeting_notes n JOIN private.meeting_people me ON me.meeting_id = n.meeting_id AND me.user_id = auth.uid()
      WHERE n.meeting_id = p_meeting AND n.id > p_after AND n.at >= me.joined_at), '[]'::JSONB));
END;
$$;
REVOKE ALL ON FUNCTION public.meeting_beat(UUID, UUID, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.meeting_beat(UUID, UUID, BIGINT) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_meeting_self(p_meeting UUID, p_device UUID, p_mic BOOLEAN DEFAULT NULL, p_hand BOOLEAN DEFAULT NULL, p_stop TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.check_in_meeting(p_meeting, p_device);
  UPDATE private.meeting_people p SET mic = COALESCE(p_mic, p.mic),
    hand_at = CASE WHEN p_hand IS NULL THEN p.hand_at WHEN p_hand THEN COALESCE(p.hand_at, now()) END,
    cam_v = CASE WHEN p_stop = 'cam' THEN NULL ELSE p.cam_v END, cam_session = CASE WHEN p_stop = 'cam' THEN NULL ELSE p.cam_session END,
    screen_v = CASE WHEN p_stop = 'screen' THEN NULL ELSE p.screen_v END, screen_session = CASE WHEN p_stop = 'screen' THEN NULL ELSE p.screen_session END
  WHERE p.meeting_id = p_meeting AND p.user_id = auth.uid();
  PERFORM private.tell_about(p_meeting, auth.uid());
END;
$$;
REVOKE ALL ON FUNCTION public.set_meeting_self(UUID, UUID, BOOLEAN, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_meeting_self(UUID, UUID, BOOLEAN, BOOLEAN, TEXT) TO authenticated;

-- A new key, taken only when it follows the present one and is for exactly the pages that are in.
CREATE OR REPLACE FUNCTION public.put_meeting_key(p_meeting UUID, p_device UUID, p_id UUID, p_after UUID, p_proof TEXT, p_signature TEXT, p_parts JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_have private.meeting_keys;
BEGIN
  PERFORM 1 FROM private.meetings m WHERE m.id = p_meeting FOR UPDATE;
  PERFORM private.check_in_meeting(p_meeting, p_device);
  SELECT * INTO v_have FROM private.meeting_keys k WHERE k.meeting_id = p_meeting;
  IF v_have.id IS DISTINCT FROM p_after
     OR EXISTS (SELECT 1 FROM private.meeting_people p WHERE p.meeting_id = p_meeting AND p.state = 'in' AND (p_parts -> p.user_id::TEXT ->> 'device') IS DISTINCT FROM p.device::TEXT)
     OR (SELECT count(*) FROM jsonb_object_keys(p_parts)) <> (SELECT count(*) FROM private.meeting_people p WHERE p.meeting_id = p_meeting AND p.state = 'in')
     OR EXISTS (SELECT 1 FROM jsonb_each(p_parts) x WHERE char_length(x.value ->> 'sealed') IS DISTINCT FROM 1576) THEN
    RETURN false;
  END IF;
  INSERT INTO private.meeting_keys (meeting_id, id, seq, made_by, proof, signature, parts)
  VALUES (p_meeting, p_id, COALESCE(v_have.seq, 0) + 1, private.my_chat_identity_id(), p_proof, p_signature, p_parts)
  ON CONFLICT (meeting_id) DO UPDATE SET id = EXCLUDED.id, seq = EXCLUDED.seq, made_by = EXCLUDED.made_by, proof = EXCLUDED.proof, signature = EXCLUDED.signature, parts = EXCLUDED.parts;
  UPDATE private.meetings m SET rev = m.rev + 1 WHERE m.id = p_meeting;
  PERFORM private.tell_person(p.user_id, jsonb_build_object('meet', p_meeting, 'rev', m.rev, 'key', private.meeting_key_for(p_meeting, p.user_id)))
  FROM private.meeting_people p JOIN private.meetings m ON m.id = p.meeting_id WHERE p.meeting_id = p_meeting AND p.state = 'in';
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.put_meeting_key(UUID, UUID, UUID, UUID, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.put_meeting_key(UUID, UUID, UUID, UUID, TEXT, TEXT, JSONB) TO authenticated;

-- A locked line in the chat of the meeting, or (not kept) a locked reaction.
CREATE OR REPLACE FUNCTION public.say_in_meeting(p_meeting UUID, p_device UUID, p_note_id UUID, p_body TEXT, p_keep BOOLEAN DEFAULT true)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id BIGINT;
  v_note JSONB;
BEGIN
  PERFORM private.check_in_meeting(p_meeting, p_device);
  IF p_body NOT LIKE 'e1.%' OR char_length(p_body) > 20000 THEN
    RAISE EXCEPTION 'Only locked messages' USING ERRCODE = '22023';
  END IF;
  IF p_keep THEN
    IF (SELECT count(*) FROM private.meeting_notes n WHERE n.meeting_id = p_meeting AND n.from_user = auth.uid() AND n.at > now() - interval '1 minute') >= 60 THEN
      RAISE EXCEPTION 'Very many messages in a minute. Wait a moment' USING ERRCODE = '54000';
    END IF;
    INSERT INTO private.meeting_notes (meeting_id, note_id, from_user, body) VALUES (p_meeting, p_note_id, auth.uid(), p_body) RETURNING id INTO v_id;
  END IF;
  v_note := jsonb_build_object('meet', p_meeting, 'note', jsonb_build_object('id', v_id, 'note_id', p_note_id, 'from_user', auth.uid(), 'body', p_body, 'at', now()));
  PERFORM private.tell_person(p.user_id, v_note) FROM private.meeting_people p WHERE p.meeting_id = p_meeting AND p.state = 'in' AND p.user_id <> auth.uid();
END;
$$;
REVOKE ALL ON FUNCTION public.say_in_meeting(UUID, UUID, UUID, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.say_in_meeting(UUID, UUID, UUID, TEXT, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.host_meeting(p_meeting UUID, p_action TEXT, p_user UUID DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_meeting private.meetings := private.hosted_meeting(p_meeting);
  v_one UUID;
BEGIN
  IF p_action IN ('admit', 'admit_all') THEN
    FOR v_one IN SELECT p.user_id FROM private.meeting_people p WHERE p.meeting_id = p_meeting AND p.state = 'waiting' AND (p_action = 'admit_all' OR p.user_id = p_user) ORDER BY p.joined_at LOOP
      IF (SELECT count(*) FROM private.meeting_people p WHERE p.meeting_id = p_meeting AND p.state = 'in') >= 60 THEN
        RAISE EXCEPTION 'The meeting is full: 60 people fit' USING ERRCODE = '54000';
      END IF;
      UPDATE private.meeting_people p SET state = 'in', invited = true, barred = false, joined_at = clock_timestamp() WHERE p.meeting_id = p_meeting AND p.user_id = v_one;
      PERFORM private.tell_about(p_meeting, v_one);
      PERFORM private.tell_person(v_one, jsonb_build_object('meet', p_meeting, 'look', true));
    END LOOP;
  ELSIF p_action IN ('refuse', 'remove') THEN
    IF EXISTS (SELECT 1 FROM private.meeting_people p WHERE p.meeting_id = p_meeting AND p.user_id = p_user AND (p.user_id = v_meeting.created_by OR p.user_id = auth.uid())) THEN
      RAISE EXCEPTION 'The person who made the meeting stays' USING ERRCODE = '42501';
    END IF;
    UPDATE private.meeting_people p SET host = false, invited = false, barred = true WHERE p.meeting_id = p_meeting AND p.user_id = p_user;
    PERFORM private.take_out(p_meeting, p_user, 'removed');
    PERFORM private.tell_person(p_user, jsonb_build_object('meet', p_meeting, 'look', true));
  ELSIF p_action IN ('mute', 'mute_all') THEN
    -- The page switches its own microphone off; nobody can be switched on from outside.
    PERFORM private.tell_person(p.user_id, jsonb_build_object('meet', p_meeting, 'mute', true)) FROM private.meeting_people p
    WHERE p.meeting_id = p_meeting AND p.state = 'in' AND p.mic AND p.user_id <> auth.uid() AND (p_action = 'mute_all' OR p.user_id = p_user);
  ELSIF p_action = 'stop_screen' THEN
    PERFORM private.tell_person(p_user, jsonb_build_object('meet', p_meeting, 'stop_screen', true));
  ELSIF p_action = 'lower_hand' THEN
    UPDATE private.meeting_people p SET hand_at = NULL WHERE p.meeting_id = p_meeting AND p.user_id = p_user;
    PERFORM private.tell_about(p_meeting, p_user);
  ELSIF p_action IN ('host', 'unhost') THEN
    IF p_user = v_meeting.created_by THEN
      RAISE EXCEPTION 'The person who made the meeting stays its host' USING ERRCODE = '42501';
    END IF;
    UPDATE private.meeting_people p SET host = (p_action = 'host'), invited = true WHERE p.meeting_id = p_meeting AND p.user_id = p_user AND p.state = 'in';
    PERFORM private.tell_about(p_meeting, p_user);
  ELSIF p_action IN ('lock', 'unlock', 'lobby', 'no_lobby', 'members_share', 'hosts_share') THEN
    UPDATE private.meetings m SET locked = CASE p_action WHEN 'lock' THEN true WHEN 'unlock' THEN false ELSE m.locked END,
      lobby = CASE p_action WHEN 'lobby' THEN true WHEN 'no_lobby' THEN false ELSE m.lobby END,
      members_share = CASE p_action WHEN 'members_share' THEN true WHEN 'hosts_share' THEN false ELSE m.members_share END
    WHERE m.id = p_meeting RETURNING * INTO v_meeting;
    PERFORM private.tell_meeting(p_meeting, jsonb_build_object('rules', private.meeting_rules(v_meeting)));
  ELSIF p_action = 'end' THEN
    PERFORM private.tell_person(p.user_id, jsonb_build_object('meet', p_meeting, 'look', true)) FROM private.meeting_people p WHERE p.meeting_id = p_meeting AND p.state = 'waiting';
    PERFORM private.close_meeting(p_meeting);
  ELSIF p_action = 'cancel' THEN
    UPDATE private.meetings m SET canceled = true WHERE m.id = p_meeting;
    PERFORM private.close_meeting(p_meeting);
  ELSE
    RAISE EXCEPTION 'Unknown action' USING ERRCODE = '22023';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.host_meeting(UUID, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.host_meeting(UUID, TEXT, UUID) TO authenticated;

-- For the edge function `meetings` ------------------------------------------------------------------

-- Asked in the name of the caller: what this page may send and take.
CREATE OR REPLACE FUNCTION public.meeting_media(p_meeting UUID, p_device UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.check_in_meeting(p_meeting, p_device);
  RETURN (SELECT jsonb_build_object('user', me.user_id, 'recv', me.recv_session, 'may_share', me.host OR m.members_share,
      'people', COALESCE((SELECT jsonb_object_agg(p.device, jsonb_build_object('mic', p.mic_session, 'cam', p.cam_session, 'screen', p.screen_session))
        FROM private.meeting_people p WHERE p.meeting_id = p_meeting AND p.state = 'in' AND p.user_id <> me.user_id), '{}'::JSONB))
    FROM private.meeting_people me JOIN private.meetings m ON m.id = me.meeting_id WHERE me.meeting_id = p_meeting AND me.user_id = auth.uid());
END;
$$;
REVOKE ALL ON FUNCTION public.meeting_media(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.meeting_media(UUID, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_meeting_media(p_meeting UUID, p_user UUID, p_device UUID, p_kind TEXT, p_session TEXT, p_sound BOOLEAN DEFAULT false)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE private.meeting_people p SET media_count = p.media_count + 1,
    recv_session = CASE WHEN p_kind = 'recv' THEN p_session ELSE p.recv_session END,
    mic_session = CASE WHEN p_kind = 'mic' THEN p_session ELSE p.mic_session END, mic_v = CASE WHEN p_kind = 'mic' THEN p.media_count + 1 ELSE p.mic_v END,
    cam_session = CASE WHEN p_kind = 'cam' THEN p_session ELSE p.cam_session END, cam_v = CASE WHEN p_kind = 'cam' THEN p.media_count + 1 ELSE p.cam_v END,
    screen_session = CASE WHEN p_kind = 'screen' THEN p_session ELSE p.screen_session END, screen_v = CASE WHEN p_kind = 'screen' THEN p.media_count + 1 ELSE p.screen_v END,
    screen_sound = CASE WHEN p_kind = 'screen' THEN p_sound ELSE p.screen_sound END
  WHERE p.meeting_id = p_meeting AND p.user_id = p_user AND p.device = p_device AND p.state = 'in' RETURNING p.media_count INTO v_count;
  IF v_count IS NOT NULL AND p_kind <> 'recv' THEN
    PERFORM private.tell_about(p_meeting, p_user);
  END IF;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.set_meeting_media(UUID, UUID, UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_meeting_media(UUID, UUID, UUID, TEXT, TEXT, BOOLEAN) TO service_role;

SELECT cron.unschedule('meetings-tick') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'meetings-tick');
SELECT cron.schedule('meetings-tick', '* * * * *', 'SELECT private.meetings_tick();');
