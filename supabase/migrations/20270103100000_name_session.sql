-- A session that account-verify opens for a passkey gets the name of the member's browser (docs/decisions/0081).
-- The gateway refuses a secret API key from a browser's User-Agent, so the function cannot send it along any more.
CREATE OR REPLACE FUNCTION public.name_session(p_user UUID, p_session UUID, p_user_agent TEXT)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH named AS (
    UPDATE auth.sessions s SET user_agent = left(p_user_agent, 400)
    WHERE s.id = p_session AND s.user_id = p_user AND s.created_at > now() - interval '2 minutes' AND NULLIF(btrim(p_user_agent), '') IS NOT NULL
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM named);
$$;
REVOKE ALL ON FUNCTION public.name_session(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.name_session(UUID, UUID, TEXT) TO service_role;
