-- The Code of Conduct is signed with a name and a drawn signature. No identity document is asked
-- for or accepted any more. The document columns stay, no longer filled.
SET lock_timeout = '3s';

ALTER TABLE public.conduct_signatures ALTER COLUMN id_kind DROP NOT NULL, ALTER COLUMN id_paths DROP NOT NULL;

UPDATE storage.buckets SET allowed_mime_types = ARRAY['image/png'], file_size_limit = 2097152 WHERE id = 'member-identity';

CREATE OR REPLACE FUNCTION private.may_add_identity_file(p_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((SELECT auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    AND p_name ~ ('^' || (SELECT auth.uid())::TEXT || '/[0-9a-f-]{36}\.png$')
    AND (SELECT count(*) FROM storage.objects o
         WHERE o.bucket_id = 'member-identity' AND o.name LIKE (SELECT auth.uid())::TEXT || '/%') < 20;
$$;

DROP FUNCTION IF EXISTS public.sign_conduct(INTEGER, TEXT, TEXT, TEXT, TEXT[]);
CREATE OR REPLACE FUNCTION public.sign_conduct(p_version INTEGER, p_legal_name TEXT, p_signature_path TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_now public.conduct_versions;
  v_before public.conduct_signatures;
  v_name TEXT := regexp_replace(trim(COALESCE(p_legal_name, '')), '\s+', ' ', 'g');
BEGIN
  IF v_uid IS NULL OR COALESCE(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' THEN
    RAISE EXCEPTION 'Enter the code from your authenticator app first' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_before FROM public.conduct_signatures WHERE user_id = v_uid ORDER BY version DESC LIMIT 1;
  IF v_before.id IS NOT NULL THEN
    RETURN jsonb_build_object('signed_version', v_before.version, 'signed_at', v_before.signed_at);
  END IF;
  SELECT * INTO v_now FROM public.conduct_versions ORDER BY version DESC LIMIT 1;
  IF v_now.version IS NULL OR v_now.version IS DISTINCT FROM p_version THEN
    RAISE EXCEPTION 'The Code of Conduct has changed. Reload the page and read the new text' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_name) NOT BETWEEN 3 AND 120 THEN
    RAISE EXCEPTION 'Write your full name' USING ERRCODE = '22023';
  END IF;
  IF p_signature_path IS NULL OR split_part(p_signature_path, '/', 1) <> v_uid::TEXT
     OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'member-identity' AND o.name = p_signature_path) THEN
    RAISE EXCEPTION 'Your signature did not arrive. Please try again' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.conduct_signatures (user_id, version, body_sha256, legal_name, signature_path)
  VALUES (v_uid, v_now.version, v_now.body_sha256, v_name, p_signature_path)
  ON CONFLICT (user_id, version) DO NOTHING;
  RETURN jsonb_build_object('signed_version', v_now.version, 'signed_at', now());
END;
$$;
REVOKE ALL ON FUNCTION public.sign_conduct(INTEGER, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sign_conduct(INTEGER, TEXT, TEXT) TO authenticated;

-- A CEO opens a member's signature; the opening is written down first.
CREATE OR REPLACE FUNCTION public.open_member_identity(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.conduct_signatures;
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can open signatures' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_row FROM public.conduct_signatures WHERE user_id = p_user_id ORDER BY version DESC LIMIT 1;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'This member has not signed yet' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.identity_access_log (viewer_id, member_id) VALUES (auth.uid(), p_user_id);
  RETURN jsonb_build_object('legal_name', v_row.legal_name, 'signature_path', v_row.signature_path,
    'version', v_row.version, 'signed_at', v_row.signed_at);
END;
$$;
