-- The storage and index audit reads every upload and storage row. Each API upload asks for it,
-- and a clean one stood for only two minutes, so a steady stream of uploads ran it all day, and
-- several at once when it was slow. Now a clean audit stands for ten minutes and only one runs at
-- a time; the others use the stored state. Exact duplicates are still checked in every commit.
-- Safe to run twice.
SET lock_timeout = '3s';
DO $do$
DECLARE
  v_def TEXT := pg_get_functiondef('public.run_corpus_storage_and_index_audit()'::regprocedure);
  v_age TEXT := 'now() - interval ''2 minutes''';
  v_end TEXT := '  v_storage_audit := public.get_corpus_storage_audit();';
BEGIN
  IF position('pg_try_advisory_xact_lock' IN v_def) > 0 THEN RETURN; END IF;
  IF (length(v_def) - length(replace(v_def, v_age, ''))) / length(v_age) <> 1
     OR (length(v_def) - length(replace(v_def, v_end, ''))) / length(v_end) <> 1 THEN
    RAISE EXCEPTION 'run_corpus_storage_and_index_audit: anchor not found exactly once';
  END IF;
  v_def := replace(v_def, v_age, 'now() - interval ''10 minutes''');
  v_def := replace(v_def, v_end, '  -- Another run is under way: its result will be the stored state.
  IF NOT pg_try_advisory_xact_lock(hashtext(''public.run_corpus_storage_and_index_audit'')) THEN
    RETURN jsonb_build_object(''ok'', true, ''has_drift'', false, ''recent'', true, ''running'', true);
  END IF;

' || v_end);
  EXECUTE v_def;
END;
$do$;
