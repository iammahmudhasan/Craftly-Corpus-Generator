-- Account recovery without an admin (docs/decisions/0021): password, emailed code, a waiting time
-- in which the member can stop it, another emailed code, then the second step is set up again.
-- Safe to run twice.
SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.member_account_recoveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'done', 'stopped', 'expired')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ready_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  closed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_member_account_recoveries_waiting
  ON public.member_account_recoveries (user_id) WHERE status = 'waiting';

-- Limits for the emailed codes: how many were sent today, and wrong tries on the last one.
CREATE TABLE IF NOT EXISTS public.member_recovery_mails (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  day_start TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent INTEGER NOT NULL DEFAULT 0,
  sent_at TIMESTAMPTZ,
  tries INTEGER NOT NULL DEFAULT 0
);

ALTER TABLE public.member_account_recoveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_recovery_mails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.member_account_recoveries, public.member_recovery_mails FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.member_account_recoveries, public.member_recovery_mails TO service_role;
-- The website warns a signed-in member about a recovery of their own account.
GRANT SELECT ON TABLE public.member_account_recoveries TO authenticated;
DROP POLICY IF EXISTS "Members see their own recoveries" ON public.member_account_recoveries;
CREATE POLICY "Members see their own recoveries" ON public.member_account_recoveries
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

-- One code a minute and five a day.
CREATE OR REPLACE FUNCTION public.claim_recovery_mail(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.member_recovery_mails (user_id) VALUES (p_user_id) ON CONFLICT (user_id) DO NOTHING;
  UPDATE public.member_recovery_mails m
  SET sent = CASE WHEN m.day_start < now() - interval '1 day' THEN 1 ELSE m.sent + 1 END,
      day_start = CASE WHEN m.day_start < now() - interval '1 day' THEN now() ELSE m.day_start END,
      sent_at = now(),
      tries = 0
  WHERE m.user_id = p_user_id
    AND (m.sent_at IS NULL OR m.sent_at < now() - interval '1 minute')
    AND (m.sent < 5 OR m.day_start < now() - interval '1 day');
  RETURN FOUND;
END;
$$;

-- A mail that could not be sent does not count.
CREATE OR REPLACE FUNCTION public.release_recovery_mail(p_user_id UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.member_recovery_mails SET sent = GREATEST(sent - 1, 0), sent_at = NULL WHERE user_id = p_user_id;
$$;

-- Counted before the code is checked, so parallel guesses cannot get past five.
CREATE OR REPLACE FUNCTION public.claim_recovery_try(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.member_recovery_mails m SET tries = m.tries + 1
  WHERE m.user_id = p_user_id AND m.tries < 5 AND m.sent_at > now() - interval '30 minutes';
  RETURN FOUND;
END;
$$;

-- 24 hours for contributors, 72 for admins; it can then be finished for seven days.
CREATE OR REPLACE FUNCTION public.start_account_recovery(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_wait INTERVAL := interval '24 hours';
  v_new INTEGER;
  v_admins UUID[];
  v_row public.member_account_recoveries;
BEGIN
  -- The same people as in private.is_current_user_admin().
  SELECT array_agg(p.id) INTO v_admins FROM public.profiles p
  WHERE lower(trim(p.role)) = 'admin' OR p.is_ceo = true
    OR lower(trim(p.position_title)) IN ('ceo', 'chief executive officer', 'interim ceo', 'chairman');
  IF p_user_id = ANY (v_admins) THEN
    v_wait := interval '72 hours';
  ELSE
    v_admins := NULL;
  END IF;
  UPDATE public.member_account_recoveries SET status = 'expired', closed_at = now()
  WHERE user_id = p_user_id AND status = 'waiting' AND expires_at < now();
  INSERT INTO public.member_account_recoveries (user_id, ready_at, expires_at)
  VALUES (p_user_id, now() + v_wait, now() + v_wait + interval '7 days')
  ON CONFLICT (user_id) WHERE status = 'waiting' DO NOTHING;
  GET DIAGNOSTICS v_new = ROW_COUNT;
  SELECT * INTO v_row FROM public.member_account_recoveries WHERE user_id = p_user_id AND status = 'waiting';
  RETURN jsonb_build_object('ready_at', v_row.ready_at, 'expires_at', v_row.expires_at, 'is_new', v_new = 1,
    'other_admins', to_jsonb(array_remove(COALESCE(v_admins, '{}'), p_user_id)));
END;
$$;

-- Removes every second step and signs out every other session; the caller then sets up a new app.
-- A normal verified sign-in since the start means the member is not locked out: that stops it.
CREATE OR REPLACE FUNCTION public.finish_account_recovery(p_user_id UUID, p_session_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.member_account_recoveries;
BEGIN
  SELECT * INTO v_row FROM public.member_account_recoveries
  WHERE user_id = p_user_id AND status = 'waiting' FOR UPDATE;
  IF v_row.id IS NULL OR v_row.expires_at < now() THEN RETURN 'none'; END IF;
  IF v_row.ready_at > now() THEN RETURN 'not_ready'; END IF;
  IF EXISTS (
    SELECT 1 FROM auth.sessions s JOIN auth.mfa_amr_claims a ON a.session_id = s.id
    WHERE s.user_id = p_user_id AND a.authentication_method = 'totp' AND a.updated_at > v_row.started_at
  ) THEN
    UPDATE public.member_account_recoveries SET status = 'stopped', closed_at = now() WHERE id = v_row.id;
    RETURN 'signed_in';
  END IF;
  DELETE FROM public.member_passkeys WHERE user_id = p_user_id;
  DELETE FROM public.member_recovery_codes WHERE user_id = p_user_id;
  DELETE FROM public.member_passkey_challenges WHERE user_id = p_user_id;
  DELETE FROM public.member_server_factors WHERE user_id = p_user_id;
  DELETE FROM auth.mfa_factors WHERE user_id = p_user_id;
  DELETE FROM auth.sessions WHERE user_id = p_user_id AND id IS DISTINCT FROM p_session_id;
  UPDATE public.member_account_recoveries SET status = 'done', closed_at = now() WHERE id = v_row.id;
  RETURN 'done';
END;
$$;

DO $do$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['claim_recovery_mail(uuid)', 'release_recovery_mail(uuid)', 'claim_recovery_try(uuid)', 'start_account_recovery(uuid)', 'finish_account_recovery(uuid,uuid)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon, authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || f || ' TO service_role';
  END LOOP;
END;
$do$;
