-- One corpus ZIP must be 200–800 KB (docs/decisions/0017-upload-size-range.md). The website
-- commits through submit_corpus_uploads_batch, which already compares the declared size with
-- the stored object, so the rule here cannot be skipped by an old tab or a hand-made request.
-- Existing archives are not touched. Same numbers and text as uploadSize.model.ts and
-- corpus-upload/upload_size.ts.
CREATE OR REPLACE FUNCTION private.corpus_size_refusal(p_bytes BIGINT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_bytes BETWEEN 204800 AND 819200 THEN NULL
    ELSE 'Archive is ' || to_char(round(COALESCE(p_bytes, 0) / 1024.0, 1), 'FM9999999990.0')
      || ' KB; a corpus ZIP must be 200–800 KB. '
      || CASE WHEN COALESCE(p_bytes, 0) < 204800
           THEN 'Put about 60 cases with their full real source pages in one ZIP; never pad or repeat text.'
           ELSE 'Split the cases into two ZIPs.' END
  END;
$$;
REVOKE ALL ON FUNCTION private.corpus_size_refusal(BIGINT) FROM PUBLIC, anon, authenticated;

-- The edit must apply exactly once, and re-running this migration changes nothing.
DO $$
DECLARE
  v_def TEXT := pg_get_functiondef('public.submit_corpus_uploads_batch(jsonb)'::regprocedure);
  v_if TEXT := 'IF v_rec.file_size_bytes <= 0 OR v_rec.file_size_bytes > 5242880 THEN';
  v_reason TEXT := 'v_out_reasons := array_append(v_out_reasons, ''Exceeds 5 MB limit'');';
BEGIN
  IF position('private.corpus_size_refusal' IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_if, ''))) / length(v_if) <> 1
     OR (length(v_def) - length(replace(v_def, v_reason, ''))) / length(v_reason) <> 1 THEN
    RAISE EXCEPTION 'submit_corpus_uploads_batch: size-check anchor not found exactly once';
  END IF;
  v_def := replace(v_def, v_if, 'IF private.corpus_size_refusal(v_rec.file_size_bytes) IS NOT NULL THEN');
  v_def := replace(v_def, v_reason, 'v_out_reasons := array_append(v_out_reasons, private.corpus_size_refusal(v_rec.file_size_bytes));');
  EXECUTE v_def;
END;
$$;
