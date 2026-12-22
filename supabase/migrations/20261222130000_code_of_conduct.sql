-- Code of Conduct: the CEO publishes a text; every member reads it, gives a legal name and an
-- identity document, and signs before the workspace opens (docs/decisions/0025). Nothing is asked
-- until a first version is published. Safe to run twice.
SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.conduct_versions (
  version INTEGER PRIMARY KEY,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 160),
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 100 AND 60000),
  body_sha256 TEXT NOT NULL,
  published_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.conduct_signatures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version INTEGER NOT NULL REFERENCES public.conduct_versions(version),
  body_sha256 TEXT NOT NULL,
  legal_name TEXT NOT NULL CHECK (char_length(legal_name) BETWEEN 3 AND 120),
  signature_path TEXT NOT NULL,
  id_kind TEXT NOT NULL CHECK (id_kind IN ('national_id', 'passport', 'birth_certificate', 'student_id', 'other')),
  id_paths TEXT[] NOT NULL CHECK (cardinality(id_paths) BETWEEN 1 AND 3),
  signed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, version)
);
CREATE INDEX IF NOT EXISTS idx_conduct_signatures_version ON public.conduct_signatures (version);

-- Who opened whose identity document, and when.
CREATE TABLE IF NOT EXISTS public.identity_access_log (
  id BIGSERIAL PRIMARY KEY,
  viewer_id UUID NOT NULL,
  member_id UUID NOT NULL,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_identity_access_log_viewer ON public.identity_access_log (viewer_id, member_id, opened_at DESC);

-- Reached only through the functions below.
ALTER TABLE public.conduct_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conduct_signatures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.identity_access_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.conduct_versions, public.conduct_signatures, public.identity_access_log FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.identity_access_log_id_seq FROM PUBLIC, anon, authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('member-identity', 'member-identity', false, 10485760, ARRAY['image/jpeg', 'image/png', 'application/pdf'])
ON CONFLICT (id) DO UPDATE
SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION private.may_add_identity_file(p_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((SELECT auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    AND p_name ~ ('^' || (SELECT auth.uid())::TEXT || '/[0-9a-f-]{36}\.(png|jpg|pdf)$')
    AND (SELECT count(*) FROM storage.objects o
         WHERE o.bucket_id = 'member-identity' AND o.name LIKE (SELECT auth.uid())::TEXT || '/%') < 20;
$$;

-- A CEO may read a member's files for five minutes after opening the record, which is logged.
CREATE OR REPLACE FUNCTION private.may_read_identity_file(p_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (SELECT private.is_current_user_ceo())
    AND EXISTS (
      SELECT 1 FROM public.identity_access_log l
      WHERE l.viewer_id = (SELECT auth.uid())
        AND l.member_id::TEXT = split_part(p_name, '/', 1)
        AND l.opened_at > now() - interval '5 minutes'
    );
$$;
REVOKE ALL ON FUNCTION private.may_add_identity_file(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.may_read_identity_file(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.may_add_identity_file(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.may_read_identity_file(TEXT) TO authenticated, service_role;

DROP POLICY IF EXISTS "Members add own identity files" ON storage.objects;
CREATE POLICY "Members add own identity files" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'member-identity' AND private.may_add_identity_file(name));
DROP POLICY IF EXISTS "CEO reads identity files after a logged open" ON storage.objects;
CREATE POLICY "CEO reads identity files after a logged open" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'member-identity' AND private.may_read_identity_file(name));

-- True while no text is published, or once this member has signed the current one.
CREATE OR REPLACE FUNCTION private.conduct_signed(p_user UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.conduct_versions)
    OR EXISTS (
      SELECT 1 FROM public.conduct_signatures s
      WHERE s.user_id = p_user AND s.version = (SELECT max(v.version) FROM public.conduct_versions v)
    );
$$;
REVOKE ALL ON FUNCTION private.conduct_signed(UUID) FROM PUBLIC, anon, authenticated;

-- What the caller still has to do. The text comes along when it must be signed, or on request.
CREATE OR REPLACE FUNCTION public.my_conduct(p_with_text BOOLEAN DEFAULT false)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_now public.conduct_versions;
  v_mine public.conduct_signatures;
  v_required BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_now FROM public.conduct_versions ORDER BY version DESC LIMIT 1;
  IF v_now.version IS NULL THEN
    RETURN jsonb_build_object('required', false, 'version', NULL);
  END IF;
  SELECT * INTO v_mine FROM public.conduct_signatures WHERE user_id = v_uid ORDER BY version DESC LIMIT 1;
  v_required := v_mine.version IS DISTINCT FROM v_now.version;
  RETURN jsonb_build_object(
    'required', v_required,
    'version', v_now.version,
    'title', v_now.title,
    'body', CASE WHEN v_required OR p_with_text THEN v_now.body END,
    'published_at', v_now.published_at,
    'needs_identity', v_mine.id IS NULL,
    'signed_version', v_mine.version,
    'signed_at', v_mine.signed_at,
    'legal_name', v_mine.legal_name
  );
END;
$$;
REVOKE ALL ON FUNCTION public.my_conduct(BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_conduct(BOOLEAN) TO authenticated;

-- Signs the current text. A member who gave an identity document before does not give it again.
CREATE OR REPLACE FUNCTION public.sign_conduct(
  p_version INTEGER, p_legal_name TEXT, p_signature_path TEXT, p_id_kind TEXT DEFAULT NULL, p_id_paths TEXT[] DEFAULT NULL
)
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
  v_kind TEXT := p_id_kind;
  v_paths TEXT[] := p_id_paths;
  v_check TEXT[];
BEGIN
  IF v_uid IS NULL OR COALESCE(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' THEN
    RAISE EXCEPTION 'Enter the code from your authenticator app first' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_now FROM public.conduct_versions ORDER BY version DESC LIMIT 1;
  IF v_now.version IS NULL OR v_now.version IS DISTINCT FROM p_version THEN
    RAISE EXCEPTION 'The Code of Conduct has changed. Reload the page and read the new text' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_name) NOT BETWEEN 3 AND 120 THEN
    RAISE EXCEPTION 'Write your full name as it is on your document' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_before FROM public.conduct_signatures WHERE user_id = v_uid ORDER BY version DESC LIMIT 1;
  IF v_before.version = v_now.version THEN
    RETURN jsonb_build_object('signed_version', v_before.version, 'signed_at', v_before.signed_at);
  END IF;
  v_check := ARRAY[p_signature_path];
  IF v_before.id IS NULL THEN
    IF v_kind IS NULL OR COALESCE(cardinality(v_paths), 0) NOT BETWEEN 1 AND 3 THEN
      RAISE EXCEPTION 'Add a photo or PDF of your identity document' USING ERRCODE = '22023';
    END IF;
    v_check := v_check || v_paths;
  ELSE
    v_kind := v_before.id_kind;
    v_paths := v_before.id_paths;
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(v_check) f
    WHERE f IS NULL OR split_part(f, '/', 1) <> v_uid::TEXT
       OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'member-identity' AND o.name = f)
  ) THEN
    RAISE EXCEPTION 'A file did not arrive. Please try again' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.conduct_signatures (user_id, version, body_sha256, legal_name, signature_path, id_kind, id_paths)
  VALUES (v_uid, v_now.version, v_now.body_sha256, v_name, p_signature_path, v_kind, v_paths)
  ON CONFLICT (user_id, version) DO NOTHING;
  RETURN jsonb_build_object('signed_version', v_now.version, 'signed_at', now());
END;
$$;
REVOKE ALL ON FUNCTION public.sign_conduct(INTEGER, TEXT, TEXT, TEXT, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sign_conduct(INTEGER, TEXT, TEXT, TEXT, TEXT[]) TO authenticated;

-- A new version is a new row; earlier texts and signatures stay as they were.
CREATE OR REPLACE FUNCTION public.publish_conduct(p_title TEXT, p_body TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_version INTEGER;
  v_body TEXT := trim(COALESCE(p_body, ''));
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can publish the Code of Conduct' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_body) NOT BETWEEN 100 AND 60000 OR char_length(trim(COALESCE(p_title, ''))) NOT BETWEEN 3 AND 160 THEN
    RAISE EXCEPTION 'The text needs a title and 100 to 60,000 characters' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('publish_conduct'));
  IF v_body = (SELECT v.body FROM public.conduct_versions v ORDER BY v.version DESC LIMIT 1) THEN
    RAISE EXCEPTION 'This text is already published' USING ERRCODE = '22023';
  END IF;
  SELECT COALESCE(max(v.version), 0) + 1 INTO v_version FROM public.conduct_versions v;
  INSERT INTO public.conduct_versions (version, title, body, body_sha256, published_by)
  VALUES (v_version, trim(p_title), v_body, encode(sha256(convert_to(v_body, 'UTF8')), 'hex'), auth.uid());
  RETURN v_version;
END;
$$;
REVOKE ALL ON FUNCTION public.publish_conduct(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.publish_conduct(TEXT, TEXT) TO authenticated;

-- The CEO opens a member's signed record; the opening is written down first.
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
    RAISE EXCEPTION 'Only the CEO can open identity documents' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_row FROM public.conduct_signatures WHERE user_id = p_user_id ORDER BY version DESC LIMIT 1;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'This member has not signed yet' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.identity_access_log (viewer_id, member_id) VALUES (auth.uid(), p_user_id);
  RETURN jsonb_build_object('legal_name', v_row.legal_name, 'id_kind', v_row.id_kind, 'id_paths', v_row.id_paths,
    'signature_path', v_row.signature_path, 'version', v_row.version, 'signed_at', v_row.signed_at);
END;
$$;
REVOKE ALL ON FUNCTION public.open_member_identity(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.open_member_identity(UUID) TO authenticated;
