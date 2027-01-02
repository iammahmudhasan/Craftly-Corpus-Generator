-- Who finds an open screen cannot swap the authenticator app (docs/decisions/0082). Supabase Auth lets every session with
-- two steps add and remove one, however long ago the code was entered. Safe to run twice.
SET lock_timeout = '3s';

-- A second step of this member in the last 15 minutes: in the given session, or in any. The code of a new authenticator
-- counts too: it could only be added with one.
CREATE OR REPLACE FUNCTION private.second_step_is_fresh(p_user UUID, p_session UUID DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.sessions s JOIN auth.mfa_amr_claims c ON c.session_id = s.id AND c.authentication_method = 'totp'
    WHERE s.user_id = p_user AND (p_session IS NULL OR s.id = p_session) AND c.updated_at >= now() - private.code_lasts());
$$;
REVOKE ALL ON FUNCTION private.second_step_is_fresh(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- The page asks this first, so the question for the code comes before the new QR code and not after it.
CREATE OR REPLACE FUNCTION public.before_new_authenticator()
RETURNS VOID
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.second_step_is_fresh(auth.uid(), NULLIF(auth.jwt() ->> 'session_id', '')::UUID) THEN
    RAISE EXCEPTION 'Confirm that it is you first.' USING ERRCODE = 'PT428', HINT = 'confirm_needed';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.before_new_authenticator() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.before_new_authenticator() TO authenticated;

-- Supabase Auth writes this table itself and does not say for which session, so any session of the member counts here.
-- The first authenticator of an account needs nothing: there is no code yet. One that was never finished is nobody's.
CREATE OR REPLACE FUNCTION private.guard_authenticators()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF COALESCE(current_setting('craftly.authenticators', true), '') = 'reset'      -- account recovery
     OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.user_id)           -- the whole account goes
     OR (TG_OP = 'UPDATE' AND NOT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = OLD.user_id AND f.id <> OLD.id AND f.status::TEXT = 'verified'))
     OR private.second_step_is_fresh(OLD.user_id) THEN
    RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  RAISE EXCEPTION 'Confirm that it is you first.' USING ERRCODE = 'PT428', HINT = 'confirm_needed',
    DETAIL = 'An authenticator is added or removed only within 15 minutes of a second step. The owner: private.reset_member_verification.';
END;
$$;
REVOKE ALL ON FUNCTION private.guard_authenticators() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_mfa_factors_guard_removal ON auth.mfa_factors;
CREATE TRIGGER trg_mfa_factors_guard_removal BEFORE DELETE ON auth.mfa_factors
  FOR EACH ROW WHEN (OLD.status::TEXT = 'verified') EXECUTE FUNCTION private.guard_authenticators();
DROP TRIGGER IF EXISTS trg_mfa_factors_guard_new ON auth.mfa_factors;
CREATE TRIGGER trg_mfa_factors_guard_new BEFORE UPDATE OF status ON auth.mfa_factors
  FOR EACH ROW WHEN (NEW.status::TEXT = 'verified' AND OLD.status::TEXT IS DISTINCT FROM 'verified') EXECUTE FUNCTION private.guard_authenticators();

-- As before, and both say that they reset the second step.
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
  PERFORM set_config('craftly.authenticators', 'reset', true);
  DELETE FROM auth.mfa_factors WHERE user_id = p_user_id;
  PERFORM set_config('craftly.authenticators', '', true);
  DELETE FROM auth.sessions WHERE user_id = p_user_id AND id IS DISTINCT FROM p_session_id;
  UPDATE public.member_account_recoveries SET status = 'done', closed_at = now() WHERE id = v_row.id;
  RETURN 'done';
END;
$$;

CREATE OR REPLACE FUNCTION private.reset_member_verification(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_factors INTEGER;
BEGIN
  DELETE FROM public.member_passkeys WHERE user_id = p_user_id;
  DELETE FROM public.member_recovery_codes WHERE user_id = p_user_id;
  DELETE FROM public.member_passkey_challenges WHERE user_id = p_user_id;
  DELETE FROM public.member_server_factors WHERE user_id = p_user_id;
  PERFORM set_config('craftly.authenticators', 'reset', true);
  DELETE FROM auth.mfa_factors WHERE user_id = p_user_id;
  GET DIAGNOSTICS v_factors = ROW_COUNT;
  PERFORM set_config('craftly.authenticators', '', true);
  DELETE FROM auth.sessions WHERE user_id = p_user_id;
  RETURN jsonb_build_object('ok', true, 'factors_removed', v_factors);
END;
$$;

RESET lock_timeout;
