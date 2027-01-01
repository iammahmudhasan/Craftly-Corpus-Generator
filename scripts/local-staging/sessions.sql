-- SQL checks of how long a sign-in lasts and of the list of devices (docs/decisions/0073), on local staging. Rolled back.
BEGIN;
CREATE FUNCTION pg_temp.be(p_user UUID, p_session UUID, p_aal TEXT DEFAULT 'aal2') RETURNS VOID LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'session_id', p_session, 'role', 'authenticated', 'aal', p_aal)::TEXT, true) $$;
CREATE FUNCTION pg_temp.signs_in(p_user UUID, p_agent TEXT, p_ago INTERVAL DEFAULT '0', p_aal TEXT DEFAULT 'aal2') RETURNS UUID LANGUAGE sql AS $$
  INSERT INTO auth.sessions(user_id, aal, created_at, user_agent) VALUES (p_user, p_aal, now() - p_ago, p_agent) RETURNING id $$;

DO $$
DECLARE
  v_admin UUID := gen_random_uuid(); v_member UUID := gen_random_uuid(); v_new UUID := gen_random_uuid(); v_s UUID; v_t UUID; v_n INTEGER;
  v_phone UUID := gen_random_uuid(); v_laptop UUID := gen_random_uuid(); v_list TEXT; v_code TEXT;
BEGIN
  DELETE FROM private.session_devices; DELETE FROM auth.sessions;
  INSERT INTO auth.users(id, email) SELECT x, x || '@example.org' FROM unnest(ARRAY[v_admin, v_member, v_new]) x;
  INSERT INTO public.profiles(id, email) SELECT x, x || '@example.org' FROM unnest(ARRAY[v_admin, v_member, v_new]) x ON CONFLICT DO NOTHING;
  ALTER TABLE public.profiles DISABLE TRIGGER USER;
  UPDATE public.profiles SET role = 'admin' WHERE id = v_admin;
  ALTER TABLE public.profiles ENABLE TRIGGER USER;

  -- 1. The week of an admin. A member keeps the sign-in.
  v_s := pg_temp.signs_in(v_admin, 'old', '7 days 1 minute'); PERFORM pg_temp.be(v_admin, v_s);
  ASSERT private.session_refusal() = 'ended', 'an admin signs in again after 7 days';
  v_t := pg_temp.signs_in(v_admin, 'new', '6 days 23 hours'); PERFORM pg_temp.be(v_admin, v_t);
  ASSERT private.session_refusal() IS NULL, 'not before';
  v_s := pg_temp.signs_in(v_member, 'old', '40 days'); PERFORM pg_temp.be(v_member, v_s);
  ASSERT private.session_refusal() IS NULL, 'a member stays signed in';
  PERFORM pg_temp.signs_in(v_new, 'z password', '25 hours', 'aal1'); PERFORM pg_temp.signs_in(v_new, 'password', '23 hours', 'aal1');
  ASSERT private.end_old_sessions() = 2, 'the hourly job ends the old one of the admin, and a day without the code';
  ASSERT (SELECT array_agg(s.user_agent ORDER BY s.user_agent) FROM auth.sessions s) = ARRAY['new', 'old', 'password'], 'the others stay';
  DELETE FROM auth.sessions;

  -- 2. Who is told. The first device of an account is no news, a known one neither, a new one is, once.
  v_s := pg_temp.signs_in(v_member, 'phone'); PERFORM pg_temp.be(v_member, v_s);
  PERFORM public.device_seen(v_phone);
  ASSERT (SELECT count(*) FROM public.claim_new_devices()) = 0, 'the first device';
  v_s := pg_temp.signs_in(v_member, 'phone'); PERFORM pg_temp.be(v_member, v_s);
  PERFORM public.device_seen(v_phone);
  ASSERT (SELECT count(*) FROM public.claim_new_devices()) = 0, 'the same device again';
  v_s := pg_temp.signs_in(v_member, 'laptop'); PERFORM pg_temp.be(v_member, v_s);
  PERFORM public.device_seen(v_laptop); PERFORM public.device_seen(v_laptop);
  ASSERT EXISTS (SELECT 1 FROM private.untold_sessions()), 'the job sees it';
  ASSERT (SELECT string_agg(c.user_id || c.user_agent, ',') FROM public.claim_new_devices() c) = v_member || 'laptop', 'a new device is told';
  ASSERT (SELECT count(*) FROM public.claim_new_devices()) = 0, 'once';
  ASSERT NOT EXISTS (SELECT 1 FROM private.member_devices WHERE device IN (v_phone::TEXT, v_laptop::TEXT)), 'only the hash is kept';
  -- A program that does not say what it is.
  PERFORM pg_temp.signs_in(v_member, 'curl', '4 minutes');
  ASSERT (SELECT count(*) FROM public.claim_new_devices()) = 0, 'the page has 5 minutes to say it';
  UPDATE auth.sessions SET created_at = now() - interval '6 minutes' WHERE user_agent = 'curl';
  ASSERT (SELECT string_agg(c.user_agent, ',') FROM public.claim_new_devices() c) = 'curl', 'silent sessions are told';
  PERFORM pg_temp.signs_in(v_member, 'half', '6 minutes', 'aal1');
  PERFORM pg_temp.signs_in(v_new, 'first', '6 minutes');
  ASSERT (SELECT count(*) FROM public.claim_new_devices()) = 0, 'not a sign-in without the code, not the first of an account';
  -- An account that was away for long is not a new one.
  UPDATE private.session_devices SET told_at = told_at - interval '9 days' WHERE user_id = v_new; DELETE FROM auth.sessions WHERE user_id = v_new;
  PERFORM public.claim_new_devices(); PERFORM pg_temp.signs_in(v_new, 'later', '6 minutes');
  ASSERT (SELECT string_agg(c.user_agent, ',') FROM public.claim_new_devices() c) = 'later', 'the memory of an account stays';

  -- 3. The list: only the own ones. Signing out: one, then all others, never this one.
  PERFORM pg_temp.be(v_member, v_s);
  SELECT string_agg(d.user_agent || CASE WHEN d.this_one THEN '*' ELSE '' END || CASE WHEN d.code_entered THEN '' ELSE '?' END, ' ') INTO v_list FROM public.my_devices() d;
  ASSERT v_list LIKE 'laptop* %' AND v_list LIKE '%half?%' AND v_list NOT LIKE '%later%', v_list;
  INSERT INTO public.push_subscriptions(user_id, endpoint, p256dh, auth, device_id) VALUES
    (v_member, 'https://p/phone', 'x', 'y', v_phone), (v_member, 'https://p/laptop', 'x', 'y', v_laptop), (v_member, 'https://p/old', 'x', 'y', NULL), (v_new, 'https://p/other', 'x', 'y', v_phone);
  SELECT s.id INTO v_t FROM auth.sessions s WHERE s.user_id = v_new LIMIT 1;
  ASSERT public.sign_out_devices(v_t) = 0, 'not the device of somebody else';
  ASSERT public.sign_out_devices(v_s) = 0, 'not this one';
  SELECT d.id INTO v_t FROM public.my_devices() d WHERE d.user_agent = 'phone' LIMIT 1;
  ASSERT public.sign_out_devices(v_t) = 1;
  ASSERT (SELECT string_agg(p.endpoint, ' ' ORDER BY p.endpoint) FROM public.push_subscriptions p WHERE p.endpoint LIKE 'https://p/%') = 'https://p/laptop https://p/old https://p/other', 'its notifications stop';
  v_n := public.sign_out_devices();
  ASSERT v_n = 3 AND (SELECT count(*) FROM auth.sessions s WHERE s.user_id = v_member) = 1 AND private.session_refusal() IS NULL, format('all others: %s', v_n);
  ASSERT (SELECT string_agg(p.endpoint, ' ' ORDER BY p.endpoint) FROM public.push_subscriptions p WHERE p.endpoint LIKE 'https://p/%') = 'https://p/laptop https://p/other', 'nor do theirs';

  -- 4. With the password alone, or signed out, nobody sees or ends anything.
  PERFORM pg_temp.be(v_member, v_s, 'aal1');
  FOREACH v_list IN ARRAY ARRAY['my_devices()', 'sign_out_devices()', format('device_seen(%L)', v_phone)] LOOP
    v_code := 'ok';
    BEGIN
      SET LOCAL ROLE authenticated; EXECUTE 'SELECT * FROM public.' || v_list;
    EXCEPTION WHEN OTHERS THEN v_code := SQLSTATE; END;
    RESET ROLE;
    ASSERT v_code = '42501', v_list || ' ' || v_code;
    ASSERT NOT has_function_privilege('anon', format('public.%s', split_part(v_list, '(', 1))::regproc, 'EXECUTE'), v_list;
  END LOOP;
  ASSERT NOT has_function_privilege('authenticated', 'public.claim_new_devices()', 'EXECUTE');
END $$;
ROLLBACK;
\echo sessions ok
