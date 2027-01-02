-- Everything that reaches other people's screens has a limit per person and minute (docs/decisions/0080).
-- Typing signs, reactions in a meeting, switches of a meeting or a call, messages and marks go to everybody in the
-- room: one page that sends without end would keep all of them busy, and messages stay in the database for good.
SET lock_timeout = '3s';

-- What one person did in the last minute. Nothing of it is worth a place in the log of changes or in a backup.
-- Every turn is a row of its own, so two things a person does at once never wait for each other.
CREATE UNLOGGED TABLE IF NOT EXISTS private.member_turns (
  user_id UUID NOT NULL,
  what TEXT NOT NULL,
  at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS member_turns_who_idx ON private.member_turns (user_id, what, at);
REVOKE ALL ON private.member_turns FROM PUBLIC, anon, authenticated;
ALTER TABLE private.member_turns ENABLE ROW LEVEL SECURITY;

-- Takes one of the p_most turns of this minute; false when there is none left. Scheduled jobs and the server have no limit.
CREATE OR REPLACE FUNCTION private.take_turn(p_what TEXT, p_most INTEGER)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_since TIMESTAMPTZ := clock_timestamp() - interval '1 minute';
BEGIN
  IF v_uid IS NULL THEN
    RETURN true;
  END IF;
  DELETE FROM private.member_turns d WHERE d.ctid = ANY (ARRAY(
    SELECT t.ctid FROM private.member_turns t WHERE t.user_id = v_uid AND t.what = p_what AND t.at < v_since LIMIT 500 FOR UPDATE SKIP LOCKED));
  IF (SELECT count(*) FROM private.member_turns t WHERE t.user_id = v_uid AND t.what = p_what AND t.at >= v_since) >= p_most THEN
    RETURN false;
  END IF;
  INSERT INTO private.member_turns (user_id, what, at) VALUES (v_uid, p_what, clock_timestamp());
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION private.take_turn(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;

-- For a table: what it counts and how many a minute are the arguments of the trigger.
CREATE OR REPLACE FUNCTION private.needs_turn()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.take_turn(TG_ARGV[0], TG_ARGV[1]::INTEGER) THEN
    RAISE EXCEPTION 'Very many % in a minute. Wait a moment.', TG_ARGV[0] USING ERRCODE = '54000';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.needs_turn() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER trg_unit_chat_messages_a_turn BEFORE INSERT ON public.unit_chat_messages
  FOR EACH ROW EXECUTE FUNCTION private.needs_turn('messages', '120');
-- Once per statement: deleting a message also changes every answer to it.
CREATE OR REPLACE TRIGGER trg_unit_chat_messages_change_turn BEFORE UPDATE ON public.unit_chat_messages
  FOR EACH STATEMENT EXECUTE FUNCTION private.needs_turn('changes', '120');
CREATE OR REPLACE TRIGGER trg_chat_marks_a_turn AFTER INSERT OR UPDATE ON public.chat_marks
  FOR EACH ROW EXECUTE FUNCTION private.needs_turn('reactions and votes', '120');
-- One page makes the key whenever somebody comes or goes; 60 people may come at once.
CREATE OR REPLACE TRIGGER trg_meeting_keys_a_turn AFTER INSERT OR UPDATE ON private.meeting_keys
  FOR EACH ROW EXECUTE FUNCTION private.needs_turn('keys of a meeting', '240');

-- The signs below are dropped without a word: the pages ask by themselves every few seconds.
CREATE OR REPLACE FUNCTION public.chat_typing(p_unit_key TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_people UUID[];
BEGIN
  IF NOT private.can_use_chat_unit(p_unit_key) OR NOT private.take_turn('typing', 60) THEN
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

CREATE OR REPLACE FUNCTION private.nudge_call(p_call UUID, p_except UUID DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.take_turn('call', 120) THEN
    RETURN;
  END IF;
  PERFORM realtime.send(jsonb_build_object('call', p_call), 'call', 'calls:' || p.user_id, true)
  FROM private.call_people p WHERE p.call_id = p_call AND p.user_id IS DISTINCT FROM p_except;
EXCEPTION WHEN OTHERS THEN
  NULL; -- the pages also ask by themselves
END;
$$;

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
  -- The number has grown all the same: a page that was not told sees it at its next beat and reads the meeting again.
  IF NOT private.take_turn('meeting', 180) THEN
    RETURN;
  END IF;
  PERFORM private.tell_person(p.user_id, jsonb_build_object('meet', p_meeting, 'rev', v_rev) || CASE WHEN p_waiting AND NOT p.host THEN '{}'::JSONB ELSE p_change END)
  FROM private.meeting_people p WHERE p.meeting_id = p_meeting AND p.state = 'in';
END;
$$;

-- What only a host may do, such as muting everybody, takes a turn once it is allowed.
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
  IF NOT private.take_turn('host', 120) THEN
    RAISE EXCEPTION 'Very many changes in a minute. Wait a moment.' USING ERRCODE = '54000';
  END IF;
  RETURN v_meeting;
END;
$$;

-- As before; a reaction, which is not kept and so was not counted, takes a turn now.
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
  IF NOT private.take_turn(CASE WHEN p_keep THEN 'meeting message' ELSE 'meeting reaction' END, 60) THEN
    RAISE EXCEPTION 'Very many messages in a minute. Wait a moment' USING ERRCODE = '54000';
  END IF;
  IF p_keep THEN
    INSERT INTO private.meeting_notes (meeting_id, note_id, from_user, body) VALUES (p_meeting, p_note_id, auth.uid(), p_body) RETURNING id INTO v_id;
  END IF;
  v_note := jsonb_build_object('meet', p_meeting, 'note', jsonb_build_object('id', v_id, 'note_id', p_note_id, 'from_user', auth.uid(), 'body', p_body, 'at', now()));
  PERFORM private.tell_person(p.user_id, v_note) FROM private.meeting_people p WHERE p.meeting_id = p_meeting AND p.state = 'in' AND p.user_id <> auth.uid();
END;
$$;

RESET lock_timeout;
