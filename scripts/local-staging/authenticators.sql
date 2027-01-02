-- An authenticator comes and goes only soon after a second step (docs/decisions/0082). Run against the local staging database only.
BEGIN;
CREATE FUNCTION pg_temp.try(p_sql TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE v_hint TEXT; v_n INTEGER;
BEGIN
  EXECUTE p_sql;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN 'ok ' || v_n;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT;
  RETURN SQLSTATE || ' ' || COALESCE(v_hint, '');
END $$;
CREATE FUNCTION pg_temp.want(p_want TEXT, p_sql TEXT, p_why TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE v_got TEXT := pg_temp.try(p_sql);
BEGIN
  ASSERT v_got = p_want, format('%s: %s, not %s', p_why, v_got, p_want);
END $$;

DO $$
DECLARE
  v_me UUID := gen_random_uuid(); v_other UUID := gen_random_uuid(); v_app UUID := gen_random_uuid(); v_new UUID := gen_random_uuid(); v_theirs UUID := gen_random_uuid();
  v_s UUID; v_phone UUID;
  v_add TEXT := format('UPDATE auth.mfa_factors SET status = ''verified'' WHERE id = %L', v_new);
  v_take TEXT := format('DELETE FROM auth.mfa_factors WHERE id = %L', v_app);
  v_asked TEXT := 'SELECT public.before_new_authenticator()';
BEGIN
  INSERT INTO auth.users(id, email) SELECT x, x || '@example.org' FROM unnest(ARRAY[v_me, v_other]) x;
  -- The first one: there is no code yet.
  INSERT INTO auth.mfa_factors(id, user_id, status, factor_type) VALUES (v_app, v_me, 'unverified', 'totp'), (v_theirs, v_other, 'unverified', 'totp');
  PERFORM pg_temp.want('ok 2', 'UPDATE auth.mfa_factors SET status = ''verified'' WHERE user_id IN (' || quote_literal(v_me) || ',' || quote_literal(v_other) || ')', 'the first authenticator');
  INSERT INTO auth.sessions(user_id, aal, factor_id) VALUES (v_me, 'aal2', v_app) RETURNING id INTO v_s;
  INSERT INTO auth.sessions(user_id, aal, factor_id) VALUES (v_me, 'aal2', v_app) RETURNING id INTO v_phone;
  INSERT INTO auth.mfa_amr_claims(session_id, authentication_method, updated_at) VALUES
    (v_s, 'password', now()), (v_s, 'totp', now() - interval '16 minutes'), (v_phone, 'totp', now() - interval '5 days');
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_me, 'session_id', v_s, 'role', 'authenticated', 'aal', 'aal2')::TEXT, true);

  -- An open screen: the code is 16 minutes old. Somebody else's fresh code does not help.
  INSERT INTO auth.sessions(user_id, aal, factor_id) VALUES (v_other, 'aal2', v_theirs);
  INSERT INTO auth.mfa_amr_claims(session_id, authentication_method) SELECT id, 'totp' FROM auth.sessions WHERE user_id = v_other;
  INSERT INTO auth.mfa_factors(id, user_id, status, factor_type) VALUES (v_new, v_me, 'unverified', 'totp');
  PERFORM pg_temp.want('PT428 confirm_needed', v_asked, 'the page is told to ask');
  PERFORM pg_temp.want('PT428 confirm_needed', v_add, 'a second authenticator with an old code');
  PERFORM pg_temp.want('PT428 confirm_needed', v_take, 'the own one removed with an old code');
  ASSERT (SELECT string_agg(status::TEXT, ',' ORDER BY status::TEXT) FROM auth.mfa_factors WHERE user_id = v_me) = 'unverified,verified', 'nothing was changed';
  PERFORM pg_temp.want('ok 1', format('UPDATE auth.mfa_factors SET updated_at = now() WHERE id = %L', v_app), 'what Supabase Auth writes at every code');
  PERFORM pg_temp.want('ok 1', format('DELETE FROM auth.mfa_factors WHERE id = %L', v_new), 'a set-up that was never finished');
  INSERT INTO auth.mfa_factors(id, user_id, status, factor_type) VALUES (v_new, v_me, 'unverified', 'totp');

  -- With a code: the new one comes, then the old one goes.
  UPDATE auth.mfa_amr_claims SET updated_at = now() - interval '14 minutes' WHERE session_id = v_s AND authentication_method = 'totp';
  PERFORM pg_temp.want('ok 1', v_asked, 'after the code');
  PERFORM pg_temp.want('ok 1', v_add, 'after the code');
  PERFORM pg_temp.want('ok 1', v_take, 'after the code');
  -- The code of another device of mine lets Supabase Auth go on, but the page asks for its own.
  UPDATE auth.mfa_amr_claims SET updated_at = now() - interval '1 day' WHERE session_id = v_s;
  UPDATE auth.mfa_amr_claims SET updated_at = now() WHERE session_id = v_phone;
  PERFORM pg_temp.want('PT428 confirm_needed', v_asked, 'another device');
  UPDATE auth.mfa_amr_claims SET updated_at = now() - interval '1 day' WHERE session_id = v_phone;

  -- Account recovery, the reset by the owner and a whole account that goes.
  PERFORM pg_temp.want('PT428 confirm_needed', format('DELETE FROM auth.mfa_factors WHERE id = %L', v_new), 'still guarded');
  INSERT INTO public.member_account_recoveries(user_id, status, started_at, ready_at, expires_at) VALUES (v_me, 'waiting', now() - interval '2 hours', now() - interval '1 hour', now() + interval '1 day');
  DELETE FROM auth.mfa_amr_claims c USING auth.sessions s WHERE s.id = c.session_id AND s.user_id = v_me;
  ASSERT public.finish_account_recovery(v_me, v_s) = 'done';
  ASSERT NOT EXISTS (SELECT 1 FROM auth.mfa_factors WHERE user_id = v_me), 'recovery removes the authenticator';
  INSERT INTO auth.mfa_factors(id, user_id, status, factor_type) VALUES (v_app, v_me, 'verified', 'totp');
  PERFORM pg_temp.want('PT428 confirm_needed', v_take, 'the door is closed again in the same transaction');
  ASSERT (private.reset_member_verification(v_me) ->> 'factors_removed') = '1';
  INSERT INTO auth.mfa_factors(id, user_id, status, factor_type) VALUES (v_app, v_me, 'verified', 'totp');
  PERFORM pg_temp.want('PT428 confirm_needed', v_take, 'and after the reset');
  PERFORM set_config('request.jwt.claims', '', true);
  DELETE FROM auth.users WHERE id = v_me;
  ASSERT NOT EXISTS (SELECT 1 FROM auth.mfa_factors WHERE id = v_app);
  ASSERT NOT has_function_privilege('anon', 'public.before_new_authenticator()', 'EXECUTE') AND NOT has_function_privilege('authenticated', 'private.second_step_is_fresh(uuid, uuid)', 'EXECUTE');
END $$;
ROLLBACK;
\echo authenticators ok
