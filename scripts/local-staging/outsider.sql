-- SQL checks of who reaches the chats, calls and meetings of others, on local staging. Rolled back.
-- Somebody who is not in a chat, somebody who was taken out of it, and the CEO with an admin account (ADR 0035: no
-- right of theirs opens a chat) call every function with the ids of that chat. Each answer must be a refusal or
-- empty, and afterwards every table is as it was.
BEGIN;
CREATE FUNCTION pg_temp.be(p UUID) RETURNS VOID LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', CASE WHEN p IS NULL THEN '' ELSE
    jsonb_build_object('sub', p, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::TEXT END, true) $$;
/** What the caller gets: the error code, or the answer. */
CREATE FUNCTION pg_temp.try(p_sql TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE v_out TEXT;
BEGIN
  SET LOCAL ROLE authenticated;
  EXECUTE p_sql INTO v_out;
  RESET ROLE;
  RETURN 'got ' || COALESCE(v_out, '');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN SQLSTATE;
END $$;
/** One number for everything the chats, calls and meetings keep. */
CREATE FUNCTION pg_temp.kept() RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE v_table REGCLASS; v_sum TEXT; v_all TEXT := '';
BEGIN
  FOR v_table IN SELECT c.oid FROM pg_class c WHERE c.relkind = 'r' AND c.relnamespace IN ('public'::regnamespace, 'private'::regnamespace)
    AND c.relname ~ '^(chat|unit_chat|call|meeting)' AND c.relname <> 'chat_prefs' ORDER BY 1 LOOP
    EXECUTE format('SELECT md5(COALESCE(string_agg(t::TEXT, ''|'' ORDER BY t::TEXT), '''')) FROM %s t', v_table) INTO v_sum;
    v_all := v_all || v_table || ' ' || v_sum || E'\n';
  END LOOP;
  RETURN v_all;
END $$;

DO $$
DECLARE
  v_boss UUID := gen_random_uuid(); v_pal UUID := gen_random_uuid(); v_third UUID := gen_random_uuid();
  v_stranger UUID := gen_random_uuid(); v_gone UUID := gen_random_uuid(); v_ceo UUID := gen_random_uuid();
  v_everybody UUID[] := ARRAY[v_boss, v_pal, v_third, v_stranger, v_gone, v_ceo];
  v_device UUID := gen_random_uuid(); v_own UUID := gen_random_uuid(); v_room TEXT; v_direct TEXT; v_chat UUID; v_call UUID; v_meeting UUID;
  v_message UUID := gen_random_uuid(); v_file UUID; v_epoch UUID := gen_random_uuid(); v_who UUID; v_sql TEXT; v_got TEXT; v_before TEXT; v_open TEXT := ''; v_body TEXT := 'e1.' || v_epoch || '.' || repeat('x', 40);
  v_tables TEXT[] := ARRAY['unit_chat_messages WHERE unit_key = $room', 'unit_chat_reads WHERE unit_key = $room', 'chats', 'chat_people', 'chat_epochs', 'chat_epoch_keys',
    'chat_files', 'chat_marks', 'chat_about', 'chat_pins', 'chat_own', 'chat_key_backups'];
  v_calls TEXT[] := ARRAY[
    'public.add_chat_people($chat, ARRAY[$me])', 'public.bump_unit_chat_message($message)', 'public.call_state($call, $device)',
    'public.call_state($call, $own)', 'public.chat_about($chat)', 'public.chat_invite($chat)', 'public.chat_invite($chat, ''new'')',
    'public.chat_keyring($room)', 'public.chat_marks_since($room, ''2020-01-01'')', 'public.chat_members($chat)',
    'public.chat_message_info($message)', 'public.chat_typing($room)', 'public.delete_chat_message($message)',
    'public.give_chat_epoch_keys($epoch, jsonb_build_object($me, ''x''))', 'public.join_call($call, $own)', 'public.leave_call($call, $device)',
    'public.leave_call($call)', 'public.mark_unit_chat_seen($room)', 'public.my_starred_messages($room)', 'public.open_chat_files(ARRAY[$file])',
    'public.pin_chat_message($message, 7)', 'public.remove_chat_person($chat, $pal)', 'public.remove_chat_person($chat, $me)',
    'public.rename_chat_group($chat, ''Taken'')', 'public.report_call($call, $device, 10, ''direct'')',
    'public.send_call_note($call, $device, $device, gen_random_uuid(), ''e1.x'')', 'public.set_chat_about($chat, ''text'', gen_random_uuid(), ''e1.x'')',
    'public.set_chat_admin($chat, $me, true)', 'public.set_chat_mark($message, ''react'', gen_random_uuid(), ''e1.x'')',
    'public.set_chat_option($chat, ''admins_send'', 1)', 'public.set_chat_own($message, true)', 'public.set_chat_prefs($room, ''{"muted": true}'')',
    'public.start_call($room, false, $own)', 'public.start_chat_epoch($room, gen_random_uuid(), $epoch, ''p'', ''s'', jsonb_build_object($me, ''x''))',
    'public.start_chat_files($room, ARRAY[10])', 'public.unit_chat_state($room)',
    'public.meeting_beat($meeting, $device)', 'public.meeting_beat($meeting, $own)', 'public.meeting_guests($meeting)', 'public.meeting_media($meeting, $device)',
    'public.meeting_state($meeting, $device)', 'public.meeting_state($meeting, $own)', 'public.host_meeting($meeting, ''end'')', 'public.host_meeting($meeting, ''admit'', $me)',
    'public.leave_meeting($meeting, $device)', 'public.put_meeting_key($meeting, $device, gen_random_uuid(), NULL, ''p'', ''s'', ''{}'')',
    'public.record_meeting($meeting, $device, true)', 'public.say_in_meeting($meeting, $device, gen_random_uuid(), ''e1.x'')',
    'public.set_meeting_self($meeting, $device, true)', 'public.save_meeting($meeting, ''Taken'', now() + interval ''1 day'', 30, ''none'', true, false, ARRAY[$me])'
  ];
BEGIN
  INSERT INTO auth.users(id, email, email_confirmed_at) SELECT u, u || '@example.org', now() FROM unnest(v_everybody) u;
  INSERT INTO public.profiles(id, email) SELECT u, u || '@example.org' FROM unnest(v_everybody) u ON CONFLICT DO NOTHING;
  INSERT INTO public.org_members(user_id, position_key) VALUES (v_boss, 'chairman'), (v_pal, 'marketing_member'), (v_third, 'marketing_member'),
    (v_stranger, 'finance_member'), (v_gone, 'marketing_member'), (v_ceo, 'ceo') ON CONFLICT (user_id) DO UPDATE SET position_key = EXCLUDED.position_key;
  ALTER TABLE public.profiles DISABLE TRIGGER USER;
  UPDATE public.profiles SET role = 'admin', is_ceo = true WHERE id = v_ceo;
  ALTER TABLE public.profiles ENABLE TRIGGER USER;
  FOREACH v_who IN ARRAY v_everybody LOOP
    PERFORM pg_temp.be(v_who);
    PERFORM public.register_chat_identity(gen_random_uuid(), repeat('k', 4268));
  END LOOP;

  PERFORM pg_temp.be(v_boss);
  v_room := public.create_chat_group('Probe', ARRAY[v_pal, v_third, v_gone]);
  v_chat := substr(v_room, 6)::UUID;
  v_direct := public.start_direct_chat(v_pal);
  PERFORM public.remove_chat_person(v_chat, v_gone);
  v_call := (public.start_call(v_room, false, v_device) ->> 'id')::UUID;
  v_meeting := (public.save_meeting(NULL, 'Probe', NULL, 30, 'none', false, true, ARRAY[v_pal]) ->> 'id')::UUID;
  PERFORM public.enter_meeting(v_meeting, v_device, false);
  v_file := (public.start_chat_files(v_room, ARRAY[10]))[1];
  INSERT INTO public.chat_epochs(id, unit_key, seq, made_by, proof, signature) VALUES (v_epoch, v_room, 1, private.my_chat_identity_id(), repeat('p', 44), repeat('s', 4500));
  INSERT INTO public.unit_chat_messages(id, unit_key, sender_id, body, files) VALUES (v_message, v_room, v_boss, v_body, ARRAY[v_file]);
  PERFORM pg_temp.be(NULL);
  ASSERT v_call IS NOT NULL AND v_meeting IS NOT NULL;

  v_before := pg_temp.kept();
  FOREACH v_who IN ARRAY ARRAY[v_stranger, v_gone, v_ceo] LOOP
    PERFORM pg_temp.be(v_who);
    FOREACH v_sql IN ARRAY v_calls LOOP
      v_sql := 'SELECT ' || replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(v_sql,
        '$message', quote_literal(v_message) || '::UUID'), '$meeting', quote_literal(v_meeting) || '::UUID'), '$me', quote_literal(v_who) || '::UUID'),
        '$chat', quote_literal(v_chat) || '::UUID'), '$call', quote_literal(v_call) || '::UUID'), '$device', quote_literal(v_device) || '::UUID'),
        '$own', quote_literal(v_own) || '::UUID'), '$room', quote_literal(v_room)), '$file', quote_literal(v_file) || '::UUID'),
        '$epoch', quote_literal(v_epoch) || '::UUID'), '$pal', quote_literal(v_pal) || '::UUID');
      v_got := pg_temp.try(v_sql);
      -- P0001: "this message is not there", the answer for somebody who cannot see it.
      IF v_got NOT IN ('42501', 'P0001', 'got ', 'got 0', 'got []', 'got {}') THEN
        v_open := v_open || format(E'\n%s: %s', v_got, v_sql);
      END IF;
    END LOOP;
    FOREACH v_sql IN ARRAY v_tables LOOP
      v_got := pg_temp.try(format('SELECT count(*) FROM public.%s', replace(v_sql, '$room', quote_literal(v_room))));
      IF v_got NOT IN ('42501', 'got 0') THEN
        v_open := v_open || format(E'\n%s: %s', v_got, v_sql);
      END IF;
    END LOOP;
    v_got := pg_temp.try(format('WITH x AS (INSERT INTO public.unit_chat_messages(unit_key, body) VALUES (%L, %L) RETURNING id) SELECT count(*) FROM x', v_room, v_body));
    ASSERT v_got = '42501', 'writing into the chat of others: ' || v_got;
    PERFORM pg_temp.be(NULL);
    ASSERT pg_temp.kept() = v_before, format('something changed: %s, %s', v_before, pg_temp.kept());
  END LOOP;
  ASSERT v_open = '', 'open to somebody who is not in the chat:' || v_open;

  -- The same calls work for somebody who is in the chat, so the refusals above are not for another reason.
  PERFORM pg_temp.be(v_pal);
  FOREACH v_sql IN ARRAY ARRAY['chat_members(%1$L)', 'chat_keyring(%2$L)', 'unit_chat_state(%2$L)', 'chat_marks_since(%2$L, ''2020-01-01'')', 'open_chat_files(ARRAY[%3$L]::UUID[])'] LOOP
    v_got := pg_temp.try('SELECT public.' || format(v_sql, v_chat, v_room, v_file));
    ASSERT v_got LIKE 'got _%', format('%s for somebody in it: %s', v_got, v_sql);
  END LOOP;
  PERFORM pg_temp.be(v_boss);
  FOREACH v_sql IN ARRAY ARRAY['chat_message_info(%1$L)', 'call_state(%2$L, %4$L)', 'meeting_guests(%3$L)', 'meeting_media(%3$L, %4$L)', 'meeting_state(%3$L, %4$L)', 'meeting_beat(%3$L, %4$L)'] LOOP
    v_got := pg_temp.try('SELECT public.' || format(v_sql, v_message, v_call, v_meeting, v_device));
    ASSERT v_got LIKE 'got _%', format('%s for the one who started it: %s', v_got, v_sql);
  END LOOP;
  PERFORM pg_temp.be(v_pal);
  -- Writing under the name of another, as a line of the system, or without the lock.
  v_got := pg_temp.try(format('WITH x AS (INSERT INTO public.unit_chat_messages(unit_key, body, sender_id) VALUES (%L, %L, %L) RETURNING sender_id) SELECT sender_id FROM x', v_room, v_body, v_boss));
  ASSERT v_got IN ('42501', 'got ' || v_pal), 'a message in the name of another: ' || v_got;
  v_got := pg_temp.try(format('WITH x AS (INSERT INTO public.unit_chat_messages(unit_key, body, is_event) VALUES (%L, ''x'', true) RETURNING id) SELECT count(*) FROM x', v_room));
  ASSERT v_got = '42501', 'a line of the system: ' || v_got;
  v_got := pg_temp.try(format('WITH x AS (INSERT INTO public.unit_chat_messages(unit_key, body) VALUES (%L, ''plain'') RETURNING id) SELECT count(*) FROM x', v_room));
  ASSERT v_got NOT LIKE 'got%', 'a message without the lock: ' || v_got;
END $$;
ROLLBACK;
\echo outsider ok
