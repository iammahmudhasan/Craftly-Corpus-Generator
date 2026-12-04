-- Dedicated Admin-Only Audit Reference Archives Table & Private Bucket
-- Isolated completely from `public.corpus_uploads` and `corpus-archives` so reference .zip files
-- never appear in Active/Training/Trash or contributor upload views and never inflate archive counts.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'corpus-audit-references',
  'corpus-audit-references',
  false,
  33554432,
  ARRAY['application/zip', 'application/x-zip-compressed', 'application/octet-stream', 'multipart/x-zip']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = 33554432,
  allowed_mime_types = ARRAY['application/zip', 'application/x-zip-compressed', 'application/octet-stream', 'multipart/x-zip'];

CREATE TABLE IF NOT EXISTS public.audit_reference_archives (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  uploaded_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  original_filename TEXT NOT NULL,
  storage_path TEXT NOT NULL UNIQUE,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 33554432),
  sha256 TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/zip',
  notes TEXT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_audit_ref_zip_path CHECK (
    storage_path !~ '(^|/)\.\.(/|$)'
    AND lower(storage_path) LIKE '%.zip'
    AND lower(original_filename) LIKE '%.zip'
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_audit_reference_archives_single_active
  ON public.audit_reference_archives(is_active)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_audit_reference_archives_created_at
  ON public.audit_reference_archives(created_at DESC);

REVOKE ALL ON public.audit_reference_archives FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.audit_reference_archives TO authenticated;
GRANT ALL ON public.audit_reference_archives TO service_role;

ALTER TABLE public.audit_reference_archives ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage audit reference archives select" ON public.audit_reference_archives;
CREATE POLICY "Admins manage audit reference archives select"
  ON public.audit_reference_archives
  FOR SELECT
  TO authenticated
  USING ((select private.is_current_user_admin()));

DROP POLICY IF EXISTS "Admins manage audit reference archives insert" ON public.audit_reference_archives;
CREATE POLICY "Admins manage audit reference archives insert"
  ON public.audit_reference_archives
  FOR INSERT
  TO authenticated
  WITH CHECK ((select private.is_current_user_admin()));

DROP POLICY IF EXISTS "Admins manage audit reference archives update" ON public.audit_reference_archives;
CREATE POLICY "Admins manage audit reference archives update"
  ON public.audit_reference_archives
  FOR UPDATE
  TO authenticated
  USING ((select private.is_current_user_admin()))
  WITH CHECK ((select private.is_current_user_admin()));

DROP POLICY IF EXISTS "Admins manage audit reference archives delete" ON public.audit_reference_archives;
CREATE POLICY "Admins manage audit reference archives delete"
  ON public.audit_reference_archives
  FOR DELETE
  TO authenticated
  USING ((select private.is_current_user_admin()));

DROP POLICY IF EXISTS "Admins select audit reference objects" ON storage.objects;
CREATE POLICY "Admins select audit reference objects"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'corpus-audit-references'
    AND (select private.is_current_user_admin())
  );

DROP POLICY IF EXISTS "Admins insert audit reference objects" ON storage.objects;
CREATE POLICY "Admins insert audit reference objects"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'corpus-audit-references'
    AND (select private.is_current_user_admin())
  );

DROP POLICY IF EXISTS "Admins update audit reference objects" ON storage.objects;
CREATE POLICY "Admins update audit reference objects"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'corpus-audit-references'
    AND (select private.is_current_user_admin())
  )
  WITH CHECK (
    bucket_id = 'corpus-audit-references'
    AND (select private.is_current_user_admin())
  );

DROP POLICY IF EXISTS "Admins delete audit reference objects" ON storage.objects;
CREATE POLICY "Admins delete audit reference objects"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'corpus-audit-references'
    AND (select private.is_current_user_admin())
  );
