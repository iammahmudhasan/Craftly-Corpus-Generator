-- Each passkey answer signs in once (docs/decisions/0076). Run against the local staging database only.
BEGIN;
DO $$
DECLARE
  v_user UUID := gen_random_uuid(); v_key UUID; v_at TIMESTAMPTZ := now(); v_row public.member_passkeys; v_role TEXT;
BEGIN
  INSERT INTO auth.users(id, email) VALUES (v_user, v_user || '@example.org');
  INSERT INTO public.member_passkeys(user_id, credential_id, public_key, rp_id, name) VALUES (v_user, v_user::TEXT, 'k', 'example.org', 'Phone') RETURNING id INTO v_key;
  IF NOT public.take_passkey_signin(v_key, v_at, 4) THEN RAISE EXCEPTION 'the first answer was refused'; END IF;
  SELECT * INTO v_row FROM public.member_passkeys WHERE id = v_key;
  IF v_row.signin_made_at <> v_at OR v_row.counter <> 4 OR v_row.last_used_at IS NULL THEN RAISE EXCEPTION 'not written down: %', v_row; END IF;
  IF public.take_passkey_signin(v_key, v_at, 5) THEN RAISE EXCEPTION 'the same answer passed twice'; END IF;
  IF public.take_passkey_signin(v_key, v_at - interval '1 second', 5) THEN RAISE EXCEPTION 'an answer to an older question passed'; END IF;
  IF (SELECT counter FROM public.member_passkeys WHERE id = v_key) <> 4 THEN RAISE EXCEPTION 'a refused answer changed the row'; END IF;
  IF NOT public.take_passkey_signin(v_key, v_at + interval '1 second', 5) THEN RAISE EXCEPTION 'the next sign-in was refused'; END IF;
  IF public.take_passkey_signin(gen_random_uuid(), v_at, 1) THEN RAISE EXCEPTION 'an unknown passkey passed'; END IF;
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF has_function_privilege(v_role, 'public.take_passkey_signin(uuid, timestamptz, bigint)', 'EXECUTE') THEN RAISE EXCEPTION '% may call it', v_role; END IF;
    IF has_function_privilege(v_role, 'public.name_session(uuid, uuid, text)', 'EXECUTE') THEN RAISE EXCEPTION '% may name a session', v_role; END IF;
  END LOOP;

  -- The session it opens carries the name of the member's browser (docs/decisions/0081).
  INSERT INTO auth.sessions(id, user_id, created_at, user_agent) VALUES (v_key, v_user, now(), 'Deno'), (v_user, v_user, now() - interval '3 minutes', 'Old');
  IF public.name_session(gen_random_uuid(), v_key, 'Firefox') THEN RAISE EXCEPTION 'the session of somebody else was named'; END IF;
  IF public.name_session(v_user, v_user, 'Firefox') THEN RAISE EXCEPTION 'an older session was named again'; END IF;
  IF public.name_session(v_user, v_key, ' ') OR public.name_session(v_user, v_key, NULL) THEN RAISE EXCEPTION 'an empty name was written'; END IF;
  IF NOT public.name_session(v_user, v_key, repeat('F', 900)) THEN RAISE EXCEPTION 'the new session was not named'; END IF;
  IF (SELECT string_agg(left(user_agent, 1) || length(user_agent), ' ' ORDER BY created_at) FROM auth.sessions WHERE user_id = v_user) <> 'O3 F400' THEN RAISE EXCEPTION 'names are wrong'; END IF;
END $$;
ROLLBACK;
\echo passkey sign-in ok
