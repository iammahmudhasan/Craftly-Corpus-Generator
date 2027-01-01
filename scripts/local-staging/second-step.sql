-- SQL checks of the check in front of every request (docs/decisions/0072), on local staging. Rolled back.
-- A password alone opens nothing: no table, no function, no file, no live line. Nor does a session that was ended.
BEGIN;
DO $$
DECLARE
  v_id UUID := gen_random_uuid(); v_other UUID := gen_random_uuid(); v_session UUID := gen_random_uuid();
  v_who RECORD; v_code TEXT; v_hint TEXT; v_files INTEGER; v_lines INTEGER;
BEGIN
  INSERT INTO auth.users(id, email, email_confirmed_at) SELECT x, x || '@example.org', now() FROM unnest(ARRAY[v_id, v_other]) x;
  INSERT INTO public.profiles(id, email) SELECT x, x || '@example.org' FROM unnest(ARRAY[v_id, v_other]) x ON CONFLICT DO NOTHING;
  INSERT INTO auth.sessions(id, user_id, aal) VALUES (v_session, v_id, 'aal2');
  INSERT INTO storage.objects(bucket_id, name) VALUES ('profile-avatars', v_id || '/a.png');
  INSERT INTO realtime.messages(topic, extension) VALUES ('calls:' || v_id, 'broadcast');
  PERFORM set_config('realtime.topic', 'calls:' || v_id, true);

  FOR v_who IN SELECT * FROM (VALUES
      ('the second step done', 'authenticated', jsonb_build_object('sub', v_id, 'session_id', v_session, 'aal', 'aal2'), 'ok', NULL, 1, 1),
      ('the password only', 'authenticated', jsonb_build_object('sub', v_id, 'session_id', v_session, 'aal', 'aal1'), 'PT403', 'second_step', 0, 0),
      ('no level in the token', 'authenticated', jsonb_build_object('sub', v_id, 'session_id', v_session), 'PT403', 'second_step', 0, 0),
      ('a session that was ended', 'authenticated', jsonb_build_object('sub', v_id, 'session_id', gen_random_uuid(), 'aal', 'aal2'), 'PT401', 'ended', 0, 0),
      ('no session in the token', 'authenticated', jsonb_build_object('sub', v_id, 'aal', 'aal2'), 'PT401', 'ended', 0, 0),
      ('the session of somebody else', 'authenticated', jsonb_build_object('sub', v_other, 'session_id', v_session, 'aal', 'aal2'), 'PT401', 'ended', 0, 0),
      ('nobody', 'anon', '{}'::JSONB, 'ok', NULL, 0, 0),
      ('the server itself', 'service_role', '{}'::JSONB, 'ok', NULL, 1, 1)
    ) w(name, role, claims, code, hint, files, lines) LOOP
    PERFORM set_config('request.jwt.claims', (v_who.claims || jsonb_build_object('role', v_who.role))::TEXT, true);
    v_code := 'ok'; v_hint := NULL;
    BEGIN
      EXECUTE format('SET LOCAL ROLE %I', v_who.role);
      PERFORM public.check_session();
    EXCEPTION WHEN OTHERS THEN
      v_code := SQLSTATE; GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT;
    END;
    EXECUTE format('SET LOCAL ROLE %I', v_who.role);
    SELECT count(*) INTO v_files FROM storage.objects WHERE name LIKE v_id || '/%';
    SELECT count(*) INTO v_lines FROM realtime.messages WHERE topic = 'calls:' || v_id;
    RESET ROLE;
    ASSERT (v_code, v_hint, v_files, v_lines) IS NOT DISTINCT FROM (v_who.code, v_who.hint, v_who.files, v_who.lines),
      format('%s: %s %s, %s files, %s lines', v_who.name, v_code, v_hint, v_files, v_lines);
  END LOOP;
  ASSERT public.second_step_enforced(), 'PostgREST is not told to ask';
  ALTER ROLE authenticator RESET pgrst.db_pre_request;
  ASSERT NOT public.second_step_enforced(), 'the watchdog would not see it';
END $$;
ROLLBACK;
\echo second step ok
