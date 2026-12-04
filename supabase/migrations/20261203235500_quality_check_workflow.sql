-- Quality Check Queue & Audit Workflow
-- Separates archives under Quality Check (`in_quality_queue = true`, `quality_status` = 'in_quality_check'|'needs_fix'|'quality_passed')
-- from Active (`in_quality_queue = false` & `training_status <> 'in_training'`), Training (`training_status = 'in_training'`), and Trash (`is_trashed = true`).

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS in_quality_queue BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS quality_status TEXT NOT NULL DEFAULT 'unchecked';

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS quality_notes TEXT NULL;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS quality_queued_at TIMESTAMPTZ NULL;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS quality_queued_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS quality_checked_at TIMESTAMPTZ NULL;

ALTER TABLE public.corpus_uploads
  ADD COLUMN IF NOT EXISTS quality_checked_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_uploads_quality_status;
ALTER TABLE public.corpus_uploads
  ADD CONSTRAINT chk_corpus_uploads_quality_status
  CHECK (quality_status IN ('unchecked', 'in_quality_check', 'needs_fix', 'quality_passed'));

ALTER TABLE public.corpus_uploads
  DROP CONSTRAINT IF EXISTS chk_corpus_uploads_queue_exclusivity;
ALTER TABLE public.corpus_uploads
  ADD CONSTRAINT chk_corpus_uploads_queue_exclusivity
  CHECK (
    NOT (in_quality_queue = true AND training_status = 'in_training')
    AND NOT (is_trashed = true AND (in_quality_queue = true OR training_status = 'in_training'))
  );

-- Rebuild Training Queue partial index to enforce in_quality_queue = false
DROP INDEX IF EXISTS public.idx_corpus_uploads_training_queue;
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_training_queue
  ON public.corpus_uploads(corpus_seq ASC, created_at ASC, id ASC)
  WHERE is_trashed = false AND in_quality_queue = false AND training_status = 'in_training' AND status <> 'failed' AND corpus_seq IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_quality_queue
  ON public.corpus_uploads(corpus_seq ASC, created_at ASC, id ASC)
  WHERE is_trashed = false AND in_quality_queue = true AND status <> 'failed';

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_quality_state
  ON public.corpus_uploads(is_trashed, in_quality_queue, quality_status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_quality_queued_by
  ON public.corpus_uploads(quality_queued_by)
  WHERE quality_queued_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_quality_checked_by
  ON public.corpus_uploads(quality_checked_by)
  WHERE quality_checked_by IS NOT NULL;

-- Ensure contributors cannot forge Quality Check or Training state on insert
DROP POLICY IF EXISTS "Contributors can insert their own uploads" ON public.corpus_uploads;
CREATE POLICY "Contributors can insert their own uploads"
  ON public.corpus_uploads
  FOR INSERT
  TO authenticated
  WITH CHECK (
    uploaded_by = (select auth.uid())
    AND is_trashed = false
    AND trashed_at IS NULL
    AND training_status = 'none'
    AND training_queued_at IS NULL
    AND training_queued_by IS NULL
    AND in_quality_queue = false
    AND quality_status = 'unchecked'
    AND quality_notes IS NULL
    AND quality_queued_at IS NULL
    AND quality_queued_by IS NULL
    AND quality_checked_at IS NULL
    AND quality_checked_by IS NULL
    AND lower(split_part(storage_path, '/', 1)) = lower((select auth.uid())::text)
    AND storage_path !~ '(^|/)\.\.(/|$)'
    AND lower(storage_path) LIKE '%.zip'
    AND lower(original_filename) LIKE '%.zip'
  );

-- Atomic batch Quality Check status & queue transition RPC (service_role only)
CREATE OR REPLACE FUNCTION public.set_corpus_quality_status_batch(
  p_upload_ids UUID[],
  p_actor_id UUID DEFAULT NULL,
  p_in_quality_queue BOOLEAN DEFAULT NULL,
  p_quality_status TEXT DEFAULT NULL,
  p_quality_notes TEXT DEFAULT NULL,
  p_update_notes BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated_ids UUID[] := ARRAY[]::UUID[];
  v_updated_count INT := 0;
  v_clean_notes TEXT := NULLIF(trim(COALESCE(p_quality_notes, '')), '');
BEGIN
  IF p_quality_status IS NOT NULL AND p_quality_status NOT IN ('unchecked', 'in_quality_check', 'needs_fix', 'quality_passed') THEN
    RAISE EXCEPTION 'Invalid quality_status: %. Expected unchecked, in_quality_check, needs_fix, or quality_passed.', p_quality_status;
  END IF;

  IF p_upload_ids IS NULL OR COALESCE(array_length(p_upload_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object(
      'updated_ids', '[]'::jsonb,
      'updated_count', 0
    );
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_index.admit_lock'));

  WITH updated_uploads AS (
    UPDATE public.corpus_uploads u
    SET
      in_quality_queue = COALESCE(
        p_in_quality_queue,
        CASE
          WHEN p_quality_status = 'in_quality_check' THEN true
          WHEN p_quality_status = 'unchecked' THEN false
          ELSE u.in_quality_queue
        END
      ),
      quality_status = CASE
        WHEN p_quality_status IS NOT NULL THEN p_quality_status
        WHEN COALESCE(p_in_quality_queue, u.in_quality_queue) = true THEN 'in_quality_check'
        WHEN p_in_quality_queue = false AND u.quality_status = 'in_quality_check' THEN 'unchecked'
        ELSE u.quality_status
      END,
      quality_notes = CASE
        WHEN p_update_notes THEN v_clean_notes
        ELSE u.quality_notes
      END,
      quality_queued_at = CASE
        WHEN COALESCE(
          p_in_quality_queue,
          CASE WHEN p_quality_status = 'in_quality_check' THEN true ELSE u.in_quality_queue END
        ) = true THEN COALESCE(u.quality_queued_at, now())
        ELSE u.quality_queued_at
      END,
      quality_queued_by = CASE
        WHEN COALESCE(
          p_in_quality_queue,
          CASE WHEN p_quality_status = 'in_quality_check' THEN true ELSE u.in_quality_queue END
        ) = true THEN COALESCE(u.quality_queued_by, p_actor_id)
        ELSE u.quality_queued_by
      END,
      quality_checked_at = CASE
        WHEN p_quality_status IN ('needs_fix', 'quality_passed') THEN now()
        WHEN p_quality_status = 'unchecked' THEN NULL
        ELSE u.quality_checked_at
      END,
      quality_checked_by = CASE
        WHEN p_quality_status IN ('needs_fix', 'quality_passed') THEN COALESCE(p_actor_id, u.quality_checked_by)
        WHEN p_quality_status = 'unchecked' THEN NULL
        ELSE u.quality_checked_by
      END,
      -- Ensure mutual exclusivity with Training queue when entering Quality Check
      training_status = CASE
        WHEN COALESCE(
          p_in_quality_queue,
          CASE WHEN p_quality_status = 'in_quality_check' THEN true ELSE false END
        ) = true AND u.training_status = 'in_training' THEN 'none'
        ELSE u.training_status
      END,
      training_queued_at = CASE
        WHEN COALESCE(
          p_in_quality_queue,
          CASE WHEN p_quality_status = 'in_quality_check' THEN true ELSE false END
        ) = true AND u.training_status = 'in_training' THEN NULL
        ELSE u.training_queued_at
      END,
      training_queued_by = CASE
        WHEN COALESCE(
          p_in_quality_queue,
          CASE WHEN p_quality_status = 'in_quality_check' THEN true ELSE false END
        ) = true AND u.training_status = 'in_training' THEN NULL
        ELSE u.training_queued_by
      END,
      status = CASE
        WHEN COALESCE(
          p_in_quality_queue,
          CASE WHEN p_quality_status = 'in_quality_check' THEN true ELSE false END
        ) = true AND u.training_status = 'in_training' AND u.status = 'processing' THEN 'queued'
        ELSE u.status
      END,
      updated_at = now()
    WHERE u.id = ANY(p_upload_ids)
      AND u.is_trashed = false
      AND u.status <> 'failed'
    RETURNING u.id
  )
  SELECT
    COALESCE((SELECT array_agg(id) FROM updated_uploads), ARRAY[]::UUID[]),
    (SELECT COUNT(*)::INT FROM updated_uploads)
  INTO v_updated_ids, v_updated_count;

  IF v_updated_count > 0 THEN
    INSERT INTO public.corpus_intake_events (
      batch_id,
      event_type,
      actor_id,
      payload
    )
    VALUES (
      NULL,
      'uploads_quality_status_updated',
      p_actor_id,
      jsonb_build_object(
        'in_quality_queue', p_in_quality_queue,
        'quality_status', p_quality_status,
        'updated_count', v_updated_count,
        'upload_ids', to_jsonb(v_updated_ids)
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'updated_ids', to_jsonb(v_updated_ids),
    'updated_count', v_updated_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_corpus_quality_status_batch(UUID[], UUID, BOOLEAN, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_corpus_quality_status_batch(UUID[], UUID, BOOLEAN, TEXT, TEXT, BOOLEAN) TO service_role;

-- Update set_corpus_training_status_batch so sending to Training clears in_quality_queue cleanly
CREATE OR REPLACE FUNCTION public.set_corpus_training_status_batch(
  p_upload_ids UUID[],
  p_actor_id UUID DEFAULT NULL,
  p_training_status TEXT DEFAULT 'in_training'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated_ids UUID[] := ARRAY[]::UUID[];
  v_updated_count INT := 0;
BEGIN
  IF p_training_status NOT IN ('none', 'in_training', 'completed') THEN
    RAISE EXCEPTION 'Invalid training_status: %. Expected none, in_training, or completed.', p_training_status;
  END IF;

  IF p_upload_ids IS NULL OR COALESCE(array_length(p_upload_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object(
      'updated_ids', '[]'::jsonb,
      'updated_count', 0
    );
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_index.admit_lock'));

  WITH updated_uploads AS (
    UPDATE public.corpus_uploads u
    SET
      training_status = p_training_status,
      in_quality_queue = CASE WHEN p_training_status = 'in_training' THEN false ELSE u.in_quality_queue END,
      quality_status = CASE
        WHEN p_training_status = 'in_training' AND u.in_quality_queue = true AND u.quality_status = 'in_quality_check' THEN 'quality_passed'
        ELSE u.quality_status
      END,
      quality_checked_at = CASE
        WHEN p_training_status = 'in_training' AND u.in_quality_queue = true AND u.quality_status = 'in_quality_check' THEN COALESCE(u.quality_checked_at, now())
        ELSE u.quality_checked_at
      END,
      quality_checked_by = CASE
        WHEN p_training_status = 'in_training' AND u.in_quality_queue = true AND u.quality_status = 'in_quality_check' THEN COALESCE(u.quality_checked_by, p_actor_id)
        ELSE u.quality_checked_by
      END,
      training_queued_at = CASE
        WHEN p_training_status = 'in_training' THEN COALESCE(u.training_queued_at, now())
        WHEN p_training_status = 'none' THEN NULL
        ELSE u.training_queued_at
      END,
      training_queued_by = CASE
        WHEN p_training_status = 'in_training' THEN COALESCE(u.training_queued_by, p_actor_id)
        WHEN p_training_status = 'none' THEN NULL
        ELSE u.training_queued_by
      END,
      status = CASE
        WHEN p_training_status = 'in_training' THEN 'processing'
        WHEN p_training_status = 'completed' THEN 'completed'
        ELSE 'queued'
      END,
      completed_at = CASE
        WHEN p_training_status = 'completed' THEN COALESCE(u.completed_at, now()::text)
        WHEN p_training_status = 'none' THEN NULL
        ELSE u.completed_at
      END,
      updated_at = now()
    WHERE u.id = ANY(p_upload_ids)
      AND u.is_trashed = false
      AND u.status <> 'failed'
    RETURNING u.id
  )
  SELECT
    COALESCE((SELECT array_agg(id) FROM updated_uploads), ARRAY[]::UUID[]),
    (SELECT COUNT(*)::INT FROM updated_uploads)
  INTO v_updated_ids, v_updated_count;

  IF v_updated_count > 0 THEN
    INSERT INTO public.corpus_intake_events (
      batch_id,
      event_type,
      actor_id,
      payload
    )
    VALUES (
      NULL,
      'uploads_training_status_updated',
      p_actor_id,
      jsonb_build_object(
        'training_status', p_training_status,
        'updated_count', v_updated_count,
        'upload_ids', to_jsonb(v_updated_ids)
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'updated_ids', to_jsonb(v_updated_ids),
    'updated_count', v_updated_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_corpus_training_status_batch(UUID[], UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_corpus_training_status_batch(UUID[], UUID, TEXT) TO service_role;

-- Update trash_corpus_uploads_batch so trashing clears in_quality_queue & training_status cleanly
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
      training_status = CASE WHEN p_is_trashed THEN 'none' ELSE u.training_status END,
      training_queued_at = CASE WHEN p_is_trashed THEN NULL ELSE u.training_queued_at END,
      training_queued_by = CASE WHEN p_is_trashed THEN NULL ELSE u.training_queued_by END,
      in_quality_queue = CASE WHEN p_is_trashed THEN false ELSE u.in_quality_queue END,
      quality_status = CASE
        WHEN p_is_trashed AND u.quality_status = 'in_quality_check' THEN 'unchecked'
        ELSE u.quality_status
      END,
      status = CASE WHEN p_is_trashed AND u.status = 'processing' THEN 'queued' ELSE u.status END,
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

-- Update single-pass SQL aggregation RPC for corpus-api /stats with Quality Check counts
CREATE OR REPLACE FUNCTION public.get_corpus_upload_stats(p_dataset_name TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH scoped AS (
    SELECT corpus_seq, file_size_bytes, sha256, status, is_trashed, training_status, in_quality_queue, quality_status
    FROM public.corpus_uploads
    WHERE p_dataset_name IS NULL OR dataset_name = p_dataset_name
  ),
  active_rows AS (
    SELECT corpus_seq, file_size_bytes, sha256, status, training_status, in_quality_queue, quality_status
    FROM scoped
    WHERE is_trashed = false
  ),
  published AS (
    SELECT corpus_seq, file_size_bytes, sha256, status, training_status, in_quality_queue, quality_status
    FROM active_rows
    WHERE status <> 'failed'
  )
  SELECT jsonb_build_object(
    'total_count', (SELECT COUNT(*)::BIGINT FROM published),
    'active_count', (SELECT COUNT(*)::BIGINT FROM active_rows WHERE in_quality_queue = false AND training_status <> 'in_training'),
    'quality_check_count', (SELECT COUNT(*)::BIGINT FROM published WHERE in_quality_queue = true),
    'quality_in_review_count', (SELECT COUNT(*)::BIGINT FROM published WHERE in_quality_queue = true AND quality_status = 'in_quality_check'),
    'quality_needs_fix_count', (SELECT COUNT(*)::BIGINT FROM published WHERE in_quality_queue = true AND quality_status = 'needs_fix'),
    'quality_passed_count', (SELECT COUNT(*)::BIGINT FROM published WHERE quality_status = 'quality_passed'),
    'training_queue_count', (SELECT COUNT(*)::BIGINT FROM published WHERE in_quality_queue = false AND training_status = 'in_training'),
    'in_training_count', (SELECT COUNT(*)::BIGINT FROM published WHERE in_quality_queue = false AND training_status = 'in_training'),
    'queued_count', (SELECT COUNT(*)::BIGINT FROM published WHERE in_quality_queue = false AND training_status <> 'in_training' AND status = 'queued'),
    'processing_count', (SELECT COUNT(*)::BIGINT FROM published WHERE in_quality_queue = false AND (training_status = 'in_training' OR status = 'processing')),
    'completed_count', (SELECT COUNT(*)::BIGINT FROM published WHERE training_status = 'completed' OR status = 'completed'),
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
