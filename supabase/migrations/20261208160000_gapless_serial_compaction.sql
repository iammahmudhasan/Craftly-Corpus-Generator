-- ============================================================================
-- Automatic Gapless Global Serial Compaction (1..M) & Two-Phase Storage Sync
-- ============================================================================

-- 1. Ensure trigger clears corpus_seq on BOTH failed and trashed rows so
--    only active non-failed rows occupy global contiguous serials (1..M).
CREATE OR REPLACE FUNCTION public.assign_corpus_upload_serial()
RETURNS TRIGGER AS $$
DECLARE
  next_serial BIGINT;
BEGIN
  IF current_setting('craftly.repairing_seq', true) = 'on' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'failed' OR COALESCE(NEW.is_trashed, false) = true THEN
      NEW.corpus_seq := NULL;
      RETURN NEW;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));
    SELECT COALESCE(MAX(corpus_seq), 0) + 1 INTO next_serial
    FROM public.corpus_uploads
    WHERE corpus_seq IS NOT NULL;

    NEW.corpus_seq := next_serial;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.status = 'failed' OR COALESCE(NEW.is_trashed, false) = true THEN
      NEW.corpus_seq := NULL;
    ELSIF OLD.corpus_seq IS NOT NULL AND OLD.corpus_seq >= 1 THEN
      NEW.corpus_seq := OLD.corpus_seq;
    ELSE
      PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));
      SELECT COALESCE(MAX(corpus_seq), 0) + 1 INTO next_serial
      FROM public.corpus_uploads
      WHERE corpus_seq IS NOT NULL;
      NEW.corpus_seq := next_serial;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 2. Collision-free two-phase DB compaction (`1..M` across all active non-failed rows)
--    using pg_advisory_xact_lock so concurrent inserts/deletes/trashes never race.
CREATE OR REPLACE FUNCTION public.compact_corpus_upload_sequences()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cleared_inactive INT := 0;
  v_compacted_count INT := 0;
  v_active_count BIGINT := 0;
  v_seq_name TEXT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));
  PERFORM set_config('craftly.repairing_seq', 'on', true);

  -- Clear serials on failed or trashed rows first
  UPDATE public.corpus_uploads
  SET corpus_seq = NULL
  WHERE corpus_seq IS NOT NULL
    AND (status = 'failed' OR is_trashed = true);
  GET DIAGNOSTICS v_cleared_inactive = ROW_COUNT;

  -- Compute target 1..M sequence in strict publication order (created_at ASC, id ASC)
  CREATE TEMP TABLE IF NOT EXISTS _tmp_corpus_compact_diff (
    id UUID PRIMARY KEY,
    batch_id UUID NOT NULL,
    target_seq BIGINT NOT NULL
  ) ON COMMIT DROP;
  TRUNCATE _tmp_corpus_compact_diff;

  INSERT INTO _tmp_corpus_compact_diff (id, batch_id, target_seq)
  SELECT
    ranked.id,
    ranked.batch_id,
    ranked.target_seq
  FROM (
    SELECT
      u.id,
      u.batch_id,
      u.corpus_seq,
      ROW_NUMBER() OVER (ORDER BY u.created_at ASC, u.id ASC)::BIGINT AS target_seq
    FROM public.corpus_uploads u
    WHERE u.is_trashed = false
      AND u.status <> 'failed'
  ) ranked
  WHERE ranked.corpus_seq IS DISTINCT FROM ranked.target_seq;

  GET DIAGNOSTICS v_compacted_count = ROW_COUNT;

  IF v_compacted_count > 0 THEN
    -- Phase 1: Clear colliding serials on shifted rows (partial unique index ignores NULL)
    UPDATE public.corpus_uploads u
    SET corpus_seq = NULL
    FROM _tmp_corpus_compact_diff d
    WHERE u.id = d.id;

    -- Phase 2: Assign exact contiguous target_seq atomically
    UPDATE public.corpus_uploads u
    SET
      corpus_seq = d.target_seq,
      updated_at = now()
    FROM _tmp_corpus_compact_diff d
    WHERE u.id = d.id;

    -- Keep index batch sequence metadata in sync where present
    UPDATE public.corpus_index_batches b
    SET
      published_corpus_seq = d.target_seq,
      receipt = jsonb_set(COALESCE(b.receipt, '{}'::jsonb), '{corpus_seq}', to_jsonb(d.target_seq), true)
    FROM _tmp_corpus_compact_diff d
    WHERE b.batch_id = d.batch_id::text;
  END IF;

  SELECT COUNT(*) INTO v_active_count
  FROM public.corpus_uploads
  WHERE is_trashed = false AND status <> 'failed';

  v_seq_name := pg_get_serial_sequence('public.corpus_uploads', 'corpus_seq');
  IF v_seq_name IS NOT NULL THEN
    PERFORM setval(
      v_seq_name,
      GREATEST(v_active_count, 1),
      v_active_count > 0
    );
  END IF;

  RETURN jsonb_build_object(
    'cleared_inactive', v_cleared_inactive,
    'compacted_count', v_compacted_count,
    'active_count', v_active_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.compact_corpus_upload_sequences() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compact_corpus_upload_sequences() TO service_role;

-- Update repair_corpus_upload_sequences() to use strict gapless compaction as well
CREATE OR REPLACE FUNCTION public.repair_corpus_upload_sequences()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN public.compact_corpus_upload_sequences();
END;
$$;

REVOKE ALL ON FUNCTION public.repair_corpus_upload_sequences() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.repair_corpus_upload_sequences() TO service_role;

-- 3. Allow update_corpus_serial_storage_path to commit both canonical paths and
--    safe collision-free staging/park paths (`.compact_<batch_id>.zip`, `.trashed_<batch_id>.zip`).
CREATE OR REPLACE FUNCTION public.update_corpus_serial_storage_path(
  p_upload_id UUID,
  p_new_storage_path TEXT,
  p_expected_old_path TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row RECORD;
  v_expected_canonical TEXT;
  v_expected_park TEXT;
  v_expected_trashed TEXT;
  v_is_valid_target BOOLEAN := false;
BEGIN
  IF p_upload_id IS NULL OR NULLIF(trim(COALESCE(p_new_storage_path, '')), '') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Missing upload_id or new storage_path');
  END IF;

  SELECT id, batch_id, uploaded_by, corpus_seq, storage_path, status, is_trashed
  INTO v_row
  FROM public.corpus_uploads
  WHERE id = p_upload_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Corpus upload row not found');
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

REVOKE ALL ON FUNCTION public.update_corpus_serial_storage_path(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_corpus_serial_storage_path(UUID, TEXT, TEXT) TO service_role;

-- 4. Statement-level trigger so ANY delete or trash/restore/status removal
--    automatically compacts active sequences into gapless 1..M atomically.
CREATE OR REPLACE FUNCTION public.trigger_compact_corpus_seq_stmt()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_setting('craftly.repairing_seq', true) = 'on' THEN
    RETURN NULL;
  END IF;
  PERFORM public.compact_corpus_upload_sequences();
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_compact_corpus_seq_stmt() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trigger_compact_corpus_seq_stmt() TO service_role;

DROP TRIGGER IF EXISTS trg_compact_corpus_seq_on_change ON public.corpus_uploads;
CREATE TRIGGER trg_compact_corpus_seq_on_change
  AFTER DELETE OR UPDATE OF is_trashed, status ON public.corpus_uploads
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.trigger_compact_corpus_seq_stmt();

-- 5. Update delete_corpus_uploads_batch & trash_corpus_uploads_batch to return
--    compaction summary cleanly under admit_lock + corpus_seq lock ordering.
CREATE OR REPLACE FUNCTION public.delete_corpus_uploads_batch(
  p_upload_ids UUID[],
  p_actor_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted_ids UUID[] := ARRAY[]::UUID[];
  v_db_deleted_count INT := 0;
  v_index_batches_deleted INT := 0;
  v_compact_result JSONB := '{}'::jsonb;
BEGIN
  IF p_upload_ids IS NULL OR COALESCE(array_length(p_upload_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object(
      'deleted_ids', '[]'::jsonb,
      'db_deleted_count', 0,
      'index_batches_deleted_count', 0
    );
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_index.admit_lock'));
  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));

  WITH target_uploads AS (
    SELECT id, batch_id, corpus_seq, uploaded_by, storage_path, sha256
    FROM public.corpus_uploads
    WHERE id = ANY(p_upload_ids)
  ),
  deleted_batches AS (
    DELETE FROM public.corpus_index_batches b
    WHERE EXISTS (
      SELECT 1
      FROM target_uploads u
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
  ),
  deleted_uploads AS (
    DELETE FROM public.corpus_uploads u
    WHERE u.id IN (SELECT id FROM target_uploads)
    RETURNING u.id
  )
  SELECT
    COALESCE((SELECT array_agg(id) FROM deleted_uploads), ARRAY[]::UUID[]),
    (SELECT COUNT(*)::INT FROM deleted_uploads),
    (SELECT COUNT(*)::INT FROM deleted_batches)
  INTO v_deleted_ids, v_db_deleted_count, v_index_batches_deleted;

  IF v_db_deleted_count > 0 THEN
    v_compact_result := public.compact_corpus_upload_sequences();
  END IF;

  IF v_index_batches_deleted > 0 THEN
    UPDATE public.corpus_reconciliation_state
    SET
      indexed_archives_count = (SELECT COUNT(*) FROM public.corpus_index_batches WHERE indexed_active = true),
      last_reconciled_at = now()
    WHERE id = 'primary';
  END IF;

  IF v_db_deleted_count > 0 THEN
    INSERT INTO public.corpus_intake_events (
      batch_id,
      event_type,
      actor_id,
      payload
    )
    VALUES (
      NULL,
      'uploads_deleted',
      p_actor_id,
      jsonb_build_object(
        'db_deleted_count', v_db_deleted_count,
        'index_batches_deleted_count', v_index_batches_deleted,
        'upload_ids', to_jsonb(v_deleted_ids),
        'compaction', v_compact_result
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'deleted_ids', to_jsonb(v_deleted_ids),
    'db_deleted_count', v_db_deleted_count,
    'index_batches_deleted_count', v_index_batches_deleted,
    'compaction', v_compact_result
  );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_corpus_uploads_batch(UUID[], UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_corpus_uploads_batch(UUID[], UUID) TO service_role;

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
  v_compact_result JSONB := '{}'::jsonb;
BEGIN
  IF p_upload_ids IS NULL OR COALESCE(array_length(p_upload_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object(
      'updated_ids', '[]'::jsonb,
      'updated_count', 0,
      'index_batches_updated_count', 0
    );
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_index.admit_lock'));
  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));

  WITH updated_uploads AS (
    UPDATE public.corpus_uploads u
    SET
      is_trashed = p_is_trashed,
      corpus_seq = CASE WHEN p_is_trashed THEN NULL ELSE u.corpus_seq END,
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

  IF v_updated_count > 0 THEN
    v_compact_result := public.compact_corpus_upload_sequences();
  END IF;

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
        'upload_ids', to_jsonb(v_updated_ids),
        'compaction', v_compact_result
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'updated_ids', to_jsonb(v_updated_ids),
    'updated_count', v_updated_count,
    'index_batches_updated_count', v_index_batches_updated,
    'compaction', v_compact_result
  );
END;
$$;

REVOKE ALL ON FUNCTION public.trash_corpus_uploads_batch(UUID[], UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trash_corpus_uploads_batch(UUID[], UUID, BOOLEAN) TO service_role;

-- 6. Compact existing rows immediately so active published sequence starts strictly at 1..M
SELECT public.compact_corpus_upload_sequences();
