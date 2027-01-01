-- Signing in with a passkey alone (docs/decisions/0076).
-- The time of the last question this passkey answered to sign in. Members cannot read the table.
SET lock_timeout = '5s';
ALTER TABLE public.member_passkeys ADD COLUMN IF NOT EXISTS signin_made_at TIMESTAMPTZ;

-- Takes an answer that account-verify has checked. Once: the same answer again, or one to an earlier question, is false.
-- One statement, so two copies at the same moment cannot both pass.
CREATE OR REPLACE FUNCTION public.take_passkey_signin(p_passkey UUID, p_made_at TIMESTAMPTZ, p_counter BIGINT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.member_passkeys p
  SET signin_made_at = p_made_at, counter = p_counter, last_used_at = now()
  WHERE p.id = p_passkey AND (p.signin_made_at IS NULL OR p.signin_made_at < p_made_at);
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.take_passkey_signin(UUID, TIMESTAMPTZ, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.take_passkey_signin(UUID, TIMESTAMPTZ, BIGINT) TO service_role;
RESET lock_timeout;
