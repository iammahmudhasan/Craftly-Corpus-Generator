-- Fix: CLI uploads failed with "DELETE requires a WHERE clause".
--
-- The coverage-cache trigger from upload_path_speed emptied the cache with a
-- bare DELETE. Requests through PostgREST run with Supabase's safeupdate guard,
-- which refuses DELETE and UPDATE without a WHERE clause, so every statement
-- that wrote corpus_index_cases / corpus_index_batches / corpus_coverage_targets
-- through the API (commit_screened_corpus_batch for CLI and API uploads, the
-- reconcile) failed. WHERE true keeps the same effect and passes the guard.

SET lock_timeout = '3s';

CREATE OR REPLACE FUNCTION private.clear_corpus_coverage_snapshot_cache()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM private.corpus_coverage_snapshot_cache WHERE true;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.clear_corpus_coverage_snapshot_cache() FROM PUBLIC, anon, authenticated;
