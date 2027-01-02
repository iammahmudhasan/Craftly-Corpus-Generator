-- SQL checks of the limits per person and minute (docs/decisions/0080), on local staging. Rolled back.
BEGIN;
CREATE FUNCTION pg_temp.be(p UUID) RETURNS VOID LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', CASE WHEN p IS NULL THEN '' ELSE
    jsonb_build_object('sub', p, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::TEXT END, true) $$;
/** Runs it p_times as a signed-in browser: how often it worked, and the refusals with their number. */
CREATE FUNCTION pg_temp.repeat(p_sql TEXT, p_times INTEGER) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE v_good INTEGER := 0; v_bad JSONB := '{}';
BEGIN
  FOR i IN 1..p_times LOOP
    BEGIN
      SET LOCAL ROLE authenticated;
      EXECUTE replace(p_sql, '$n', i::TEXT);
      RESET ROLE;
      v_good := v_good + 1;
    EXCEPTION WHEN OTHERS THEN
      v_bad := v_bad || jsonb_build_object(SQLSTATE, COALESCE((v_bad ->> SQLSTATE)::INTEGER, 0) + 1);
    END;
  END LOOP;
  RETURN v_good || ' ' || v_bad;
END $$;
/** A minute goes by. */
CREATE FUNCTION pg_temp.later() RETURNS VOID LANGUAGE sql AS $$ UPDATE private.member_turns SET at = at - interval '61 seconds' $$;
CREATE FUNCTION pg_temp.sent(p_event TEXT) RETURNS BIGINT LANGUAGE sql AS $$ SELECT count(*) FROM realtime.messages WHERE event = p_event $$;

DO $$
DECLARE
  v_boss UUID := gen_random_uuid(); v_pal UUID := gen_random_uuid(); v_device UUID := gen_random_uuid(); v_other UUID := gen_random_uuid();
  v_epoch UUID := gen_random_uuid(); v_room TEXT; v_meeting UUID; v_call UUID; v_message UUID := gen_random_uuid(); v_body TEXT; v_got TEXT; v_was BIGINT; v_rev BIGINT;
BEGIN
  INSERT INTO auth.users(id, email, email_confirmed_at) SELECT u, u || '@example.org', now() FROM unnest(ARRAY[v_boss, v_pal]) u;
  INSERT INTO public.profiles(id, email) SELECT u, u || '@example.org' FROM unnest(ARRAY[v_boss, v_pal]) u ON CONFLICT DO NOTHING;
  INSERT INTO public.org_members(user_id, position_key) VALUES (v_boss, 'chairman'), (v_pal, 'marketing_member') ON CONFLICT (user_id) DO UPDATE SET position_key = EXCLUDED.position_key;
  PERFORM pg_temp.be(v_pal); PERFORM public.register_chat_identity(gen_random_uuid(), repeat('k', 4268));
  PERFORM pg_temp.be(v_boss); PERFORM public.register_chat_identity(gen_random_uuid(), repeat('k', 4268));
  v_room := public.start_direct_chat(v_pal);
  v_body := 'e1.' || v_epoch || '.' || repeat('x', 40);
  INSERT INTO public.chat_epochs(id, unit_key, seq, made_by, proof, signature) VALUES (v_epoch, v_room, 1, private.my_chat_identity_id(), repeat('p', 44), repeat('s', 4500));
  v_meeting := (public.save_meeting(NULL, 'Probe', NULL, 30, 'none', false, true, ARRAY[v_pal]) ->> 'id')::UUID;
  PERFORM public.enter_meeting(v_meeting, v_device, false);
  PERFORM pg_temp.be(v_pal); PERFORM public.enter_meeting(v_meeting, v_other, false); PERFORM pg_temp.be(v_boss);
  PERFORM pg_temp.later();

  -- Messages: 120 a minute, then a refusal that says why; a minute later they go again. The other person has turns of their own.
  v_got := pg_temp.repeat(format('INSERT INTO public.unit_chat_messages(unit_key, body) VALUES (%L, %L)', v_room, v_body), 130);
  ASSERT v_got = '120 {"54000": 10}', 'messages: ' || v_got;
  ASSERT (SELECT count(*) FROM public.unit_chat_messages WHERE unit_key = v_room) = 120;
  PERFORM pg_temp.be(v_pal);
  v_got := pg_temp.repeat(format('INSERT INTO public.unit_chat_messages(unit_key, body) VALUES (%L, %L)', v_room, v_body), 1);
  ASSERT v_got = '1 {}', 'the other person: ' || v_got;
  PERFORM pg_temp.be(v_boss);
  PERFORM pg_temp.later();
  v_got := pg_temp.repeat(format('INSERT INTO public.unit_chat_messages(id, unit_key, body) VALUES (%L, %L, %L)', v_message, v_room, v_body), 1);
  ASSERT v_got = '1 {}', 'a minute later: ' || v_got;
  ASSERT (SELECT count(*) FROM private.member_turns WHERE user_id = v_boss AND what = 'messages') = 1, 'old turns are cleared away';

  -- Marks, and changes of messages; deleting one message with many answers is one change.
  v_got := pg_temp.repeat(format('SELECT public.set_chat_mark(%L, ''react'', gen_random_uuid(), %L)', v_message, v_body), 125);
  ASSERT v_got = '120 {"54000": 5}', 'marks: ' || v_got;
  v_got := pg_temp.repeat(format('SELECT public.bump_unit_chat_message(%L)', v_message), 125);
  ASSERT v_got = '120 {"54000": 5}', 'bumps: ' || v_got;
  PERFORM pg_temp.later();
  ALTER TABLE public.unit_chat_messages DISABLE TRIGGER USER;
  INSERT INTO public.unit_chat_messages(unit_key, sender_id, body, reply_to_id) SELECT v_room, v_pal, v_body, v_message FROM generate_series(1, 200);
  ALTER TABLE public.unit_chat_messages ENABLE TRIGGER USER;
  v_got := pg_temp.repeat(format('SELECT public.delete_chat_message(%L)', v_message), 1);
  ASSERT v_got = '1 {}', 'a message with 200 answers is deleted: ' || v_got;

  -- Typing: what is too much is dropped without an error.
  v_was := pg_temp.sent('typing');
  v_got := pg_temp.repeat(format('SELECT public.chat_typing(%L)', v_room), 100);
  ASSERT v_got = '100 {}' AND pg_temp.sent('typing') - v_was = 60, format('typing: %s, %s sent', v_got, pg_temp.sent('typing') - v_was);

  -- Meetings: reactions are counted now, kept lines as before, in turns of their own.
  v_got := pg_temp.repeat(format('SELECT public.say_in_meeting(%L, %L, gen_random_uuid(), %L, false)', v_meeting, v_device, v_body), 70);
  ASSERT v_got = '60 {"54000": 10}', 'reactions: ' || v_got;
  v_got := pg_temp.repeat(format('SELECT public.say_in_meeting(%L, %L, gen_random_uuid(), %L)', v_meeting, v_device, v_body), 70);
  ASSERT v_got = '60 {"54000": 10}', 'lines: ' || v_got;
  ASSERT (SELECT count(*) FROM private.meeting_notes WHERE meeting_id = v_meeting) = 60;

  -- A switch in the meeting always counts; only telling the others about it stops, and the number of the meeting shows that there is news.
  PERFORM pg_temp.later();
  SELECT rev INTO v_rev FROM private.meetings WHERE id = v_meeting;
  v_was := (SELECT count(*) FROM realtime.messages WHERE payload ? 'person');
  v_got := pg_temp.repeat(format('SELECT public.set_meeting_self(%L, %L, $n %% 2 = 0)', v_meeting, v_device), 201);
  ASSERT v_got = '201 {}', 'switches: ' || v_got;
  ASSERT NOT (SELECT mic FROM private.meeting_people WHERE meeting_id = v_meeting AND user_id = v_boss), 'the last switch is the one that holds';
  ASSERT (SELECT rev FROM private.meetings WHERE id = v_meeting) = v_rev + 201;
  ASSERT (SELECT count(*) FROM realtime.messages WHERE payload ? 'person') - v_was = 2 * 180, 'told: ' || ((SELECT count(*) FROM realtime.messages WHERE payload ? 'person') - v_was);

  PERFORM pg_temp.be(v_pal); PERFORM public.set_meeting_self(v_meeting, v_other, true); PERFORM pg_temp.be(v_boss);
  v_was := (SELECT count(*) FROM realtime.messages WHERE payload ? 'mute');
  v_got := pg_temp.repeat(format('SELECT public.host_meeting(%L, ''mute_all'')', v_meeting), 125);
  ASSERT v_got = '120 {"54000": 5}' AND (SELECT count(*) FROM realtime.messages WHERE payload ? 'mute') - v_was = 120, 'a host: ' || v_got;

  -- Calls.
  v_call := (public.start_call(v_room, false, v_device) ->> 'id')::UUID;
  PERFORM pg_temp.later();
  v_was := pg_temp.sent('call');
  v_got := pg_temp.repeat(format('SELECT public.join_call(%L, %L)', v_call, v_device), 130);
  ASSERT v_got = '130 {}' AND pg_temp.sent('call') - v_was = 120, format('call: %s, %s sent', v_got, pg_temp.sent('call') - v_was);

  -- Scheduled jobs and the server have no limit, and a browser reaches neither the table nor the function.
  PERFORM pg_temp.be(NULL);
  ASSERT (SELECT bool_and(private.take_turn('messages', 1)) FROM generate_series(1, 5));
  PERFORM pg_temp.be(v_boss);
  ASSERT pg_temp.repeat('SELECT private.take_turn(''messages'', 1000)', 1) = '0 {"42501": 1}';
  ASSERT pg_temp.repeat('DELETE FROM private.member_turns WHERE true', 1) = '0 {"42501": 1}';
END $$;
ROLLBACK;
