-- A code or a passkey again before the actions that hurt most when an open screen falls into other hands
-- (docs/decisions/0074): giving or taking a position, making or copying an API key, deleting for good.
SET lock_timeout = '5s';

CREATE OR REPLACE FUNCTION private.code_lasts()
RETURNS INTERVAL
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT interval '15 minutes' $$;
REVOKE ALL ON FUNCTION private.code_lasts() FROM PUBLIC, anon, authenticated;

-- NULL: a second step was entered in this session in the last 15 minutes. Supabase Auth keeps the time of it.
-- An authenticator set up inside an open session does not count for a day, or whoever found the screen open would
-- set up their own and confirm with that. It counts when it was there as the session passed its second step.
-- The server's own authenticator stands for a passkey or a recovery code, which account-verify has checked.
CREATE OR REPLACE FUNCTION public.fresh_code_refusal(p_user UUID, p_session UUID)
RETURNS TEXT
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_at TIMESTAMPTZ;
  v_known BOOLEAN;
BEGIN
  SELECT c.updated_at,
         EXISTS (SELECT 1 FROM public.member_server_factors m WHERE m.user_id = s.user_id AND m.factor_id = s.factor_id)
           OR f.created_at < now() - interval '1 day'
           OR (f.created_at <= c.created_at AND f.created_at < s.created_at + interval '1 day')
  INTO v_at, v_known
  FROM auth.sessions s
  JOIN auth.mfa_amr_claims c ON c.session_id = s.id AND c.authentication_method = 'totp'
  LEFT JOIN auth.mfa_factors f ON f.id = s.factor_id AND f.user_id = s.user_id
  WHERE s.id = p_session AND s.user_id = p_user;
  IF v_at IS NULL OR v_at < now() - private.code_lasts() THEN
    RETURN 'confirm_needed';
  END IF;
  RETURN CASE WHEN v_known IS NOT TRUE THEN 'sign_in_again' END;
END;
$$;
REVOKE ALL ON FUNCTION public.fresh_code_refusal(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fresh_code_refusal(UUID, UUID) TO service_role;

-- Only for a person on the website. The server itself asks in its own functions, and scheduled jobs have no one to ask.
CREATE OR REPLACE FUNCTION private.code_is_fresh()
RETURNS BOOLEAN
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.fresh_code_refusal(NULLIF(auth.jwt() ->> 'sub', '')::UUID, NULLIF(auth.jwt() ->> 'session_id', '')::UUID) IS NULL;
$$;
REVOKE ALL ON FUNCTION private.code_is_fresh() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.code_is_fresh() TO authenticated;

CREATE OR REPLACE FUNCTION private.require_fresh_code()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_claims JSONB := auth.jwt();
  v_why TEXT;
BEGIN
  IF v_claims ->> 'role' IS DISTINCT FROM 'authenticated' THEN
    RETURN NULL;
  END IF;
  v_why := public.fresh_code_refusal(NULLIF(v_claims ->> 'sub', '')::UUID, NULLIF(v_claims ->> 'session_id', '')::UUID);
  IF v_why = 'sign_in_again' THEN
    RAISE EXCEPTION 'Your authenticator app was set up today. Sign out, sign in again, and then try once more.'
      USING ERRCODE = 'PT403', HINT = v_why;
  ELSIF v_why IS NOT NULL THEN
    RAISE EXCEPTION 'Confirm that it is you first.' USING ERRCODE = 'PT428', HINT = v_why;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.require_fresh_code() FROM PUBLIC, anon, authenticated;

-- On the tables, not in the functions: every way to a position goes through org_members, also the next one somebody
-- writes. The functions check who may before they write, so a wrong person still hears that and not a question.
DROP TRIGGER IF EXISTS trg_org_members_fresh_code ON public.org_members;
CREATE TRIGGER trg_org_members_fresh_code BEFORE INSERT OR UPDATE OR DELETE ON public.org_members
  FOR EACH STATEMENT EXECUTE FUNCTION private.require_fresh_code();
DROP TRIGGER IF EXISTS trg_cli_api_keys_fresh_code ON public.cli_api_keys;
CREATE TRIGGER trg_cli_api_keys_fresh_code BEFORE INSERT ON public.cli_api_keys
  FOR EACH STATEMENT EXECUTE FUNCTION private.require_fresh_code();
DROP TRIGGER IF EXISTS trg_corpus_uploads_fresh_code ON public.corpus_uploads;
CREATE TRIGGER trg_corpus_uploads_fresh_code BEFORE DELETE ON public.corpus_uploads
  FOR EACH STATEMENT EXECUTE FUNCTION private.require_fresh_code();
DROP TRIGGER IF EXISTS trg_audit_reference_fresh_code ON public.audit_reference_archives;
CREATE TRIGGER trg_audit_reference_fresh_code BEFORE DELETE ON public.audit_reference_archives
  FOR EACH STATEMENT EXECUTE FUNCTION private.require_fresh_code();

ALTER POLICY "Admins can delete corpus objects" ON storage.objects
  USING (bucket_id = 'corpus-archives' AND (SELECT private.is_current_user_admin()) AND (SELECT private.code_is_fresh()));
ALTER POLICY "Admins delete audit reference objects" ON storage.objects
  USING (bucket_id = 'corpus-audit-references' AND (SELECT private.is_current_user_admin()) AND (SELECT private.code_is_fresh()));
RESET lock_timeout;
