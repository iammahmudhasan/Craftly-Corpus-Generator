-- Passkeys and recovery codes as a second sign-in step (docs/decisions/0020).
-- Only the edge function account-verify (service role) reads or writes these tables.
-- Safe to run twice.
SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.member_passkeys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  counter BIGINT NOT NULL DEFAULT 0,
  transports TEXT[] NOT NULL DEFAULT '{}',
  rp_id TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_member_passkeys_user ON public.member_passkeys (user_id);

-- SHA-256 of each code; the codes themselves are shown once and never stored.
CREATE TABLE IF NOT EXISTS public.member_recovery_codes (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  used_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, code_hash)
);

-- One challenge per member and purpose; it is deleted when it is answered.
CREATE TABLE IF NOT EXISTS public.member_passkey_challenges (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('register', 'login')),
  challenge TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, kind)
);

-- The authenticator the server holds for a member: after it has checked a passkey or a recovery
-- code, the function enters this factor's code, so Supabase Auth itself verifies the session.
CREATE TABLE IF NOT EXISTS public.member_server_factors (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  factor_id UUID NOT NULL,
  secret TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DO $do$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['member_passkeys', 'member_recovery_codes', 'member_passkey_challenges', 'member_server_factors'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO service_role', t);
  END LOOP;
END;
$do$;

-- For a member who lost the phone, every passkey and every recovery code. Run by the project owner:
--   SELECT private.reset_member_verification('<user id>');
-- It signs the member out everywhere; at the next sign-in they set everything up again.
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
  DELETE FROM auth.mfa_factors WHERE user_id = p_user_id;
  GET DIAGNOSTICS v_factors = ROW_COUNT;
  DELETE FROM auth.sessions WHERE user_id = p_user_id;
  RETURN jsonb_build_object('ok', true, 'factors_removed', v_factors);
END;
$$;
REVOKE ALL ON FUNCTION private.reset_member_verification(UUID) FROM PUBLIC, anon, authenticated, service_role;
