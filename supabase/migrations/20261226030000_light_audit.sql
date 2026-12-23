-- The storage audit took three to six seconds of processor time, half of it for one number: to count
-- the uploads without case hashes it opened the hash list of every upload. The side table answers the same
-- in a tenth of a second (docs/decisions/0042).
--
-- When the database was slow the audit was cut off after eight seconds, so nothing was stored, and the next
-- upload began it again: on 23 December it ran without a break for minutes and kept everybody else waiting.
-- Now a try counts also when it was cut off. Safe to run twice.
SET lock_timeout = '3s';

-- A sequence keeps its value when the run it belongs to is undone; a row would not.
CREATE SEQUENCE IF NOT EXISTS private.corpus_audit_tried_at AS BIGINT;
REVOKE ALL ON SEQUENCE private.corpus_audit_tried_at FROM PUBLIC, anon, authenticated;

DO $do$
DECLARE
  v_def TEXT := pg_get_functiondef('public.get_corpus_storage_audit()'::regprocedure);
  v_old TEXT := 'AND COALESCE(cardinality(u.v21_case_raw_hashes), 0) = 0;';
  v_new TEXT := 'AND NOT EXISTS (SELECT 1 FROM private.corpus_uploads_with_hashes f WHERE f.upload_id = u.id);';
BEGIN
  IF position(v_new IN v_def) = 0 THEN
    IF (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 THEN
      RAISE EXCEPTION 'get_corpus_storage_audit: anchor not found exactly once';
    END IF;
    EXECUTE replace(v_def, v_old, v_new);
  END IF;
END;
$do$;

CREATE OR REPLACE FUNCTION public.run_corpus_storage_and_index_audit()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_storage_audit JSONB;
  v_missing_from_storage JSONB;
  v_orphaned_storage JSONB;
  v_storage_count INT := 0;
  v_total_uploads BIGINT := 0;
  v_published_uploads BIGINT := 0;
  v_failed_uploads BIGINT := 0;
  v_missing_seq_uploads BIGINT := 0;
  v_indexed_batches BIGINT := 0;
  v_unindexed_batches TEXT[] := ARRAY[]::TEXT[];
  v_removed_batches TEXT[] := ARRAY[]::TEXT[];
  v_has_drift BOOLEAN := false;
  v_ready BOOLEAN;
  v_audited TIMESTAMPTZ;
BEGIN
  SELECT s.index_status = 'ready', (s.audit_summary->>'audited_at')::TIMESTAMPTZ
  INTO v_ready, v_audited
  FROM public.corpus_reconciliation_state s WHERE s.id = 'primary';

  -- A clean audit stands for an hour. Every commit still checks its own archive for duplicates.
  IF v_ready AND v_audited > now() - interval '60 minutes' THEN
    RETURN jsonb_build_object('ok', true, 'has_drift', false, 'recent', true);
  END IF;

  -- Another run is under way: its result will be the stored state.
  IF NOT pg_try_advisory_xact_lock(hashtext('public.run_corpus_storage_and_index_audit')) THEN
    RETURN jsonb_build_object('ok', true, 'has_drift', false, 'recent', true, 'running', true);
  END IF;

  -- After a try that was cut off the last clean audit stands for ten minutes more. While something is missing,
  -- uploads wait for the answer: then one try a minute.
  IF extract(epoch FROM now())::BIGINT - (SELECT q.last_value FROM private.corpus_audit_tried_at q)
     < (CASE WHEN v_ready THEN 600 ELSE 60 END) THEN
    RETURN jsonb_build_object('ok', true, 'has_drift', false, 'recent', true);
  END IF;
  PERFORM setval('private.corpus_audit_tried_at', extract(epoch FROM now())::BIGINT);

  v_storage_audit := public.get_corpus_storage_audit();
  v_storage_count := COALESCE((v_storage_audit->>'storage_objects_count')::INT, 0);
  v_total_uploads := COALESCE((v_storage_audit->>'db_total_uploads')::BIGINT, 0);
  v_published_uploads := COALESCE((v_storage_audit->>'db_published_uploads')::BIGINT, 0);
  v_failed_uploads := COALESCE((v_storage_audit->>'db_failed_uploads')::BIGINT, 0);
  v_missing_seq_uploads := COALESCE((v_storage_audit->>'db_missing_seq_uploads')::BIGINT, 0);
  v_indexed_batches := COALESCE((v_storage_audit->>'indexed_archives_count')::BIGINT, 0);
  v_missing_from_storage := COALESCE(v_storage_audit->'missing_from_storage', '[]'::jsonb);
  v_orphaned_storage := COALESCE(v_storage_audit->'orphaned_storage_objects', '[]'::jsonb);

  -- Intake duplicate checks read corpus_case_hashes, which every commit
  -- writes. corpus_index_batches is the legacy V21 index: it has taken no new
  -- archive since 2026-12-10, so an upload missing from it is expected and
  -- must not hold index_status at 'stale'. An upload is unindexed when it has
  -- case hashes that corpus_case_hashes does not hold.
  SELECT COALESCE(ARRAY(
    SELECT u.batch_id::TEXT
    FROM private.corpus_uploads_with_hashes f
    JOIN public.corpus_uploads u ON u.id = f.upload_id
    WHERE u.is_trashed = false
      AND u.status <> 'failed'
      AND NOT EXISTS (SELECT 1 FROM public.corpus_case_hashes h WHERE h.upload_id = u.id)
    ORDER BY u.created_at ASC, u.id
    LIMIT 1000
  ), ARRAY[]::TEXT[])
  INTO v_unindexed_batches;

  SELECT COALESCE(ARRAY(
    SELECT b.batch_id
    FROM public.corpus_index_batches b
    WHERE b.indexed_active = true
      AND NOT EXISTS (SELECT 1 FROM public.corpus_uploads u
                      WHERE u.is_trashed = false AND u.status <> 'failed'
                        AND u.corpus_seq = b.published_corpus_seq)
      AND NOT EXISTS (SELECT 1 FROM public.corpus_uploads u
                      WHERE b.published_corpus_seq IS NULL
                        AND u.is_trashed = false AND u.status <> 'failed'
                        AND u.batch_id::TEXT = b.batch_id)
    ORDER BY b.batch_id
    LIMIT 1000
  ), ARRAY[]::TEXT[])
  INTO v_removed_batches;

  v_has_drift := (
    jsonb_array_length(v_missing_from_storage) > 0
    OR COALESCE(array_length(v_unindexed_batches, 1), 0) > 0
    OR COALESCE(array_length(v_removed_batches, 1), 0) > 0
    OR v_missing_seq_uploads > 0
  );

  UPDATE public.corpus_reconciliation_state
  SET
    storage_objects_count = v_storage_count,
    indexed_archives_count = v_indexed_batches,
    missing_archives = v_missing_from_storage,
    index_status = CASE
      WHEN jsonb_array_length(v_missing_from_storage) > 0 THEN 'partial'
      WHEN v_has_drift THEN 'stale'
      ELSE 'ready'
    END,
    unindexed_archives = CASE WHEN v_has_drift THEN to_jsonb(v_unindexed_batches) ELSE '[]'::jsonb END,
    removed_archives = CASE WHEN v_has_drift THEN to_jsonb(v_removed_batches) ELSE '[]'::jsonb END,
    audit_summary = jsonb_build_object(
      'audited_at', now(),
      'storage_objects_count', v_storage_count,
      'db_total_uploads', v_total_uploads,
      'db_published_uploads', v_published_uploads,
      'db_failed_uploads', v_failed_uploads,
      'db_missing_seq_uploads', v_missing_seq_uploads,
      'indexed_archives_count', v_indexed_batches,
      'missing_from_storage_count', jsonb_array_length(v_missing_from_storage),
      'orphaned_storage_objects_count', jsonb_array_length(v_orphaned_storage),
      'orphaned_storage_objects', (
        SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
        FROM (SELECT elem FROM jsonb_array_elements(v_orphaned_storage) AS elem LIMIT 100) sub
      )
    )
  WHERE id = 'primary';

  RETURN jsonb_build_object(
    'ok', true,
    'has_drift', v_has_drift,
    'storage_objects_count', v_storage_count,
    'db_published_uploads', v_published_uploads,
    'indexed_archives_count', v_indexed_batches
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.run_corpus_storage_and_index_audit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_corpus_storage_and_index_audit() TO service_role;
