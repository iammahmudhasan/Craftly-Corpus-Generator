-- Upload path speed: keep the database free for sign-in and uploads.
-- Every upload ran the storage and index audit (up to 8 s: it unpacked the stored
-- case-hash array of every upload row) and read the coverage snapshot up to three
-- times (about 4 s each, recomputed from the frozen V21 index every time). With
-- two shared CPU cores, a contributor sending many ZIPs at once kept the database
-- busy and others' sign-ins and uploads ran into timeouts; an audit that timed out
-- also left index_status stuck at 'stale', which refused API uploads for hours.

-- Never wait behind live traffic: fail the migration rather than block the site.
SET lock_timeout = '3s';

-- 1. Which uploads carry case hashes, kept in a small side table by a trigger, so the
-- audit reads no array and no corpus_uploads row is rewritten (a rewrite would lock the
-- table and send every row change to every open browser through Realtime).
CREATE TABLE IF NOT EXISTS private.corpus_uploads_with_hashes (
  upload_id UUID PRIMARY KEY
);
REVOKE ALL ON TABLE private.corpus_uploads_with_hashes FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.track_corpus_upload_hashes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF COALESCE(cardinality(NEW.v21_case_raw_hashes), 0) > 0 THEN
    INSERT INTO private.corpus_uploads_with_hashes (upload_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
  ELSIF TG_OP = 'UPDATE' THEN
    DELETE FROM private.corpus_uploads_with_hashes WHERE upload_id = NEW.id;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.track_corpus_upload_hashes() FROM PUBLIC, anon, authenticated;

INSERT INTO private.corpus_uploads_with_hashes (upload_id)
SELECT u.id FROM public.corpus_uploads u
WHERE COALESCE(cardinality(u.v21_case_raw_hashes), 0) > 0
ON CONFLICT DO NOTHING;
ANALYZE private.corpus_uploads_with_hashes;

-- The audit reads the stored flag.
CREATE OR REPLACE FUNCTION public.run_corpus_storage_and_index_audit()
 RETURNS jsonb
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
  -- A clean audit less than two minutes old stands: a bulk upload no longer scans
  -- storage and the index once per ZIP. Drift is always re-checked.
  IF EXISTS (
    SELECT 1 FROM public.corpus_reconciliation_state s
    WHERE s.id = 'primary'
      AND s.index_status = 'ready'
      AND (s.audit_summary->>'audited_at')::TIMESTAMPTZ > now() - interval '2 minutes'
  ) THEN
    RETURN jsonb_build_object('ok', true, 'has_drift', false, 'recent', true);
  END IF;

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

-- 2. Coverage snapshot: computed once and kept until the index or the targets change.
CREATE TABLE IF NOT EXISTS private.corpus_coverage_snapshot_cache (
  cache_key TEXT PRIMARY KEY,
  snapshot JSONB NOT NULL,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
REVOKE ALL ON TABLE private.corpus_coverage_snapshot_cache FROM PUBLIC, anon, authenticated;

DO $do$
BEGIN
  IF to_regprocedure('private.compute_corpus_coverage_snapshot(integer,text,text)') IS NULL THEN
    ALTER FUNCTION public.get_corpus_coverage_snapshot(INTEGER, TEXT, TEXT) RENAME TO compute_corpus_coverage_snapshot;
    ALTER FUNCTION public.compute_corpus_coverage_snapshot(INTEGER, TEXT, TEXT) SET SCHEMA private;
  END IF;
END;
$do$;
REVOKE ALL ON FUNCTION private.compute_corpus_coverage_snapshot(INTEGER, TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_corpus_coverage_snapshot(
  p_limit INTEGER DEFAULT 12,
  p_after_family TEXT DEFAULT '',
  p_after_domain TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_key TEXT := concat_ws('|', LEAST(GREATEST(COALESCE(p_limit, 12), 1), 200), COALESCE(p_after_family, ''), COALESCE(p_after_domain, ''));
  v_snapshot JSONB;
BEGIN
  SELECT c.snapshot INTO v_snapshot
  FROM private.corpus_coverage_snapshot_cache c
  WHERE c.cache_key = v_key AND c.computed_at > now() - interval '6 hours';
  IF v_snapshot IS NOT NULL THEN
    RETURN v_snapshot;
  END IF;

  v_snapshot := private.compute_corpus_coverage_snapshot(p_limit, p_after_family, p_after_domain);
  INSERT INTO private.corpus_coverage_snapshot_cache AS c (cache_key, snapshot, computed_at)
  VALUES (v_key, v_snapshot, now())
  ON CONFLICT (cache_key) DO UPDATE SET snapshot = EXCLUDED.snapshot, computed_at = EXCLUDED.computed_at;
  RETURN v_snapshot;
END;
$$;
REVOKE ALL ON FUNCTION public.get_corpus_coverage_snapshot(INTEGER, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_corpus_coverage_snapshot(INTEGER, TEXT, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION private.clear_corpus_coverage_snapshot_cache()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM private.corpus_coverage_snapshot_cache;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.clear_corpus_coverage_snapshot_cache() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_coverage_cache_cases ON public.corpus_index_cases;
CREATE TRIGGER trg_coverage_cache_cases
  AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.corpus_index_cases
  FOR EACH STATEMENT EXECUTE FUNCTION private.clear_corpus_coverage_snapshot_cache();
DROP TRIGGER IF EXISTS trg_coverage_cache_batches ON public.corpus_index_batches;
CREATE TRIGGER trg_coverage_cache_batches
  AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.corpus_index_batches
  FOR EACH STATEMENT EXECUTE FUNCTION private.clear_corpus_coverage_snapshot_cache();
DROP TRIGGER IF EXISTS trg_coverage_cache_targets ON public.corpus_coverage_targets;
CREATE TRIGGER trg_coverage_cache_targets
  AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.corpus_coverage_targets
  FOR EACH STATEMENT EXECUTE FUNCTION private.clear_corpus_coverage_snapshot_cache();

-- 3. Keep the side table current. Last, so the lock it takes on corpus_uploads is
-- held only until this migration commits.
DROP TRIGGER IF EXISTS trg_corpus_uploads_track_hashes ON public.corpus_uploads;
CREATE TRIGGER trg_corpus_uploads_track_hashes
  AFTER INSERT OR UPDATE OF v21_case_raw_hashes ON public.corpus_uploads
  FOR EACH ROW EXECUTE FUNCTION private.track_corpus_upload_hashes();
