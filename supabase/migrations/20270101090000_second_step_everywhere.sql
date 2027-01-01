-- Nothing is read or written with the password alone (docs/decisions/0072).
-- Somebody who had the password of a member, but not the authenticator, was refused by the website and by the
-- upload function, yet could ask the database directly for that member's own rows. Now every request of a
-- signed-in person passes one check first: the second step was done, and the session has not been ended.
-- The check reads the signed token and one row by its key. Service calls and signed-out callers are not asked.
--
-- To take it off at once, should it ever stand in the way:
--   ALTER ROLE authenticator RESET pgrst.db_pre_request; NOTIFY pgrst, 'reload config';
SET lock_timeout = '5s';

-- Why the session of the caller may not use the workspace, or NULL when it may.
CREATE OR REPLACE FUNCTION private.session_refusal()
RETURNS TEXT
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_claims JSONB := auth.jwt();
BEGIN
  IF COALESCE(v_claims ->> 'aal', 'aal1') <> 'aal2' THEN
    RETURN 'second_step';
  END IF;
  -- A session that was ended on another device ends here at once, not when its token runs out an hour later.
  PERFORM 1 FROM auth.sessions s
  WHERE s.id = NULLIF(v_claims ->> 'session_id', '')::UUID AND s.user_id = NULLIF(v_claims ->> 'sub', '')::UUID;
  RETURN CASE WHEN FOUND THEN NULL ELSE 'ended' END;
END;
$$;
REVOKE ALL ON FUNCTION private.session_refusal() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.session_refusal() TO authenticated;

-- PostgREST calls this in front of every request (pgrst.db_pre_request below).
CREATE OR REPLACE FUNCTION public.check_session()
RETURNS VOID
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_why TEXT;
BEGIN
  IF current_setting('role', true) IS DISTINCT FROM 'authenticated' THEN
    RETURN;
  END IF;
  v_why := private.session_refusal();
  IF v_why = 'second_step' THEN
    RAISE SQLSTATE 'PT403' USING MESSAGE = 'Finish signing in first: enter the code from your authenticator app.', HINT = v_why;
  ELSIF v_why IS NOT NULL THEN
    RAISE SQLSTATE 'PT401' USING MESSAGE = 'Your sign-in has ended. Please sign in again.', HINT = v_why;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.check_session() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_session() TO anon, authenticated, service_role;

ALTER ROLE authenticator SET pgrst.db_pre_request = 'public.check_session';
NOTIFY pgrst, 'reload config';

-- Files and the live line do not go through PostgREST; they get the same check as a rule on top of their own.
DO $$
BEGIN
  DROP POLICY IF EXISTS "Only after the second step" ON storage.objects;
  CREATE POLICY "Only after the second step" ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
    USING ((SELECT private.session_refusal()) IS NULL)
    WITH CHECK ((SELECT private.session_refusal()) IS NULL);
  IF to_regclass('realtime.messages') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Only after the second step" ON realtime.messages;
    CREATE POLICY "Only after the second step" ON realtime.messages AS RESTRICTIVE FOR ALL TO authenticated
      USING ((SELECT private.session_refusal()) IS NULL)
      WITH CHECK ((SELECT private.session_refusal()) IS NULL);
  END IF;
END $$;

-- The hourly watchdog asks this: a restored or moved database must not run without the check.
CREATE OR REPLACE FUNCTION public.second_step_enforced()
RETURNS BOOLEAN
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles r
    WHERE r.rolname = 'authenticator' AND 'pgrst.db_pre_request=public.check_session' = ANY (r.rolconfig)
  );
$$;
REVOKE ALL ON FUNCTION public.second_step_enforced() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.second_step_enforced() TO service_role;
RESET lock_timeout;
