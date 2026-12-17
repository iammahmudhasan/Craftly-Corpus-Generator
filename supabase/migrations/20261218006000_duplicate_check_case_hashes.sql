-- Duplicate checks no longer read the legacy case table.
--
-- check_corpus_duplicates_batch matched case content against the legacy
-- corpus_index_cases (raw_sha256) and its case IDs (cid). Since
-- 20261218005000 every legacy case hash is in corpus_case_hashes, which the
-- v21_case_content check already reads, so the legacy case lookups are
-- dropped. The legacy case IDs ('v21-<batch hash>-cNN') belong only to those
-- archives, whose re-upload is still caught by file SHA, batch ID and case
-- content. The archive-level checks against corpus_index_batches remain.
CREATE OR REPLACE FUNCTION public.check_corpus_duplicates_batch(p_items JSONB)
RETURNS TABLE(item_id TEXT, is_duplicate BOOLEAN, match_type TEXT, reason TEXT)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
SET statement_timeout = '30s'
AS $function$
DECLARE
  v_ids TEXT[];
  v_shas TEXT[];
  v_contents TEXT[];
  v_v21_batches TEXT[];
  v_case_raw_json JSONB[];

  v_all_shas TEXT[];
  v_all_contents TEXT[];
  v_all_v21_batches TEXT[];
  v_all_case_hashes TEXT[];

  v_matched_upload_shas TEXT[] := ARRAY[]::TEXT[];
  v_matched_upload_contents TEXT[] := ARRAY[]::TEXT[];
  v_matched_upload_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_matched_upload_case_hashes TEXT[] := ARRAY[]::TEXT[];
  v_matched_idx_shas TEXT[] := ARRAY[]::TEXT[];
  v_matched_idx_batches TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF (SELECT auth.uid()) IS NULL
     AND COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role') THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RETURN;
  END IF;

  SELECT
    array_agg(t.elem->>'id' ORDER BY t.ord),
    array_agg(NULLIF(lower(trim(t.elem->>'sha256')), '') ORDER BY t.ord),
    array_agg(NULLIF(lower(trim(t.elem->>'content_sha256')), '') ORDER BY t.ord),
    array_agg(NULLIF(trim(t.elem->>'batch_id'), '') ORDER BY t.ord),
    array_agg(CASE WHEN jsonb_typeof(t.elem->'case_raw_hashes') = 'array' THEN t.elem->'case_raw_hashes' ELSE '[]'::jsonb END ORDER BY t.ord)
  INTO v_ids, v_shas, v_contents, v_v21_batches, v_case_raw_json
  FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
  WHERE t.ord <= 500;

  IF COALESCE(array_length(v_ids, 1), 0) = 0 THEN
    RETURN;
  END IF;

  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_shas) x WHERE x IS NOT NULL) INTO v_all_shas;
  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_contents) x WHERE x IS NOT NULL) INTO v_all_contents;
  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_v21_batches) x WHERE x IS NOT NULL) INTO v_all_v21_batches;
  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_case_raw_json) j, LATERAL jsonb_array_elements_text(j) x WHERE NULLIF(trim(x), '') IS NOT NULL) INTO v_all_case_hashes;

  IF COALESCE(array_length(v_all_shas, 1), 0) > 0 THEN
    SELECT COALESCE(array_agg(DISTINCT u.sha256), ARRAY[]::TEXT[])
    INTO v_matched_upload_shas
    FROM public.corpus_uploads u
    WHERE u.sha256 = ANY(v_all_shas)
      AND u.is_trashed = false
      AND u.status <> 'failed';

    SELECT COALESCE(array_agg(DISTINCT b.source_sha256), ARRAY[]::TEXT[])
    INTO v_matched_idx_shas
    FROM public.corpus_index_batches b
    WHERE b.source_sha256 = ANY(v_all_shas)
      AND b.indexed_active = true;
  END IF;

  IF COALESCE(array_length(v_all_contents, 1), 0) > 0 THEN
    SELECT COALESCE(array_agg(DISTINCT u.content_sha256), ARRAY[]::TEXT[])
    INTO v_matched_upload_contents
    FROM public.corpus_uploads u
    WHERE u.content_sha256 = ANY(v_all_contents)
      AND u.is_trashed = false
      AND u.status <> 'failed';
  END IF;

  IF COALESCE(array_length(v_all_v21_batches, 1), 0) > 0 THEN
    SELECT COALESCE(array_agg(DISTINCT u.v21_batch_id), ARRAY[]::TEXT[])
    INTO v_matched_upload_v21_batches
    FROM public.corpus_uploads u
    WHERE u.v21_batch_id = ANY(v_all_v21_batches)
      AND u.is_trashed = false
      AND u.status <> 'failed';

    SELECT COALESCE(array_agg(DISTINCT b.batch_id), ARRAY[]::TEXT[])
    INTO v_matched_idx_batches
    FROM public.corpus_index_batches b
    WHERE b.batch_id = ANY(v_all_v21_batches)
      AND b.indexed_active = true;
  END IF;

  IF COALESCE(array_length(v_all_case_hashes, 1), 0) > 0 THEN
    v_matched_upload_case_hashes := private.active_case_hash_matches(v_all_case_hashes, NULL);
  END IF;


  RETURN QUERY
  WITH parsed AS (
    SELECT
      u.ord,
      u.item_id,
      u.sha256,
      u.content_sha256,
      u.v21_batch_id,
      ARRAY(SELECT jsonb_array_elements_text(u.case_raw_json)) AS case_raw_hashes
    FROM unnest(v_ids, v_shas, v_contents, v_v21_batches, v_case_raw_json)
      WITH ORDINALITY AS u(item_id, sha256, content_sha256, v21_batch_id, case_raw_json, ord)
  )
  SELECT
    i.item_id,
    (m.match_type IS NOT NULL) AS is_duplicate,
    m.match_type,
    m.reason
  FROM parsed i
  CROSS JOIN LATERAL (
    SELECT
      CASE
        WHEN i.sha256 IS NOT NULL AND i.sha256 = ANY(v_matched_upload_shas) THEN 'sha256'
        WHEN i.content_sha256 IS NOT NULL AND i.content_sha256 = ANY(v_matched_upload_contents) THEN 'content_sha256'
        WHEN i.v21_batch_id IS NOT NULL AND i.v21_batch_id = ANY(v_matched_upload_v21_batches) THEN 'v21_batch_id'
        WHEN array_length(i.case_raw_hashes, 1) > 0 AND i.case_raw_hashes && v_matched_upload_case_hashes THEN 'v21_case_content'
        WHEN i.sha256 IS NOT NULL AND i.sha256 = ANY(v_matched_idx_shas) THEN 'indexed_batch_sha'
        WHEN i.v21_batch_id IS NOT NULL AND i.v21_batch_id = ANY(v_matched_idx_batches) THEN 'indexed_batch_id'
        ELSE NULL
      END AS match_type
  ) raw_m
  CROSS JOIN LATERAL (
    SELECT
      raw_m.match_type,
      CASE raw_m.match_type
        WHEN 'sha256' THEN 'Already uploaded (exact file match)'
        WHEN 'content_sha256' THEN 'Already uploaded (identical inner archive data)'
        WHEN 'v21_batch_id' THEN 'Already uploaded (duplicate batch ID)'
        WHEN 'v21_case_content' THEN 'Already uploaded (identical inner corpus case data)'
        WHEN 'indexed_batch_sha' THEN 'Already uploaded (archive already indexed)'
        WHEN 'indexed_batch_id' THEN 'Already uploaded (duplicate batch ID)'
        ELSE NULL
      END AS reason
  ) m
  ORDER BY i.ord;
END;
$function$;

REVOKE ALL ON FUNCTION public.check_corpus_duplicates_batch(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_corpus_duplicates_batch(JSONB) TO authenticated, service_role;
