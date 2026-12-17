-- Reconcile audit in milliseconds instead of 6-9 s.
--
-- run_corpus_storage_and_index_audit compared every live upload with every
-- active index batch through NOT EXISTS (... OR ... OR ...). An OR of keys
-- cannot be hashed, so Postgres ran a nested loop (about 40 million pairs)
-- and the call came close to the statement timeout. NOT (a OR b) equals
-- (NOT a AND NOT b), so each key now gets its own anti-join; the result is
-- the same (ties on created_at are now broken by id). The function also
-- gets an empty search_path (every name in it is already schema-qualified).
CREATE OR REPLACE FUNCTION public.run_corpus_storage_and_index_audit()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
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
BEGIN
  v_storage_audit := public.get_corpus_storage_audit();
  v_storage_count := COALESCE((v_storage_audit->>'storage_objects_count')::INT, 0);
  v_total_uploads := COALESCE((v_storage_audit->>'db_total_uploads')::BIGINT, 0);
  v_published_uploads := COALESCE((v_storage_audit->>'db_published_uploads')::BIGINT, 0);
  v_failed_uploads := COALESCE((v_storage_audit->>'db_failed_uploads')::BIGINT, 0);
  v_missing_seq_uploads := COALESCE((v_storage_audit->>'db_missing_seq_uploads')::BIGINT, 0);
  v_indexed_batches := COALESCE((v_storage_audit->>'indexed_archives_count')::BIGINT, 0);
  v_missing_from_storage := COALESCE(v_storage_audit->'missing_from_storage', '[]'::jsonb);
  v_orphaned_storage := COALESCE(v_storage_audit->'orphaned_storage_objects', '[]'::jsonb);

  SELECT COALESCE(ARRAY(
    SELECT u.batch_id::TEXT
    FROM public.corpus_uploads u
    WHERE u.is_trashed = false
      AND u.status <> 'failed'
      -- One anti-join per key instead of one NOT EXISTS over OR'd keys:
      -- the planner can hash each, where the OR form forced a nested loop.
      AND NOT EXISTS (SELECT 1 FROM public.corpus_index_batches b
                      WHERE b.indexed_active AND b.batch_id = u.batch_id::TEXT)
      AND NOT EXISTS (SELECT 1 FROM public.corpus_index_batches b
                      WHERE b.indexed_active AND b.published_corpus_seq = u.corpus_seq)
      AND NOT EXISTS (SELECT 1 FROM public.corpus_index_batches b
                      WHERE b.indexed_active AND b.source_sha256 = u.sha256)
      AND NOT EXISTS (SELECT 1 FROM public.corpus_index_batches b
                      WHERE b.indexed_active AND b.candidate_sha256 = u.sha256)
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
