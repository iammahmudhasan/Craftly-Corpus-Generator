-- ==============================================================================
-- Craftly Corpus Generator - Soft Delete (Trash), Restore & Permanent Delete
-- Idempotent migration synchronized with supabase/schema.sql
-- ==============================================================================

-- 1. Soft-delete / Trash tracking columns & constraints on public.corpus_uploads
ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS is_trashed BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS trashed_at TIMESTAMPTZ NULL;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS trashed_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_uploads_trash_state;
ALTER TABLE public.corpus_uploads
  ADD CONSTRAINT chk_corpus_uploads_trash_state CHECK (
    (is_trashed = false AND trashed_at IS NULL)
    OR (is_trashed = true AND trashed_at IS NOT NULL)
  );

-- 2. Optimized partial & composite indexes for Active vs Trash views
DROP INDEX IF EXISTS public.idx_corpus_uploads_uploaded_by_created_at;
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_uploaded_by_trash_created_at
  ON public.corpus_uploads(uploaded_by, is_trashed, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_active_created_at
  ON public.corpus_uploads(created_at DESC)
  WHERE is_trashed = false;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_trashed_at
  ON public.corpus_uploads(trashed_at DESC, created_at DESC)
  WHERE is_trashed = true;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_trashed_by
  ON public.corpus_uploads(trashed_by)
  WHERE trashed_by IS NOT NULL;

DROP INDEX IF EXISTS public.idx_corpus_uploads_published_seq;
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_published_seq
  ON public.corpus_uploads(corpus_seq ASC, created_at ASC, id ASC)
  WHERE corpus_seq IS NOT NULL AND status <> 'failed' AND is_trashed = false;

DROP INDEX IF EXISTS public.idx_corpus_uploads_dataset_published_seq;
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_dataset_published_seq
  ON public.corpus_uploads(dataset_name, corpus_seq ASC)
  WHERE corpus_seq IS NOT NULL AND status <> 'failed' AND is_trashed = false;

DROP INDEX IF EXISTS public.idx_corpus_uploads_active_sha256;
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_active_sha256
  ON public.corpus_uploads(sha256)
  WHERE sha256 IS NOT NULL AND status <> 'failed' AND is_trashed = false;

-- Ensure new contributor inserts always start as active (non-trashed)
DROP POLICY IF EXISTS "Contributors can insert their own uploads" ON public.corpus_uploads;
CREATE POLICY "Contributors can insert their own uploads"
  ON public.corpus_uploads
  FOR INSERT
  TO authenticated
  WITH CHECK (
    uploaded_by = (select auth.uid())
    AND is_trashed = false
    AND trashed_at IS NULL
    AND lower(split_part(storage_path, '/', 1)) = lower((select auth.uid())::text)
    AND storage_path !~ '(^|/)\.\.(/|$)'
    AND lower(storage_path) LIKE '%.zip'
    AND lower(original_filename) LIKE '%.zip'
  );

-- 3. Update SQL aggregation stats RPC to exclude trashed rows from active training metrics
CREATE OR REPLACE FUNCTION public.get_corpus_upload_stats(p_dataset_name TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH scoped AS (
    SELECT corpus_seq, file_size_bytes, sha256, status, is_trashed
    FROM public.corpus_uploads
    WHERE p_dataset_name IS NULL OR dataset_name = p_dataset_name
  ),
  active_rows AS (
    SELECT corpus_seq, file_size_bytes, sha256, status
    FROM scoped
    WHERE is_trashed = false
  ),
  published AS (
    SELECT corpus_seq, file_size_bytes, sha256
    FROM active_rows
    WHERE status <> 'failed'
  )
  SELECT jsonb_build_object(
    'total_count', (SELECT COUNT(*)::BIGINT FROM published),
    'trashed_count', (SELECT COUNT(*)::BIGINT FROM scoped WHERE is_trashed = true),
    'failed_count', (SELECT COUNT(*)::BIGINT FROM active_rows WHERE status = 'failed'),
    'indexed_seq_count', (SELECT COUNT(*)::BIGINT FROM published WHERE corpus_seq IS NOT NULL AND corpus_seq >= 1),
    'duplicate_seq_count', COALESCE((
      SELECT SUM(cnt - 1)::BIGINT
      FROM (
        SELECT COUNT(*) AS cnt
        FROM published
        WHERE corpus_seq IS NOT NULL AND corpus_seq >= 1
        GROUP BY corpus_seq
        HAVING COUNT(*) > 1
      ) dups
    ), 0),
    'missing_sha256_count', (SELECT COUNT(*)::BIGINT FROM published WHERE sha256 IS NULL OR length(sha256) <> 64),
    'highest_corpus_seq', (SELECT MAX(corpus_seq) FROM published WHERE corpus_seq IS NOT NULL AND corpus_seq >= 1),
    'total_size_bytes', COALESCE((SELECT SUM(GREATEST(file_size_bytes, 0))::BIGINT FROM published), 0)
  );
$$;

REVOKE ALL ON FUNCTION public.get_corpus_upload_stats(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_corpus_upload_stats(TEXT) TO service_role;

-- 4. Update reconciliation helper (if installed) to ignore trashed rows
DO $$
BEGIN
  IF to_regprocedure('public.get_unindexed_corpus_uploads(integer, bigint, timestamp with time zone, uuid, integer)') IS NOT NULL THEN
    CREATE OR REPLACE FUNCTION public.get_unindexed_corpus_uploads(
      p_limit INT DEFAULT 1,
      p_after_seq BIGINT DEFAULT NULL,
      p_after_created_at TIMESTAMPTZ DEFAULT NULL,
      p_after_id UUID DEFAULT NULL,
      p_offset INT DEFAULT 0
    )
    RETURNS JSONB
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public
    AS $fn$
    DECLARE
      v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 1), 1), 20);
      v_offset INT := GREATEST(COALESCE(p_offset, 0), 0);
      v_total_unindexed INT := 0;
      v_indexed_count INT := 0;
      v_rows JSONB := '[]'::jsonb;
      v_has_more BOOLEAN := false;
    BEGIN
      SELECT COUNT(*) INTO v_indexed_count
      FROM public.corpus_index_batches
      WHERE indexed_active = true;

      SELECT COUNT(*) INTO v_total_unindexed
      FROM public.corpus_uploads u
      WHERE u.is_trashed = false
        AND u.status <> 'failed'
        AND u.corpus_seq IS NOT NULL
        AND u.corpus_seq >= 1
        AND NOT EXISTS (
          SELECT 1 FROM public.corpus_index_batches b
          WHERE b.indexed_active = true
            AND (
              b.published_corpus_seq = u.corpus_seq
              OR b.batch_id = u.batch_id::text
              OR (u.sha256 IS NOT NULL AND (b.source_sha256 = u.sha256 OR b.candidate_sha256 = u.sha256))
            )
        );

      WITH matched AS (
        SELECT
          u.id,
          u.batch_id,
          u.uploaded_by,
          u.original_filename,
          u.storage_path,
          u.sha256,
          u.corpus_seq,
          u.dataset_name,
          u.model_version,
          u.file_size_bytes,
          u.status,
          u.created_at
        FROM public.corpus_uploads u
        WHERE u.is_trashed = false
          AND u.status <> 'failed'
          AND u.corpus_seq IS NOT NULL
          AND u.corpus_seq >= 1
          AND NOT EXISTS (
            SELECT 1 FROM public.corpus_index_batches b
            WHERE b.indexed_active = true
              AND (
                b.published_corpus_seq = u.corpus_seq
                OR b.batch_id = u.batch_id::text
                OR (u.sha256 IS NOT NULL AND (b.source_sha256 = u.sha256 OR b.candidate_sha256 = u.sha256))
              )
          )
          AND (
            p_after_seq IS NULL
            OR u.corpus_seq > p_after_seq
            OR (
              u.corpus_seq = p_after_seq
              AND (
                (p_after_created_at IS NOT NULL AND u.created_at > p_after_created_at)
                OR (p_after_created_at IS NOT NULL AND u.created_at = p_after_created_at AND p_after_id IS NOT NULL AND u.id > p_after_id)
              )
            )
          )
        ORDER BY u.corpus_seq ASC, u.created_at ASC, u.id ASC
        LIMIT (v_limit + 1)
        OFFSET CASE WHEN p_after_seq IS NULL THEN v_offset ELSE 0 END
      )
      SELECT
        (SELECT COUNT(*) > v_limit FROM matched),
        COALESCE((SELECT jsonb_agg(to_jsonb(s)) FROM (SELECT * FROM matched LIMIT v_limit) s), '[]'::jsonb)
      INTO v_has_more, v_rows;

      RETURN jsonb_build_object(
        'total_unindexed_before', v_total_unindexed,
        'indexed_count_before', v_indexed_count,
        'has_more', COALESCE(v_has_more, false),
        'rows', v_rows
      );
    END;
    $fn$;

    REVOKE ALL ON FUNCTION public.get_unindexed_corpus_uploads(INT, BIGINT, TIMESTAMPTZ, UUID, INT) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.get_unindexed_corpus_uploads(INT, BIGINT, TIMESTAMPTZ, UUID, INT) TO service_role;
  END IF;
END $$;

-- 5. Atomic batch Trash / Restore RPC (service_role only, invoked via corpus-upload Edge Function)
CREATE OR REPLACE FUNCTION public.trash_corpus_uploads_batch(
  p_upload_ids UUID[],
  p_actor_id UUID DEFAULT NULL,
  p_is_trashed BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated_ids UUID[] := ARRAY[]::UUID[];
  v_updated_count INT := 0;
  v_index_batches_updated INT := 0;
BEGIN
  IF p_upload_ids IS NULL OR COALESCE(array_length(p_upload_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object(
      'updated_ids', '[]'::jsonb,
      'updated_count', 0,
      'index_batches_updated_count', 0
    );
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_index.admit_lock'));

  WITH updated_uploads AS (
    UPDATE public.corpus_uploads u
    SET
      is_trashed = p_is_trashed,
      trashed_at = CASE WHEN p_is_trashed THEN COALESCE(u.trashed_at, now()) ELSE NULL END,
      trashed_by = CASE WHEN p_is_trashed THEN p_actor_id ELSE NULL END,
      updated_at = now()
    WHERE u.id = ANY(p_upload_ids)
    RETURNING u.id, u.batch_id, u.corpus_seq, u.uploaded_by, u.storage_path
  ),
  updated_batches AS (
    UPDATE public.corpus_index_batches b
    SET indexed_active = NOT p_is_trashed
    WHERE EXISTS (
      SELECT 1
      FROM updated_uploads u
      WHERE (b.uploaded_by IS NULL OR b.uploaded_by = u.uploaded_by)
        AND (
          b.batch_id = u.batch_id::text
          OR (u.corpus_seq IS NOT NULL AND b.published_corpus_seq = u.corpus_seq)
          OR (
            NULLIF(u.storage_path, '') IS NOT NULL
            AND (
              b.candidate_storage_path = u.storage_path
              OR b.original_storage_path = u.storage_path
            )
          )
        )
    )
    RETURNING b.batch_id
  )
  SELECT
    COALESCE((SELECT array_agg(id) FROM updated_uploads), ARRAY[]::UUID[]),
    (SELECT COUNT(*)::INT FROM updated_uploads),
    (SELECT COUNT(*)::INT FROM updated_batches)
  INTO v_updated_ids, v_updated_count, v_index_batches_updated;

  IF v_index_batches_updated > 0 THEN
    UPDATE public.corpus_reconciliation_state
    SET
      indexed_archives_count = (SELECT COUNT(*) FROM public.corpus_index_batches WHERE indexed_active = true),
      last_reconciled_at = now()
    WHERE id = 'primary';
  END IF;

  IF v_updated_count > 0 THEN
    INSERT INTO public.corpus_intake_events (
      batch_id,
      event_type,
      actor_id,
      payload
    )
    VALUES (
      NULL,
      CASE WHEN p_is_trashed THEN 'uploads_trashed' ELSE 'uploads_restored' END,
      p_actor_id,
      jsonb_build_object(
        'updated_count', v_updated_count,
        'index_batches_updated_count', v_index_batches_updated,
        'upload_ids', to_jsonb(v_updated_ids)
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'updated_ids', to_jsonb(v_updated_ids),
    'updated_count', v_updated_count,
    'index_batches_updated_count', v_index_batches_updated
  );
END;
$$;

REVOKE ALL ON FUNCTION public.trash_corpus_uploads_batch(UUID[], UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trash_corpus_uploads_batch(UUID[], UUID, BOOLEAN) TO service_role;

INSERT INTO public.schema_migrations (id)
VALUES ('corpus_trash_workflow_v1')
ON CONFLICT (id) DO NOTHING;
