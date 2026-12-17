-- Staging cleanup that works: why 90 copies and 29 rejected archives were left behind.
-- Design: docs/decisions/0008-staging-cleanup.md
--
-- 1. Since 20261203231500 only admins may DELETE in corpus-archives, so the
--    browser's cleanup of its own staging objects (after a duplicate, a rejection
--    or a cancel) has been a silent no-op for every contributor. Owners may now
--    delete their own `.staging_*.zip` objects, and only while no corpus_uploads
--    row points at them. Archives (`corpus_NNNNNN.zip`) stay admin-only.
-- 2. corpus_uploads.storage_path had no index; every "is this path referenced?"
--    check scanned the table.
-- 3. Recovery can re-examine needs_attention objects on an admin run, and treats a
--    new object at an already-recorded path as new (staging paths are now keyed by
--    file hash, so a later upload of the same file reuses the same path).

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_storage_path
  ON public.corpus_uploads (storage_path);

CREATE OR REPLACE FUNCTION private.is_unreferenced_staging_object(p_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_name ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/\.staging_[^/]+\.zip$'
     AND NOT EXISTS (SELECT 1 FROM public.corpus_uploads u WHERE u.storage_path = p_name);
$$;
REVOKE ALL ON FUNCTION private.is_unreferenced_staging_object(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_unreferenced_staging_object(TEXT) TO authenticated, service_role;

DROP POLICY IF EXISTS "Owners delete own unreferenced staging objects" ON storage.objects;
CREATE POLICY "Owners delete own unreferenced staging objects"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'corpus-archives'
    AND lower((storage.foldername(name))[1]) = lower((SELECT auth.uid())::text)
    AND private.is_unreferenced_staging_object(name)
  );

DROP FUNCTION IF EXISTS public.list_recoverable_staged_uploads(INTEGER, INTEGER);
-- Unreferenced browser staging objects old enough that their upload has given up.
-- needs_attention rows wait for an admin (p_include_needs_attention re-examines
-- them); failed rows are retried up to 5 times; a newer object at a recorded path
-- is a new upload.
CREATE OR REPLACE FUNCTION public.list_recoverable_staged_uploads(
  p_min_age_minutes INTEGER DEFAULT 20,
  p_limit INTEGER DEFAULT 10,
  p_include_needs_attention BOOLEAN DEFAULT false
)
RETURNS TABLE (
  storage_path TEXT,
  owner_id UUID,
  size_bytes BIGINT,
  object_created_at TIMESTAMPTZ,
  attempts INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT o.name, split_part(o.name, '/', 1)::UUID, NULLIF(o.metadata->>'size', '')::BIGINT, o.created_at,
         CASE WHEN r.object_created_at IS DISTINCT FROM o.created_at THEN 0 ELSE COALESCE(r.attempts, 0) END
  FROM storage.objects o
  LEFT JOIN public.staged_upload_recoveries r ON r.storage_path = o.name
  WHERE o.bucket_id = 'corpus-archives'
    AND o.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/\.staging_[^/]+\.zip$'
    AND o.created_at <= now() - make_interval(mins => LEAST(GREATEST(COALESCE(p_min_age_minutes, 20), 15), 525600))
    AND NOT EXISTS (SELECT 1 FROM public.corpus_uploads u WHERE u.storage_path = o.name)
    AND (
      r.storage_path IS NULL
      OR r.object_created_at IS DISTINCT FROM o.created_at
      OR (r.status = 'failed' AND r.attempts < 5)
      OR (COALESCE(p_include_needs_attention, false) AND r.status = 'needs_attention')
    )
  ORDER BY o.created_at ASC, o.name ASC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 10), 1), 50);
$$;
REVOKE ALL ON FUNCTION public.list_recoverable_staged_uploads(INTEGER, INTEGER, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_recoverable_staged_uploads(INTEGER, INTEGER, BOOLEAN) TO service_role;

-- Records one recovery outcome, then resolves upload diagnostics whose every
-- failed file is now an active archive. A new object at a recorded path restarts
-- the attempt count.
CREATE OR REPLACE FUNCTION public.record_staged_upload_recovery(
  p_storage_path TEXT,
  p_owner_id UUID,
  p_size BIGINT,
  p_sha256 TEXT,
  p_status TEXT,
  p_detail TEXT,
  p_upload_id UUID,
  p_corpus_seq INTEGER,
  p_object_created_at TIMESTAMPTZ
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_resolved INTEGER := 0;
BEGIN
  INSERT INTO public.staged_upload_recoveries AS r (
    storage_path, owner_id, file_size_bytes, sha256, status, detail, upload_id, corpus_seq, object_created_at
  ) VALUES (
    p_storage_path, p_owner_id, p_size, p_sha256, p_status, left(p_detail, 1000), p_upload_id, p_corpus_seq, p_object_created_at
  )
  ON CONFLICT (storage_path) DO UPDATE SET
    sha256 = COALESCE(EXCLUDED.sha256, r.sha256),
    status = EXCLUDED.status,
    detail = EXCLUDED.detail,
    upload_id = CASE WHEN r.object_created_at IS DISTINCT FROM EXCLUDED.object_created_at
                     THEN EXCLUDED.upload_id ELSE COALESCE(EXCLUDED.upload_id, r.upload_id) END,
    corpus_seq = CASE WHEN r.object_created_at IS DISTINCT FROM EXCLUDED.object_created_at
                      THEN EXCLUDED.corpus_seq ELSE COALESCE(EXCLUDED.corpus_seq, r.corpus_seq) END,
    file_size_bytes = COALESCE(EXCLUDED.file_size_bytes, r.file_size_bytes),
    attempts = CASE WHEN r.object_created_at IS DISTINCT FROM EXCLUDED.object_created_at
                    THEN 1 ELSE r.attempts + 1 END,
    object_created_at = EXCLUDED.object_created_at,
    updated_at = now();

  IF p_status IN ('recovered', 'duplicate_copy') THEN
    WITH done AS (
      SELECT d.id
      FROM public.upload_diagnostics d
      WHERE d.status = 'open'
        AND d.stage = 'db_commit'
        AND jsonb_typeof(d.sample_items) = 'array'
        AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(d.sample_items) x WHERE x->>'file_sha256' = p_sha256
        )
        AND NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(d.sample_items) x
          WHERE NOT EXISTS (
            SELECT 1 FROM public.corpus_uploads u
            WHERE u.sha256 = x->>'file_sha256' AND u.is_trashed = false AND u.status <> 'failed'
          )
        )
    )
    UPDATE public.upload_diagnostics d
    SET status = 'resolved',
        resolution_note = 'Recovered automatically from the staged upload: every file in this report is now in the corpus. No re-upload needed.',
        resolved_at = now(),
        updated_at = now()
    FROM done
    WHERE d.id = done.id;
    GET DIAGNOSTICS v_resolved = ROW_COUNT;
  END IF;
  RETURN v_resolved;
END;
$$;
REVOKE ALL ON FUNCTION public.record_staged_upload_recovery(TEXT, UUID, BIGINT, TEXT, TEXT, TEXT, UUID, INTEGER, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_staged_upload_recovery(TEXT, UUID, BIGINT, TEXT, TEXT, TEXT, UUID, INTEGER, TIMESTAMPTZ) TO service_role;
