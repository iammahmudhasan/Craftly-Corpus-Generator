-- SQL checks of the code before big actions (docs/decisions/0074), on local staging. Rolled back.
BEGIN;
CREATE FUNCTION pg_temp.try(p_sql TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE v_hint TEXT;
BEGIN
  SET LOCAL ROLE authenticated;
  EXECUTE p_sql;
  RESET ROLE;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT;
  RETURN SQLSTATE || ' ' || COALESCE(v_hint, '');
END $$;
CREATE FUNCTION pg_temp.want(p_want TEXT, p_sql TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE v_got TEXT := pg_temp.try(p_sql);
BEGIN
  ASSERT v_got LIKE p_want, format('%s, not %s: %s', v_got, p_want, p_sql);
END $$;

DO $$
DECLARE
  v_boss UUID := gen_random_uuid(); v_member UUID := gen_random_uuid(); v_s UUID; v_app UUID := gen_random_uuid(); v_new UUID := gen_random_uuid(); v_server UUID := gen_random_uuid();
  v_place TEXT; v_sql TEXT; v_n INTEGER;
BEGIN
  INSERT INTO auth.users(id, email, email_confirmed_at) SELECT x, x || '@example.org', now() FROM unnest(ARRAY[v_boss, v_member]) x;
  INSERT INTO public.profiles(id, email) SELECT x, x || '@example.org' FROM unnest(ARRAY[v_boss, v_member]) x ON CONFLICT DO NOTHING;
  INSERT INTO public.org_members(user_id, position_key) VALUES (v_boss, 'chairman') ON CONFLICT (user_id) DO UPDATE SET position_key = EXCLUDED.position_key;
  ALTER TABLE public.profiles DISABLE TRIGGER USER;
  UPDATE public.profiles SET role = 'admin', is_ceo = true, position_title = 'Chairman' WHERE id = v_boss;
  ALTER TABLE public.profiles ENABLE TRIGGER USER;
  INSERT INTO auth.mfa_factors(id, user_id, status, factor_type, created_at) VALUES
    (v_app, v_boss, 'verified', 'totp', now() - interval '30 days'), (v_new, v_boss, 'verified', 'totp', now() - interval '10 minutes'), (v_server, v_boss, 'verified', 'totp', now() - interval '10 minutes');
  INSERT INTO public.member_server_factors(user_id, factor_id, secret) VALUES (v_boss, v_server, 's');
  INSERT INTO auth.sessions(user_id, aal, factor_id, created_at) VALUES (v_boss, 'aal2', v_app, now() - interval '3 days') RETURNING id INTO v_s;
  INSERT INTO auth.mfa_amr_claims(session_id, authentication_method, created_at, updated_at) VALUES
    (v_s, 'password', now(), now()), (v_s, 'totp', now() - interval '3 days', now() - interval '16 minutes');
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_boss, 'session_id', v_s, 'role', 'authenticated', 'aal', 'aal2')::TEXT, true);
  v_place := format('SELECT public.set_member_position(%L, ''marketing_member'', ''male'')', v_member);

  -- 1. An old code: nothing is changed, and the page is told to ask for a new one.
  PERFORM pg_temp.want('PT428 confirm_needed', v_place);
  ASSERT (SELECT m.position_key FROM public.org_members m WHERE m.user_id = v_member) IS DISTINCT FROM 'marketing_member';
  -- A browser may not write these itself (docs/decisions/0077); a function that does it for somebody is asked as well.
  FOREACH v_sql IN ARRAY ARRAY[format('INSERT INTO public.cli_api_keys(name, key_prefix, key_hash, created_by) VALUES (''x'', ''x'', ''x'', %L)', v_boss),
    'DELETE FROM public.corpus_uploads', 'DELETE FROM public.audit_reference_archives'] LOOP
    PERFORM pg_temp.want('42501%', v_sql);
  END LOOP;
  GRANT INSERT ON public.cli_api_keys TO authenticated;
  GRANT DELETE ON public.corpus_uploads, public.audit_reference_archives TO authenticated;
  FOREACH v_sql IN ARRAY ARRAY[format('INSERT INTO public.cli_api_keys(name, key_prefix, key_hash, created_by) VALUES (''x'', ''x'', ''x'', %L)', v_boss),
    'DELETE FROM public.corpus_uploads', 'DELETE FROM public.audit_reference_archives'] LOOP
    PERFORM pg_temp.want('PT428 confirm_needed', v_sql);
  END LOOP;
  -- Looking at things goes on as before.
  PERFORM pg_temp.want('ok', 'SELECT public.org_people()');

  -- 2. A new code, and the same call goes through.
  UPDATE auth.mfa_amr_claims SET updated_at = now() - interval '14 minutes' WHERE session_id = v_s AND authentication_method = 'totp';
  PERFORM pg_temp.want('ok', v_place);
  ASSERT (SELECT m.position_key FROM public.org_members m WHERE m.user_id = v_member) = 'marketing_member';

  -- 3. Not with an authenticator that was set up inside the open session; with the server's (a passkey) it is fine.
  UPDATE auth.sessions SET factor_id = v_new WHERE id = v_s;
  PERFORM pg_temp.want('PT403 sign_in_again', v_place);
  UPDATE auth.sessions SET factor_id = v_server WHERE id = v_s;
  PERFORM pg_temp.want('ok', v_place);
  -- It counts after a new sign-in with it, and for somebody who sets it up for the first time.
  UPDATE auth.sessions SET factor_id = v_new, created_at = now() - interval '1 hour' WHERE id = v_s;
  UPDATE auth.mfa_amr_claims SET created_at = now() - interval '9 minutes' WHERE session_id = v_s AND authentication_method = 'totp';
  PERFORM pg_temp.want('ok', v_place);
  UPDATE auth.sessions SET factor_id = gen_random_uuid() WHERE id = v_s;
  PERFORM pg_temp.want('PT403 sign_in_again', v_place);

  -- 4. The code of one person or session is not the code of another; a wrong person still hears that they may not.
  ASSERT public.fresh_code_refusal(v_member, v_s) = 'confirm_needed';
  ASSERT public.fresh_code_refusal(v_boss, gen_random_uuid()) = 'confirm_needed';
  ASSERT public.fresh_code_refusal(NULL, NULL) = 'confirm_needed';
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_member, 'session_id', gen_random_uuid(), 'role', 'authenticated', 'aal', 'aal2')::TEXT, true);
  PERFORM pg_temp.want('42501%', v_place);
  PERFORM pg_temp.want('42501%', 'SELECT public.fresh_code_refusal(NULL, NULL)');

  -- 5. The server and scheduled jobs are not asked; the functions ask for themselves.
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  UPDATE public.org_members SET updated_at = now() WHERE user_id = v_member;
  PERFORM set_config('request.jwt.claims', '', true);
  UPDATE public.org_members SET updated_at = now() WHERE user_id = v_member;
  SELECT count(*) INTO v_n FROM pg_policies p WHERE p.schemaname = 'storage' AND p.cmd = 'DELETE' AND p.qual LIKE '%code_is_fresh%';
  ASSERT v_n = 2, 'both admin rules for deleting files';
END $$;
ROLLBACK;
\echo fresh code ok
