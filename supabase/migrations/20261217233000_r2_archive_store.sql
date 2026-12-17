-- Corpus archives in Cloudflare R2.
--
-- Uploads keep landing in Supabase Storage, so every check at submit time is
-- unchanged. A scheduled edge job (action offload_archives_to_r2) then copies
-- each finalized archive to R2 under the same key, with R2 verifying the
-- SHA-256, records the verified copy in corpus_r2_objects, flips the row's
-- storage_provider to 'r2', and only then deletes the Supabase copy.
--
-- corpus_r2_objects is the database's view of R2, as storage.objects is of
-- Supabase Storage: the storage-existence trigger and the storage audit check
-- it for R2 rows. Nothing but the service role can write it.

-- ----------------------------------------------------------------------------
-- 1. Provider column and registry of verified R2 objects
-- ----------------------------------------------------------------------------
ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS storage_provider TEXT NOT NULL DEFAULT 'supabase';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'corpus_uploads_storage_provider_check'
      AND conrelid = 'public.corpus_uploads'::regclass
  ) THEN
    ALTER TABLE public.corpus_uploads
      ADD CONSTRAINT corpus_uploads_storage_provider_check CHECK (storage_provider IN ('supabase', 'r2'));
  END IF;
END;
$$;

-- Rows still waiting to move: small, and empty once everything is in R2.
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_awaiting_r2
  ON public.corpus_uploads (corpus_seq)
  WHERE storage_provider = 'supabase';

CREATE TABLE IF NOT EXISTS public.corpus_r2_objects (
  name TEXT PRIMARY KEY,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
  sha256 TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  stored_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.corpus_r2_objects ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.corpus_r2_objects FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.corpus_r2_objects TO service_role;

-- ----------------------------------------------------------------------------
-- 2. Storage-existence trigger: R2 rows are checked against the registry
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.verify_corpus_upload_storage_object()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_obj_size BIGINT;
BEGIN
  IF COALESCE(current_setting('craftly.bypass_storage_check', true), 'off') = 'on' THEN
    RETURN NEW;
  END IF;

  IF COALESCE(NEW.is_trashed, false) = false
     AND NEW.status <> 'failed'
     AND NEW.storage_path IS NOT NULL
  THEN
    IF NEW.storage_provider = 'r2' THEN
      SELECT r.size_bytes
      INTO v_obj_size
      FROM public.corpus_r2_objects r
      WHERE r.name = NEW.storage_path;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'R2 object not registered for storage_path=%', NEW.storage_path
          USING ERRCODE = '23514';
      END IF;
    ELSE
      SELECT NULLIF(o.metadata->>'size', '')::BIGINT
      INTO v_obj_size
      FROM storage.objects o
      WHERE o.bucket_id = 'corpus-archives'
        AND o.name = NEW.storage_path
      LIMIT 1;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Storage object missing in corpus-archives for storage_path=%', NEW.storage_path
          USING ERRCODE = '23514';
      END IF;
    END IF;

    IF v_obj_size IS NOT NULL
       AND COALESCE(NEW.file_size_bytes, 0) > 0
       AND v_obj_size <> NEW.file_size_bytes
    THEN
      RAISE EXCEPTION 'Storage object size mismatch (% != %) for storage_path=%',
        v_obj_size, NEW.file_size_bytes, NEW.storage_path
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_verify_corpus_storage_exists_update ON public.corpus_uploads;
CREATE TRIGGER trg_verify_corpus_storage_exists_update
  BEFORE UPDATE OF storage_path, is_trashed, status, storage_provider ON public.corpus_uploads
  FOR EACH ROW
  WHEN (
    OLD.storage_path IS DISTINCT FROM NEW.storage_path
    OR OLD.storage_provider IS DISTINCT FROM NEW.storage_provider
    OR (COALESCE(OLD.is_trashed, false) = true AND COALESCE(NEW.is_trashed, false) = false)
    OR (OLD.status = 'failed' AND NEW.status IS DISTINCT FROM 'failed')
    OR COALESCE(OLD.file_size_bytes, 0) IS DISTINCT FROM COALESCE(NEW.file_size_bytes, 0)
  )
  EXECUTE FUNCTION public.verify_corpus_upload_storage_object();

-- ----------------------------------------------------------------------------
-- 3. Serial-path moves never touch an R2 archive
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_corpus_serial_storage_path(p_upload_id uuid, p_new_storage_path text, p_expected_old_path text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
DECLARE
  v_row RECORD;
  v_expected_canonical TEXT;
  v_expected_park TEXT;
  v_expected_trashed TEXT;
  v_is_valid_target BOOLEAN := false;
  v_obj_size BIGINT;
BEGIN
  IF p_upload_id IS NULL OR NULLIF(trim(COALESCE(p_new_storage_path, '')), '') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Missing upload_id or new storage_path');
  END IF;

  SELECT id, batch_id, uploaded_by, corpus_seq, storage_path, status, is_trashed, file_size_bytes, storage_provider
  INTO v_row
  FROM public.corpus_uploads
  WHERE id = p_upload_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Corpus upload row not found');
  END IF;

  -- An archive held in R2 is never moved: its key is permanent.
  IF v_row.storage_provider = 'r2' THEN
    IF v_row.storage_path = p_new_storage_path THEN
      RETURN jsonb_build_object(
        'ok', true,
        'already_canonical', true,
        'storage_path', p_new_storage_path,
        'corpus_seq', v_row.corpus_seq
      );
    END IF;
    RETURN jsonb_build_object('ok', false, 'error', 'Archive is stored in R2; its storage_path cannot be moved');
  END IF;

  v_expected_park := v_row.uploaded_by::text || '/.compact_' || v_row.batch_id::text || '.zip';
  v_expected_trashed := v_row.uploaded_by::text || '/.trashed_' || v_row.batch_id::text || '.zip';

  IF p_new_storage_path = v_expected_park OR p_new_storage_path = v_expected_trashed THEN
    v_is_valid_target := true;
  ELSIF v_row.status <> 'failed' AND COALESCE(v_row.is_trashed, false) = false AND v_row.corpus_seq IS NOT NULL AND v_row.corpus_seq >= 1 THEN
    v_expected_canonical := public.canonical_corpus_storage_path(v_row.uploaded_by, v_row.corpus_seq);
    IF p_new_storage_path = v_expected_canonical THEN
      v_is_valid_target := true;
    END IF;
  END IF;

  IF NOT v_is_valid_target THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Requested storage_path does not match canonical serial or authorized park/trash path'
    );
  END IF;

  SELECT NULLIF(o.metadata->>'size', '')::BIGINT
  INTO v_obj_size
  FROM storage.objects o
  WHERE o.bucket_id = 'corpus-archives'
    AND o.name = p_new_storage_path
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Destination object missing in corpus-archives'
    );
  END IF;

  IF v_obj_size IS NOT NULL
     AND COALESCE(v_row.file_size_bytes, 0) > 0
     AND v_obj_size <> v_row.file_size_bytes
  THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Destination object size mismatch in corpus-archives'
    );
  END IF;

  IF v_row.storage_path = p_new_storage_path THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_canonical', true,
      'storage_path', p_new_storage_path,
      'corpus_seq', v_row.corpus_seq
    );
  END IF;

  IF p_expected_old_path IS NOT NULL AND v_row.storage_path <> p_expected_old_path THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Concurrent storage_path change detected'
    );
  END IF;

  UPDATE public.corpus_uploads
  SET
    storage_path = p_new_storage_path,
    updated_at = now()
  WHERE id = v_row.id;

  UPDATE public.corpus_index_batches
  SET candidate_storage_path = p_new_storage_path
  WHERE batch_id = v_row.batch_id::text;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_row.id,
    'corpus_seq', v_row.corpus_seq,
    'previous_storage_path', v_row.storage_path,
    'storage_path', p_new_storage_path
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.update_corpus_serial_storage_paths_batch(p_updates jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
DECLARE
  v_updated INT := 0;
BEGIN
  IF p_updates IS NULL OR jsonb_typeof(p_updates) <> 'array' THEN
    RETURN 0;
  END IF;

  UPDATE public.corpus_uploads u
  SET storage_path = upd.new_path
  FROM (
    SELECT
      (elem->>'upload_id')::UUID AS upload_id,
      elem->>'new_path' AS new_path,
      elem->>'expected_old_path' AS expected_old_path
    FROM jsonb_array_elements(p_updates) AS elem
    WHERE NULLIF(trim(elem->>'upload_id'), '') IS NOT NULL
      AND NULLIF(trim(elem->>'new_path'), '') IS NOT NULL
  ) upd
  WHERE u.id = upd.upload_id
    AND u.storage_provider = 'supabase'
    AND (upd.expected_old_path IS NULL OR u.storage_path = upd.expected_old_path)
    AND EXISTS (
      SELECT 1
      FROM storage.objects o
      WHERE o.bucket_id = 'corpus-archives'
        AND o.name = upd.new_path
        AND (
          NULLIF(o.metadata->>'size', '') IS NULL
          OR COALESCE(u.file_size_bytes, 0) <= 0
          OR (o.metadata->>'size')::BIGINT = u.file_size_bytes
        )
    );

  GET DIAGNOSTICS v_updated = ROW_COUNT;

  UPDATE public.corpus_index_batches b
  SET
    candidate_storage_path = u.storage_path,
    original_storage_path = COALESCE(b.original_storage_path, u.storage_path)
  FROM public.corpus_uploads u,
       (
         SELECT (elem->>'upload_id')::UUID AS upload_id
         FROM jsonb_array_elements(p_updates) AS elem
         WHERE NULLIF(trim(elem->>'upload_id'), '') IS NOT NULL
       ) upd
  WHERE u.id = upd.upload_id
    AND b.batch_id = u.batch_id::text
    AND b.candidate_storage_path IS DISTINCT FROM u.storage_path;

  UPDATE public.corpus_index_batches b
  SET
    candidate_storage_path = u.storage_path,
    original_storage_path = COALESCE(b.original_storage_path, u.storage_path)
  FROM public.corpus_uploads u,
       (
         SELECT (elem->>'upload_id')::UUID AS upload_id
         FROM jsonb_array_elements(p_updates) AS elem
         WHERE NULLIF(trim(elem->>'upload_id'), '') IS NOT NULL
       ) upd
  WHERE u.id = upd.upload_id
    AND u.corpus_seq IS NOT NULL
    AND b.published_corpus_seq = u.corpus_seq
    AND b.candidate_storage_path IS DISTINCT FROM u.storage_path;

  RETURN v_updated;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Storage audit counts R2 archives as present
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_corpus_storage_audit()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_supabase_count INT := 0;
  v_r2_count INT := 0;
  v_total_uploads INT := 0;
  v_published_uploads INT := 0;
  v_failed_uploads INT := 0;
  v_missing_seq_uploads INT := 0;
  v_indexed_batches INT := 0;
  v_missing_from_storage JSONB := '[]'::jsonb;
  v_orphaned_storage JSONB := '[]'::jsonb;
BEGIN
  -- Supabase objects that are not just a leftover copy of an R2 archive.
  SELECT COUNT(*) INTO v_supabase_count
  FROM storage.objects o
  WHERE o.bucket_id = 'corpus-archives'
    AND NOT EXISTS (SELECT 1 FROM public.corpus_r2_objects r WHERE r.name = o.name);

  SELECT COUNT(*) INTO v_r2_count FROM public.corpus_r2_objects;

  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE status <> 'failed'),
    COUNT(*) FILTER (WHERE status = 'failed'),
    COUNT(*) FILTER (WHERE status <> 'failed' AND (corpus_seq IS NULL OR corpus_seq < 1))
  INTO v_total_uploads, v_published_uploads, v_failed_uploads, v_missing_seq_uploads
  FROM public.corpus_uploads;

  SELECT COUNT(*) INTO v_indexed_batches
  FROM public.corpus_index_batches
  WHERE indexed_active = true;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', u.id,
    'batch_id', u.batch_id,
    'corpus_seq', u.corpus_seq,
    'storage_path', u.storage_path,
    'storage_provider', u.storage_provider,
    'status', u.status
  ) ORDER BY u.created_at ASC, u.id ASC), '[]'::jsonb)
  INTO v_missing_from_storage
  FROM public.corpus_uploads u
  WHERE u.status <> 'failed'
    AND CASE
      WHEN u.storage_provider = 'r2' THEN
        NOT EXISTS (SELECT 1 FROM public.corpus_r2_objects r WHERE r.name = u.storage_path)
      ELSE
        NOT EXISTS (
          SELECT 1 FROM storage.objects o
          WHERE o.bucket_id = 'corpus-archives' AND o.name = u.storage_path
        )
    END;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'storage_path', o.name,
    'created_at', o.created_at
  ) ORDER BY o.created_at ASC, o.name ASC), '[]'::jsonb)
  INTO v_orphaned_storage
  FROM storage.objects o
  LEFT JOIN public.corpus_uploads u
    ON u.storage_path = o.name
  WHERE o.bucket_id = 'corpus-archives' AND u.id IS NULL;

  RETURN jsonb_build_object(
    'storage_objects_count', v_supabase_count + v_r2_count,
    'supabase_objects_count', v_supabase_count,
    'r2_objects_count', v_r2_count,
    'db_total_uploads', v_total_uploads,
    'db_published_uploads', v_published_uploads,
    'db_failed_uploads', v_failed_uploads,
    'db_missing_seq_uploads', v_missing_seq_uploads,
    'indexed_archives_count', v_indexed_batches,
    'missing_from_storage', v_missing_from_storage,
    'orphaned_storage_objects', v_orphaned_storage
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_corpus_storage_audit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_corpus_storage_audit() TO service_role;

-- ----------------------------------------------------------------------------
-- 5. Offload job RPCs (service role only)
-- ----------------------------------------------------------------------------

-- Finalized archives still in Supabase Storage, oldest serial first. Only rows
-- at their permanent canonical path and untouched for p_min_age are offered, so
-- the job never races an upload, a finalize or a repair.
CREATE OR REPLACE FUNCTION public.list_r2_offload_candidates(
  p_limit INTEGER DEFAULT 100,
  p_min_age INTERVAL DEFAULT INTERVAL '30 minutes'
)
RETURNS TABLE (id UUID, storage_path TEXT, file_size_bytes BIGINT, sha256 TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.id, u.storage_path, u.file_size_bytes, u.sha256
  FROM public.corpus_uploads u
  WHERE u.storage_provider = 'supabase'
    AND u.corpus_seq IS NOT NULL
    AND u.corpus_seq >= 1
    AND u.storage_path = public.canonical_corpus_storage_path(u.uploaded_by, u.corpus_seq)
    AND u.created_at < now() - GREATEST(COALESCE(p_min_age, INTERVAL '30 minutes'), INTERVAL '5 minutes')
    AND u.updated_at < now() - GREATEST(COALESCE(p_min_age, INTERVAL '30 minutes'), INTERVAL '5 minutes')
    AND EXISTS (
      SELECT 1 FROM storage.objects o
      WHERE o.bucket_id = 'corpus-archives' AND o.name = u.storage_path
    )
  ORDER BY u.corpus_seq
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
$$;
REVOKE ALL ON FUNCTION public.list_r2_offload_candidates(INTEGER, INTERVAL) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_r2_offload_candidates(INTEGER, INTERVAL) TO service_role;

-- Records verified R2 copies and switches their rows to R2, one item at a time.
-- p_items: [{"upload_id", "storage_path", "size_bytes", "sha256"}]. Each item is
-- refused if the row moved, or its recorded size or SHA-256 differs from what R2 holds.
CREATE OR REPLACE FUNCTION public.mark_corpus_uploads_in_r2(p_items JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_item JSONB;
  v_row RECORD;
  v_id UUID;
  v_path TEXT;
  v_size BIGINT;
  v_sha TEXT;
  v_results JSONB := '[]'::jsonb;
  v_reason TEXT;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'p_items must be a JSON array' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_reason := NULL;
    BEGIN
      v_id := (v_item->>'upload_id')::UUID;
      v_path := v_item->>'storage_path';
      v_size := (v_item->>'size_bytes')::BIGINT;
      v_sha := lower(v_item->>'sha256');
    EXCEPTION WHEN others THEN
      v_reason := 'invalid_item';
    END;

    IF v_reason IS NULL AND (v_id IS NULL OR v_path IS NULL OR COALESCE(v_size, 0) <= 0 OR v_sha IS NULL OR v_sha !~ '^[0-9a-f]{64}$') THEN
      v_reason := 'invalid_item';
    END IF;

    IF v_reason IS NULL THEN
      SELECT u.id, u.storage_path, u.storage_provider, u.file_size_bytes, u.sha256
      INTO v_row
      FROM public.corpus_uploads u
      WHERE u.id = v_id
      FOR UPDATE;

      IF NOT FOUND THEN
        v_reason := 'not_found';
      ELSIF v_row.storage_path IS DISTINCT FROM v_path THEN
        v_reason := 'path_changed';
      ELSIF COALESCE(v_row.file_size_bytes, 0) > 0 AND v_row.file_size_bytes <> v_size THEN
        v_reason := 'size_mismatch';
      ELSIF v_row.sha256 ~ '^[0-9a-f]{64}$' AND v_row.sha256 <> v_sha THEN
        v_reason := 'sha256_mismatch';
      END IF;
    END IF;

    IF v_reason IS NOT NULL THEN
      v_results := v_results || jsonb_build_array(jsonb_build_object('upload_id', v_item->>'upload_id', 'ok', false, 'reason', v_reason));
      CONTINUE;
    END IF;

    -- The bytes were just verified in R2, so they replace any older record.
    INSERT INTO public.corpus_r2_objects (name, size_bytes, sha256)
    VALUES (v_path, v_size, v_sha)
    ON CONFLICT (name) DO UPDATE
      SET size_bytes = EXCLUDED.size_bytes, sha256 = EXCLUDED.sha256, stored_at = now();

    IF v_row.storage_provider <> 'r2' THEN
      UPDATE public.corpus_uploads SET storage_provider = 'r2' WHERE id = v_id;
    END IF;

    v_results := v_results || jsonb_build_array(jsonb_build_object('upload_id', v_id, 'ok', true));
  END LOOP;

  RETURN v_results;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_corpus_uploads_in_r2(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_corpus_uploads_in_r2(JSONB) TO service_role;

-- Supabase copies the job may delete: R2 holds a verified copy and no row that
-- still reads from Supabase points at the object.
CREATE OR REPLACE FUNCTION public.list_r2_redundant_supabase_copies(p_limit INTEGER DEFAULT 200)
RETURNS TABLE (name TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT o.name
  FROM storage.objects o
  JOIN public.corpus_r2_objects r ON r.name = o.name
  WHERE o.bucket_id = 'corpus-archives'
    AND NOT EXISTS (
      SELECT 1 FROM public.corpus_uploads u
      WHERE u.storage_path = o.name AND u.storage_provider = 'supabase'
    )
  ORDER BY o.name
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 200), 1), 1000);
$$;
REVOKE ALL ON FUNCTION public.list_r2_redundant_supabase_copies(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_r2_redundant_supabase_copies(INTEGER) TO service_role;

-- ----------------------------------------------------------------------------
-- 6. Schedule (same vault secret as staged recovery)
-- ----------------------------------------------------------------------------
-- Run once per environment, e.g.
--   SELECT public.schedule_r2_archive_offload('https://<ref>.supabase.co/functions/v1/corpus-upload');
CREATE OR REPLACE FUNCTION public.schedule_r2_archive_offload(p_function_url TEXT)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_job BIGINT;
BEGIN
  IF p_function_url IS NULL OR p_function_url !~ '^https://[A-Za-z0-9.-]+/functions/v1/corpus-upload$' THEN
    RAISE EXCEPTION 'invalid_function_url' USING ERRCODE = '22023';
  END IF;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'r2-archive-offload';
  SELECT cron.schedule(
    'r2-archive-offload',
    '*/10 * * * *',
    format(
      $job$SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-recovery-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'staged_recovery_secret')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 140000
      );$job$,
      p_function_url || '?action=offload_archives_to_r2'
    )
  ) INTO v_job;
  RETURN v_job;
END;
$$;
REVOKE ALL ON FUNCTION public.schedule_r2_archive_offload(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schedule_r2_archive_offload(TEXT) TO service_role;
