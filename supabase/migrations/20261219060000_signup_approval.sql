-- Admin approval for new sign-ups (security audit, finding F5).
--
-- Anyone with an email address could sign up and was a contributor at once:
-- they could read the team chat, their department's documents and the
-- feedback board, and upload. Now a self-service sign-up is held at the auth
-- level: auth.users.banned_until is set far in the future when the account is
-- created, so Supabase Auth issues it no session at all (no RLS, function,
-- storage, edge function or CLI access) until an admin approves it.
--   * public.hold_new_signup (BEFORE INSERT on auth.users) holds the account;
--     accounts created already confirmed (by an admin in the dashboard) are not held.
--   * public.record_signup_request (AFTER INSERT) adds a signup_requests row.
--   * list_signup_requests / decide_signup_request: admin list and decision
--     (approve lifts the hold and confirms the email; reject keeps the hold).
--   * claim_signup_notices + cron signup-approval-notice: prompt-push tells
--     admin devices about new requests every 5 minutes.
-- Existing accounts are not touched.

SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.signup_requests (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT,
  full_name TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by UUID,
  decided_at TIMESTAMPTZ,
  notified_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_signup_requests_status ON public.signup_requests (status, requested_at DESC);
ALTER TABLE public.signup_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.signup_requests FROM PUBLIC, anon, authenticated;

-- A far-future date, not the infinity value: Supabase Auth parses banned_until as a time.
CREATE OR REPLACE FUNCTION public.hold_new_signup()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.email_confirmed_at IS NULL
     AND NOT COALESCE(NEW.is_anonymous, false)
     AND NOT COALESCE(NEW.is_sso_user, false) THEN
    NEW.banned_until := TIMESTAMPTZ '2999-01-01 00:00:00+00';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.hold_new_signup() FROM PUBLIC, anon, authenticated;

-- Never blocks a sign-up: any error here is swallowed.
CREATE OR REPLACE FUNCTION public.record_signup_request()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.banned_until IS NOT NULL AND NEW.banned_until > now() THEN
    BEGIN
      INSERT INTO public.signup_requests (user_id, email, full_name)
      VALUES (NEW.id, NEW.email, NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''))
      ON CONFLICT (user_id) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.record_signup_request() FROM PUBLIC, anon, authenticated;

-- A held sign-up gets its profile only when an admin approves it, so pending
-- accounts appear in no member list, directory or leaderboard.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.banned_until IS NOT NULL AND NEW.banned_until > now() THEN
    RETURN NEW;
  END IF;
  PERFORM private.create_contributor_profile(NEW.id, NEW.email, NEW.raw_user_meta_data);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.create_contributor_profile(p_id UUID, p_email TEXT, p_meta JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, avatar_url, role, department, position_title, is_ceo)
  VALUES (
    p_id,
    p_email,
    COALESCE(NULLIF(trim(p_meta->>'full_name'), ''), split_part(p_email, '@', 1)),
    NULLIF(trim(p_meta->>'avatar_url'), ''),
    'contributor',
    'operations',
    'Contributor',
    false
  )
  ON CONFLICT (id) DO UPDATE
  SET
    email = COALESCE(EXCLUDED.email, public.profiles.email),
    full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name),
    avatar_url = COALESCE(NULLIF(trim(public.profiles.avatar_url), ''), NULLIF(trim(EXCLUDED.avatar_url), '')),
    role = public.profiles.role,
    department = public.profiles.department,
    position_title = public.profiles.position_title,
    is_ceo = public.profiles.is_ceo,
    updated_at = now();
END;
$$;
REVOKE ALL ON FUNCTION private.create_contributor_profile(UUID, TEXT, JSONB) FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_hold_signup ON auth.users;
CREATE TRIGGER on_auth_user_hold_signup
  BEFORE INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.hold_new_signup();
DROP TRIGGER IF EXISTS on_auth_user_signup_request ON auth.users;
CREATE TRIGGER on_auth_user_signup_request
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.record_signup_request();

-- Admin list: pending first, then the last 30 days of decisions.
CREATE OR REPLACE FUNCTION public.list_signup_requests()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (SELECT private.is_current_user_admin()) THEN
    RAISE EXCEPTION 'Only admins can review sign-ups' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'user_id', r.user_id,
      'email', r.email,
      'full_name', r.full_name,
      'requested_at', r.requested_at,
      'status', r.status,
      'decided_at', r.decided_at,
      'email_confirmed', u.email_confirmed_at IS NOT NULL
    ) ORDER BY (r.status = 'pending') DESC, r.requested_at DESC)
    FROM public.signup_requests r
    LEFT JOIN auth.users u ON u.id = r.user_id
    WHERE r.status = 'pending' OR r.decided_at > now() - interval '30 days'
  ), '[]'::JSONB);
END;
$$;
REVOKE ALL ON FUNCTION public.list_signup_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_signup_requests() TO authenticated;

CREATE OR REPLACE FUNCTION public.decide_signup_request(p_user_id UUID, p_decision TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status TEXT;
BEGIN
  IF NOT (SELECT private.is_current_user_admin()) THEN
    RAISE EXCEPTION 'Only admins can review sign-ups' USING ERRCODE = '42501';
  END IF;
  IF p_decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Decision must be approve or reject' USING ERRCODE = '22023';
  END IF;
  SELECT r.status INTO v_status FROM public.signup_requests r WHERE r.user_id = p_user_id FOR UPDATE;
  IF v_status IS NULL THEN
    RAISE EXCEPTION 'No sign-up request for this account' USING ERRCODE = 'P0002';
  END IF;

  IF p_decision = 'approve' THEN
    UPDATE auth.users u
    SET banned_until = NULL,
        email_confirmed_at = COALESCE(u.email_confirmed_at, now()),
        updated_at = now()
    WHERE u.id = p_user_id;
    PERFORM private.create_contributor_profile(u.id, u.email, u.raw_user_meta_data)
    FROM auth.users u WHERE u.id = p_user_id;
  ELSE
    UPDATE auth.users u
    SET banned_until = TIMESTAMPTZ '2999-01-01 00:00:00+00', updated_at = now()
    WHERE u.id = p_user_id;
  END IF;

  UPDATE public.signup_requests r
  SET status = CASE WHEN p_decision = 'approve' THEN 'approved' ELSE 'rejected' END,
      decided_by = auth.uid(),
      decided_at = now()
  WHERE r.user_id = p_user_id;
  RETURN jsonb_build_object('user_id', p_user_id, 'status', CASE WHEN p_decision = 'approve' THEN 'approved' ELSE 'rejected' END);
END;
$$;
REVOKE ALL ON FUNCTION public.decide_signup_request(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_signup_request(UUID, TEXT) TO authenticated;

-- prompt-push: pending requests not yet announced (marks them announced).
CREATE OR REPLACE FUNCTION public.claim_signup_notices()
RETURNS INTEGER
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH claimed AS (
    UPDATE public.signup_requests r
    SET notified_at = now()
    WHERE r.status = 'pending' AND r.notified_at IS NULL
    RETURNING 1
  )
  SELECT count(*)::INTEGER FROM claimed;
$$;
REVOKE ALL ON FUNCTION public.claim_signup_notices() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_signup_notices() TO service_role;

SELECT cron.unschedule('signup-approval-notice') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'signup-approval-notice');
SELECT cron.schedule(
  'signup-approval-notice',
  '2-59/5 * * * *',
  $job$SELECT net.http_post(
    url := 'https://vtvxsofkpbtreuzprfxg.supabase.co/functions/v1/prompt-push?action=signup_notice',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-dispatch-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'prompt_push_dispatch_secret')
    ),
    body := '{"action":"signup_notice"}'::jsonb,
    timeout_milliseconds := 25000
  );$job$
);
