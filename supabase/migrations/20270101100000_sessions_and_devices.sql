-- How long a sign-in lasts, and where an account is signed in (docs/decisions/0073).
-- 1. An admin signs in again every 7 days. Before, a session lasted until somebody pressed "Sign out".
-- 2. Every member sees the devices that are signed in, and signs them out, one or all.
-- 3. A sign-in from a device the account never used is told to the member.
SET lock_timeout = '5s';

-- The same accounts as private.is_current_user_admin(), for any user.
CREATE OR REPLACE FUNCTION private.is_admin_account(p_user UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = p_user
      AND (lower(trim(p.role)) = 'admin' OR p.is_ceo = true
        OR lower(trim(p.position_title)) IN ('ceo', 'chief executive officer', 'interim ceo', 'chairman'))
  );
$$;
REVOKE ALL ON FUNCTION private.is_admin_account(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.admin_session_days()
RETURNS INTERVAL
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT interval '7 days' $$;
REVOKE ALL ON FUNCTION private.admin_session_days() FROM PUBLIC, anon, authenticated;

-- As in second_step_everywhere, and the week of an admin is over to the minute, not when the hourly job comes.
CREATE OR REPLACE FUNCTION private.session_refusal()
RETURNS TEXT
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_claims JSONB := auth.jwt();
  v_user UUID := NULLIF(v_claims ->> 'sub', '')::UUID;
  v_since TIMESTAMPTZ;
BEGIN
  IF COALESCE(v_claims ->> 'aal', 'aal1') <> 'aal2' THEN
    RETURN 'second_step';
  END IF;
  -- A session that was ended on another device ends here at once, not when its token runs out an hour later.
  SELECT s.created_at INTO v_since FROM auth.sessions s
  WHERE s.id = NULLIF(v_claims ->> 'session_id', '')::UUID AND s.user_id = v_user;
  IF NOT FOUND OR (v_since < now() - private.admin_session_days() AND private.is_admin_account(v_user)) THEN
    RETURN 'ended';
  END IF;
  RETURN NULL;
END;
$$;

-- Ends them for good: their refresh tokens go with them, and the edge functions refuse them too. A sign-in with the
-- password where nobody entered the code for a day ends as well: it opens nothing, and somebody may be trying.
CREATE OR REPLACE FUNCTION private.end_old_sessions()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ended INTEGER;
BEGIN
  DELETE FROM auth.sessions s
  WHERE (s.created_at < now() - private.admin_session_days() AND private.is_admin_account(s.user_id))
    OR (s.created_at < now() - interval '1 day' AND s.aal IS DISTINCT FROM 'aal2');
  GET DIAGNOSTICS v_ended = ROW_COUNT;
  RETURN v_ended;
END;
$$;
REVOKE ALL ON FUNCTION private.end_old_sessions() FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule('old-sessions-end') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'old-sessions-end');
SELECT cron.schedule('old-sessions-end', '17 * * * *', 'SELECT private.end_old_sessions();');

-- The devices an account has used. The browser makes the name up itself and only its hash is kept.
CREATE TABLE IF NOT EXISTS private.member_devices (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  device TEXT NOT NULL,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, device)
);
-- Which device a session is on, and whether the member was told about it.
CREATE TABLE IF NOT EXISTS private.session_devices (
  session_id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  device TEXT,
  told_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_session_devices_user ON private.session_devices (user_id);
CREATE INDEX IF NOT EXISTS idx_session_devices_untold ON private.session_devices (session_id) WHERE told_at IS NULL;
REVOKE ALL ON private.member_devices, private.session_devices FROM PUBLIC, anon, authenticated;

-- Who is signed in today is not news.
INSERT INTO private.session_devices (session_id, user_id, told_at)
SELECT s.id, s.user_id, now() FROM auth.sessions s
ON CONFLICT (session_id) DO NOTHING;

CREATE OR REPLACE FUNCTION private.device_hash(p_device UUID)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT encode(sha256(convert_to(p_device::TEXT, 'UTF8')), 'hex') $$;
REVOKE ALL ON FUNCTION private.device_hash(UUID) FROM PUBLIC, anon, authenticated;

-- Raises for a caller whose session may not use the workspace; gives the session otherwise.
CREATE OR REPLACE FUNCTION private.my_session()
RETURNS UUID
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF private.session_refusal() IS NOT NULL THEN
    RAISE EXCEPTION 'Sign in first.' USING ERRCODE = '42501';
  END IF;
  RETURN (auth.jwt() ->> 'session_id')::UUID;
END;
$$;
REVOKE ALL ON FUNCTION private.my_session() FROM PUBLIC, anon, authenticated;

-- The website says once per sign-in which device it runs on. The first device of an account is no news.
CREATE OR REPLACE FUNCTION public.device_seen(p_device UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_session UUID := private.my_session();
  v_user UUID := auth.uid();
  v_device TEXT := private.device_hash(p_device);
  v_known BOOLEAN;
BEGIN
  IF p_device IS NULL THEN
    RAISE EXCEPTION 'No device.' USING ERRCODE = '22023';
  END IF;
  v_known := EXISTS (SELECT 1 FROM private.member_devices d WHERE d.user_id = v_user AND d.device = v_device)
    OR NOT EXISTS (SELECT 1 FROM private.session_devices o WHERE o.user_id = v_user AND o.session_id <> v_session);
  INSERT INTO private.session_devices (session_id, user_id, device, told_at)
  VALUES (v_session, v_user, v_device, CASE WHEN v_known THEN now() END)
  ON CONFLICT (session_id) DO UPDATE SET device = EXCLUDED.device;
  INSERT INTO private.member_devices (user_id, device) VALUES (v_user, v_device)
  ON CONFLICT (user_id, device) DO UPDATE SET last_seen_at = now();
END;
$$;
REVOKE ALL ON FUNCTION public.device_seen(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.device_seen(UUID) TO authenticated;

-- Sessions nobody was told about: a new device, or one that has not said for 5 minutes what it is (a program
-- that uses a stolen password does not say it).
CREATE OR REPLACE FUNCTION private.untold_sessions()
RETURNS TABLE (session_id UUID, user_id UUID)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT d.session_id, d.user_id FROM private.session_devices d WHERE d.told_at IS NULL
  UNION ALL
  SELECT s.id, s.user_id FROM auth.sessions s
  WHERE s.aal = 'aal2' AND s.created_at < now() - interval '5 minutes' AND s.created_at > now() - interval '2 days'
    AND NOT EXISTS (SELECT 1 FROM private.session_devices d WHERE d.session_id = s.id);
$$;
REVOKE ALL ON FUNCTION private.untold_sessions() FROM PUBLIC, anon, authenticated;

-- Takes them, each once, for the notification (prompt-push, action device_notice).
CREATE OR REPLACE FUNCTION public.claim_new_devices()
RETURNS TABLE (user_id UUID, user_agent TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM private.session_devices d
  WHERE d.told_at < now() - interval '1 day' AND NOT EXISTS (SELECT 1 FROM auth.sessions s WHERE s.id = d.session_id)
    -- The newest one stays, so that an account that was away is not taken for a new one.
    AND EXISTS (SELECT 1 FROM private.session_devices o WHERE o.user_id = d.user_id AND (o.told_at, o.session_id) > (d.told_at, d.session_id));
  RETURN QUERY
  WITH taken AS (
    INSERT INTO private.session_devices AS d (session_id, user_id, told_at)
    SELECT u.session_id, u.user_id, now() FROM private.untold_sessions() u
    ON CONFLICT (session_id) DO UPDATE SET told_at = now() WHERE d.told_at IS NULL
    RETURNING d.session_id, d.user_id
  )
  SELECT t.user_id, s.user_agent
  FROM taken t JOIN auth.sessions s ON s.id = t.session_id
  -- The first session of an account is no news either.
  WHERE EXISTS (SELECT 1 FROM private.session_devices o WHERE o.user_id = t.user_id AND o.session_id <> t.session_id);
END;
$$;
REVOKE ALL ON FUNCTION public.claim_new_devices() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_new_devices() TO service_role;

SELECT cron.unschedule('device-notice') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'device-notice');
SELECT cron.schedule(
  'device-notice',
  '* * * * *',
  $job$SELECT net.http_post(
    url := 'https://vtvxsofkpbtreuzprfxg.supabase.co/functions/v1/prompt-push?action=device_notice',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-dispatch-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'prompt_push_dispatch_secret')
    ),
    body := '{"action":"device_notice"}'::jsonb,
    timeout_milliseconds := 25000
  ) WHERE EXISTS (SELECT 1 FROM private.untold_sessions());$job$
);

-- Where am I signed in? No addresses and no places: they are wrong too often and frighten people.
CREATE OR REPLACE FUNCTION public.my_devices()
RETURNS TABLE (id UUID, user_agent TEXT, signed_in_at TIMESTAMPTZ, last_seen_at TIMESTAMPTZ, this_one BOOLEAN, code_entered BOOLEAN)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_session UUID := private.my_session();
BEGIN
  RETURN QUERY
  SELECT s.id, left(s.user_agent, 400), s.created_at, GREATEST(s.created_at, s.refreshed_at AT TIME ZONE 'UTC'),
         s.id = v_session, s.aal = 'aal2'
  FROM auth.sessions s WHERE s.user_id = auth.uid()
  ORDER BY s.id = v_session DESC, 4 DESC;
END;
$$;
REVOKE ALL ON FUNCTION public.my_devices() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_devices() TO authenticated;

-- Signs out one of the caller's other devices, or with NULL all of them, and stops their notifications.
CREATE OR REPLACE FUNCTION public.sign_out_devices(p_session UUID DEFAULT NULL)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_session UUID := private.my_session();
  v_user UUID := auth.uid();
  v_mine TEXT := (SELECT d.device FROM private.session_devices d WHERE d.session_id = v_session);
  v_gone INTEGER;
BEGIN
  DELETE FROM public.push_subscriptions p
  WHERE p.user_id = v_user AND CASE
    WHEN p_session IS NULL THEN p.device_id IS NULL OR private.device_hash(p.device_id) IS DISTINCT FROM v_mine
    ELSE p.device_id IS NOT NULL AND private.device_hash(p.device_id) IN (
      SELECT d.device FROM private.session_devices d WHERE d.session_id = p_session AND d.user_id = v_user AND d.device IS DISTINCT FROM v_mine)
    END;
  DELETE FROM auth.sessions s
  WHERE s.user_id = v_user AND s.id <> v_session AND (p_session IS NULL OR s.id = p_session);
  GET DIAGNOSTICS v_gone = ROW_COUNT;
  RETURN v_gone;
END;
$$;
REVOKE ALL ON FUNCTION public.sign_out_devices(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sign_out_devices(UUID) TO authenticated;
RESET lock_timeout;
