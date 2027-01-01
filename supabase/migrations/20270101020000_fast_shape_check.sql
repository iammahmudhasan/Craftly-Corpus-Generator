-- The templated-work check (ADR 0019) asks the same question as before and answers it faster.
-- It joined the stored archives to the whole corpus_uploads table and ran twice per file, so a commit
-- of 20 files took 5-6 seconds and one cold file up to 10. Now each matching archive is one
-- primary-key lookup. Same rule, same answer (docs/decisions/0062).
CREATE OR REPLACE FUNCTION private.case_shape_repeats(p_keys jsonb, p_seen integer[] DEFAULT '{}'::integer[], p_self uuid DEFAULT NULL::uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO ''
SET enable_seqscan TO 'off'
AS $function$
DECLARE
  -- The planner overrates how many rows share one of 300 keys and would read the whole table.
  v_all INTEGER[];
  v_known INTEGER[];
  v_like JSONB;
  v_out JSONB;
BEGIN
  IF p_keys IS NULL OR jsonb_typeof(p_keys) <> 'object' THEN RETURN NULL; END IF;
  SELECT COALESCE(array_agg(DISTINCT x.k::INTEGER), '{}') INTO v_all
  FROM jsonb_each(p_keys) c, jsonb_array_elements_text(c.value) x(k);

  -- Stored archives with one of these keys: one primary-key lookup each, never a join whose size
  -- the planner has to guess (its guess turned this check into seconds).
  WITH hits AS MATERIALIZED (
    SELECT s.upload_id, s.keys FROM private.corpus_case_shapes s
    WHERE s.keys && v_all AND s.upload_id IS DISTINCT FROM p_self
  ), live AS MATERIALIZED (
    SELECT (SELECT u.corpus_seq FROM public.corpus_uploads u
            WHERE u.id = h.upload_id AND NOT u.is_trashed AND u.status <> 'failed') AS corpus_seq,
           ARRAY(SELECT unnest(h.keys) INTERSECT SELECT unnest(v_all)) AS shared
    FROM hits h
  ), counted AS MATERIALIZED (
    SELECT l.corpus_seq, l.shared FROM live l WHERE l.corpus_seq IS NOT NULL
  )
  SELECT
    ARRAY(SELECT DISTINCT unnest(c.shared) FROM counted c),
    (SELECT COALESCE(jsonb_agg(t.corpus_seq), '[]') FROM (
      SELECT c.corpus_seq FROM counted c ORDER BY cardinality(c.shared) DESC, c.corpus_seq LIMIT 3) t)
  INTO v_known, v_like;
  v_known := v_known || ARRAY(SELECT unnest(p_seen) INTERSECT SELECT unnest(v_all));

  WITH k AS (
    SELECT c.key AS cid, x.k::INTEGER AS k, min(c.key) OVER (PARTITION BY x.k) AS first_cid
    FROM jsonb_each(p_keys) c, jsonb_array_elements_text(c.value) x(k)
  ), rep AS (
    SELECT DISTINCT k.cid FROM k WHERE k.first_cid <> k.cid OR k.k = ANY(v_known)
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM jsonb_object_keys(p_keys)),
    'repeated', (SELECT count(*) FROM rep),
    'sample', (SELECT COALESCE(jsonb_agg(r.cid), '[]') FROM (SELECT cid FROM rep ORDER BY cid LIMIT 5) r),
    'like', v_like
  ) INTO v_out;
  RETURN v_out;
END;
$function$;
REVOKE ALL ON FUNCTION private.case_shape_repeats(jsonb, integer[], uuid) FROM PUBLIC, anon, authenticated;
