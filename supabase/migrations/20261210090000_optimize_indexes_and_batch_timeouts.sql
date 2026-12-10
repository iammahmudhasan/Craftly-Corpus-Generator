-- ============================================================================
-- 22. Drop Redundant Unused Indexes, Remove Temp-Table Catalog Locks, &
--     Apply Explicit Batch Function Timeouts
-- ============================================================================

DROP INDEX IF EXISTS public.idx_corpus_uploads_active_tab_status_created_at;
DROP INDEX IF EXISTS public.idx_corpus_uploads_sha256_prefix;
DROP INDEX IF EXISTS public.idx_corpus_uploads_dataset_active_sort;
DROP INDEX IF EXISTS public.idx_corpus_uploads_quality_notes_trgm;
DROP INDEX IF EXISTS public.idx_corpus_uploads_qc_tab_uploader_sort;
DROP INDEX IF EXISTS public.idx_corpus_uploads_training_tab_uploader_sort;

CREATE OR REPLACE FUNCTION public.check_corpus_duplicates_batch(p_items JSONB)
RETURNS TABLE (
  item_id TEXT,
  is_duplicate BOOLEAN,
  match_type TEXT,
  reason TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
SET statement_timeout = '30s'
AS $$
DECLARE
  v_ids TEXT[];
  v_shas TEXT[];
  v_contents TEXT[];
  v_v21_batches TEXT[];
  v_case_raw_json JSONB[];
  v_case_id_json JSONB[];

  v_all_shas TEXT[];
  v_all_contents TEXT[];
  v_all_v21_batches TEXT[];
  v_all_case_hashes TEXT[];
  v_all_case_ids TEXT[];

  v_matched_upload_shas TEXT[] := ARRAY[]::TEXT[];
  v_matched_upload_contents TEXT[] := ARRAY[]::TEXT[];
  v_matched_upload_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_matched_upload_case_hashes TEXT[] := ARRAY[]::TEXT[];
  v_matched_idx_shas TEXT[] := ARRAY[]::TEXT[];
  v_matched_idx_batches TEXT[] := ARRAY[]::TEXT[];
  v_matched_idx_case_hashes TEXT[] := ARRAY[]::TEXT[];
  v_matched_idx_case_ids TEXT[] := ARRAY[]::TEXT[];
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
    array_agg(CASE WHEN jsonb_typeof(t.elem->'case_raw_hashes') = 'array' THEN t.elem->'case_raw_hashes' ELSE '[]'::jsonb END ORDER BY t.ord),
    array_agg(CASE WHEN jsonb_typeof(t.elem->'case_ids') = 'array' THEN t.elem->'case_ids' ELSE '[]'::jsonb END ORDER BY t.ord)
  INTO v_ids, v_shas, v_contents, v_v21_batches, v_case_raw_json, v_case_id_json
  FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
  WHERE t.ord <= 500;

  IF COALESCE(array_length(v_ids, 1), 0) = 0 THEN
    RETURN;
  END IF;

  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_shas) x WHERE x IS NOT NULL) INTO v_all_shas;
  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_contents) x WHERE x IS NOT NULL) INTO v_all_contents;
  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_v21_batches) x WHERE x IS NOT NULL) INTO v_all_v21_batches;
  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_case_raw_json) j, LATERAL jsonb_array_elements_text(j) x WHERE NULLIF(trim(x), '') IS NOT NULL) INTO v_all_case_hashes;
  SELECT ARRAY(SELECT DISTINCT x FROM unnest(v_case_id_json) j, LATERAL jsonb_array_elements_text(j) x WHERE NULLIF(trim(x), '') IS NOT NULL) INTO v_all_case_ids;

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
    SELECT COALESCE(array_agg(DISTINCT h), ARRAY[]::TEXT[])
    INTO v_matched_upload_case_hashes
    FROM public.corpus_uploads u,
         LATERAL unnest(u.v21_case_raw_hashes) AS h
    WHERE u.v21_case_raw_hashes && v_all_case_hashes
      AND u.is_trashed = false
      AND u.status <> 'failed'
      AND h = ANY(v_all_case_hashes);

    WITH raw_hits AS MATERIALIZED (
      SELECT c.batch_id, c.raw_sha256
      FROM public.corpus_index_cases c
      WHERE c.raw_sha256 = ANY(v_all_case_hashes)
    )
    SELECT COALESCE(array_agg(DISTINCT r.raw_sha256), ARRAY[]::TEXT[])
    INTO v_matched_idx_case_hashes
    FROM raw_hits r
    JOIN public.corpus_index_batches b ON b.batch_id = r.batch_id
    WHERE b.indexed_active = true;
  END IF;

  IF COALESCE(array_length(v_all_case_ids, 1), 0) > 0 THEN
    WITH cid_hits AS MATERIALIZED (
      SELECT c.batch_id, c.cid
      FROM public.corpus_index_cases c
      WHERE c.cid = ANY(v_all_case_ids)
    )
    SELECT COALESCE(array_agg(DISTINCT r.cid), ARRAY[]::TEXT[])
    INTO v_matched_idx_case_ids
    FROM cid_hits r
    JOIN public.corpus_index_batches b ON b.batch_id = r.batch_id
    WHERE b.indexed_active = true;
  END IF;

  RETURN QUERY
  WITH parsed AS (
    SELECT
      u.ord,
      u.item_id,
      u.sha256,
      u.content_sha256,
      u.v21_batch_id,
      ARRAY(SELECT jsonb_array_elements_text(u.case_raw_json)) AS case_raw_hashes,
      ARRAY(SELECT jsonb_array_elements_text(u.case_id_json)) AS case_ids
    FROM unnest(v_ids, v_shas, v_contents, v_v21_batches, v_case_raw_json, v_case_id_json)
      WITH ORDINALITY AS u(item_id, sha256, content_sha256, v21_batch_id, case_raw_json, case_id_json, ord)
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
        WHEN array_length(i.case_raw_hashes, 1) > 0 AND i.case_raw_hashes && v_matched_idx_case_hashes THEN 'indexed_case_content'
        WHEN array_length(i.case_ids, 1) > 0 AND i.case_ids && v_matched_idx_case_ids THEN 'indexed_case_id'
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
        WHEN 'indexed_case_content' THEN 'Already uploaded (identical inner corpus case data)'
        WHEN 'indexed_case_id' THEN 'Already uploaded (duplicate inner case ID)'
        ELSE NULL
      END AS reason
  ) m
  ORDER BY i.ord;
END;
$$;

REVOKE ALL ON FUNCTION public.check_corpus_duplicates_batch(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_corpus_duplicates_batch(JSONB) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.submit_corpus_uploads_batch(p_items JSONB)
RETURNS TABLE (
  item_id TEXT,
  status TEXT,
  reason TEXT,
  upload_id UUID,
  corpus_seq INTEGER,
  storage_path TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
SET statement_timeout = '45s'
AS $$
DECLARE
  v_caller_uid UUID := (SELECT auth.uid());
  v_is_service BOOLEAN :=
    COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin', 'service_role');
  v_base_seq BIGINT := 0;

  v_dup_ids TEXT[] := ARRAY[]::TEXT[];
  v_dup_reasons TEXT[] := ARRAY[]::TEXT[];

  v_seen_shas TEXT[] := ARRAY[]::TEXT[];
  v_seen_contents TEXT[] := ARRAY[]::TEXT[];
  v_seen_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_seen_case_hashes TEXT[] := ARRAY[]::TEXT[];

  v_late_shas TEXT[] := ARRAY[]::TEXT[];
  v_late_contents TEXT[] := ARRAY[]::TEXT[];
  v_late_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_late_case_hashes TEXT[] := ARRAY[]::TEXT[];

  v_out_ids TEXT[] := ARRAY[]::TEXT[];
  v_out_statuses TEXT[] := ARRAY[]::TEXT[];
  v_out_reasons TEXT[] := ARRAY[]::TEXT[];
  v_out_upload_ids UUID[] := ARRAY[]::UUID[];
  v_out_seqs INTEGER[] := ARRAY[]::INTEGER[];
  v_out_paths TEXT[] := ARRAY[]::TEXT[];

  v_ins_idx INT[] := ARRAY[]::INT[];
  v_ins_upload_ids UUID[] := ARRAY[]::UUID[];
  v_ins_batch_uuids UUID[] := ARRAY[]::UUID[];
  v_ins_owners UUID[] := ARRAY[]::UUID[];
  v_ins_filenames TEXT[] := ARRAY[]::TEXT[];
  v_ins_paths TEXT[] := ARRAY[]::TEXT[];
  v_ins_sizes BIGINT[] := ARRAY[]::BIGINT[];
  v_ins_shas TEXT[] := ARRAY[]::TEXT[];
  v_ins_contents TEXT[] := ARRAY[]::TEXT[];
  v_ins_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_ins_case_json JSONB[] := ARRAY[]::JSONB[];
  v_ins_mimes TEXT[] := ARRAY[]::TEXT[];
  v_ins_datasets TEXT[] := ARRAY[]::TEXT[];
  v_ins_models TEXT[] := ARRAY[]::TEXT[];

  v_final_idx INT[] := ARRAY[]::INT[];
  v_final_upload_ids UUID[] := ARRAY[]::UUID[];
  v_final_batch_uuids UUID[] := ARRAY[]::UUID[];
  v_final_owners UUID[] := ARRAY[]::UUID[];
  v_final_filenames TEXT[] := ARRAY[]::TEXT[];
  v_final_paths TEXT[] := ARRAY[]::TEXT[];
  v_final_sizes BIGINT[] := ARRAY[]::BIGINT[];
  v_final_shas TEXT[] := ARRAY[]::TEXT[];
  v_final_contents TEXT[] := ARRAY[]::TEXT[];
  v_final_v21_batches TEXT[] := ARRAY[]::TEXT[];
  v_final_case_json JSONB[] := ARRAY[]::JSONB[];
  v_final_mimes TEXT[] := ARRAY[]::TEXT[];
  v_final_datasets TEXT[] := ARRAY[]::TEXT[];
  v_final_models TEXT[] := ARRAY[]::TEXT[];
  v_final_seqs INTEGER[] := ARRAY[]::INTEGER[];

  v_rec RECORD;
  v_pos INT;
  v_dup_pos INT;
  v_next_seq INT := 0;
  v_uid_new UUID;
  v_case_arr TEXT[];
  v_late_reason TEXT;
BEGIN
  IF v_caller_uid IS NULL AND NOT v_is_service THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RETURN;
  END IF;

  -- Step 1 (NO LOCK): Run global preflight duplicate check across uploads + indexed V21 cases
  SELECT
    COALESCE(array_agg(d.item_id), ARRAY[]::TEXT[]),
    COALESCE(array_agg(d.reason), ARRAY[]::TEXT[])
  INTO v_dup_ids, v_dup_reasons
  FROM public.check_corpus_duplicates_batch(
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', t2.elem->>'id',
            'sha256', t2.elem->>'sha256',
            'content_sha256', t2.elem->>'content_sha256',
            'batch_id', t2.elem->>'v21_batch_id',
            'case_raw_hashes', COALESCE(t2.elem->'case_raw_hashes', '[]'::jsonb),
            'case_ids', COALESCE(t2.elem->'case_ids', '[]'::jsonb)
          )
          ORDER BY t2.ord2
        )
        FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t2(elem, ord2)
        WHERE t2.ord2 <= 100
      ),
      '[]'::JSONB
    )
  ) d
  WHERE d.is_duplicate = true;

  -- Step 2 (NO LOCK): Classify items and deduplicate intra-batch in memory
  FOR v_rec IN
    SELECT
      t.ord::INT AS ord,
      t.elem->>'id' AS item_id,
      NULLIF(trim(t.elem->>'batch_id'), '')::UUID AS batch_uuid,
      CASE
        WHEN v_is_service AND NULLIF(trim(t.elem->>'uploaded_by'), '') IS NOT NULL
          THEN (t.elem->>'uploaded_by')::UUID
        ELSE v_caller_uid
      END AS owner_uid,
      COALESCE(NULLIF(trim(t.elem->>'original_filename'), ''), 'corpus.zip') AS original_filename,
      NULLIF(trim(t.elem->>'storage_path'), '') AS storage_path,
      COALESCE((t.elem->>'file_size_bytes')::BIGINT, 0) AS file_size_bytes,
      NULLIF(lower(trim(t.elem->>'sha256')), '') AS sha256,
      NULLIF(lower(trim(t.elem->>'content_sha256')), '') AS content_sha256,
      NULLIF(trim(t.elem->>'v21_batch_id'), '') AS v21_batch_id,
      COALESCE(
        ARRAY(
          SELECT jsonb_array_elements_text(t.elem->'case_raw_hashes')
          WHERE jsonb_typeof(t.elem->'case_raw_hashes') = 'array'
        ),
        ARRAY[]::TEXT[]
      ) AS case_raw_hashes,
      COALESCE(NULLIF(trim(t.elem->>'mime_type'), ''), 'application/zip') AS mime_type,
      COALESCE(NULLIF(trim(t.elem->>'dataset_name'), ''), 'default-corpus') AS dataset_name,
      COALESCE(NULLIF(trim(t.elem->>'model_version'), ''), 'v1.0') AS model_version
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
    WHERE t.ord <= 100
    ORDER BY t.ord
  LOOP
    v_out_ids := array_append(v_out_ids, v_rec.item_id);
    v_out_paths := array_append(v_out_paths, v_rec.storage_path);
    v_pos := array_length(v_out_ids, 1);

    IF v_rec.owner_uid IS NULL OR v_rec.storage_path IS NULL OR v_rec.batch_uuid IS NULL THEN
      v_out_statuses := array_append(v_out_statuses, 'failed');
      v_out_reasons := array_append(v_out_reasons, 'Invalid upload metadata');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF NOT v_is_service AND (
      left(v_rec.storage_path, length(v_rec.owner_uid::TEXT) + 1) <> v_rec.owner_uid::TEXT || '/'
      OR position('..' IN v_rec.storage_path) > 0
    ) THEN
      v_out_statuses := array_append(v_out_statuses, 'failed');
      v_out_reasons := array_append(v_out_reasons, 'Forbidden storage path');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.file_size_bytes <= 0 OR v_rec.file_size_bytes > 174080 THEN
      v_out_statuses := array_append(v_out_statuses, 'rejected_size');
      v_out_reasons := array_append(v_out_reasons, 'Exceeds 170 KB limit');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    v_dup_pos := array_position(v_dup_ids, v_rec.item_id);
    IF v_dup_pos IS NOT NULL THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, v_dup_reasons[v_dup_pos]);
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.sha256 IS NOT NULL AND v_rec.sha256 = ANY(v_seen_shas) THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, 'Duplicate file content (SHA-256)');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.content_sha256 IS NOT NULL AND v_rec.content_sha256 = ANY(v_seen_contents) THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, 'Duplicate inner archive data (matching ZIP contents)');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.v21_batch_id IS NOT NULL AND v_rec.v21_batch_id = ANY(v_seen_v21_batches) THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, 'Duplicate batch ID in submission');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF array_length(v_rec.case_raw_hashes, 1) > 0 AND v_rec.case_raw_hashes && v_seen_case_hashes THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, 'Duplicate inner corpus case data in batch');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_rec.sha256 IS NOT NULL THEN v_seen_shas := array_append(v_seen_shas, v_rec.sha256); END IF;
    IF v_rec.content_sha256 IS NOT NULL THEN v_seen_contents := array_append(v_seen_contents, v_rec.content_sha256); END IF;
    IF v_rec.v21_batch_id IS NOT NULL THEN v_seen_v21_batches := array_append(v_seen_v21_batches, v_rec.v21_batch_id); END IF;
    IF array_length(v_rec.case_raw_hashes, 1) > 0 THEN v_seen_case_hashes := v_seen_case_hashes || v_rec.case_raw_hashes; END IF;

    v_uid_new := gen_random_uuid();
    v_out_statuses := array_append(v_out_statuses, 'pending');
    v_out_reasons := array_append(v_out_reasons, NULL::TEXT);
    v_out_upload_ids := array_append(v_out_upload_ids, v_uid_new);
    v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);

    v_ins_idx := array_append(v_ins_idx, v_pos);
    v_ins_upload_ids := array_append(v_ins_upload_ids, v_uid_new);
    v_ins_batch_uuids := array_append(v_ins_batch_uuids, v_rec.batch_uuid);
    v_ins_owners := array_append(v_ins_owners, v_rec.owner_uid);
    v_ins_filenames := array_append(v_ins_filenames, v_rec.original_filename);
    v_ins_paths := array_append(v_ins_paths, v_rec.storage_path);
    v_ins_sizes := array_append(v_ins_sizes, v_rec.file_size_bytes);
    v_ins_shas := array_append(v_ins_shas, v_rec.sha256);
    v_ins_contents := array_append(v_ins_contents, v_rec.content_sha256);
    v_ins_v21_batches := array_append(v_ins_v21_batches, v_rec.v21_batch_id);
    v_ins_case_json := array_append(v_ins_case_json, to_jsonb(NULLIF(v_rec.case_raw_hashes, ARRAY[]::TEXT[])));
    v_ins_mimes := array_append(v_ins_mimes, v_rec.mime_type);
    v_ins_datasets := array_append(v_ins_datasets, v_rec.dataset_name);
    v_ins_models := array_append(v_ins_models, v_rec.model_version);
  END LOOP;

  -- Step 3 (BRIEF LOCK): Re-verify against corpus_uploads only, assign serials, bulk INSERT
  IF COALESCE(array_length(v_ins_idx, 1), 0) > 0 THEN
    PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));

    IF COALESCE(array_length(v_seen_shas, 1), 0) > 0 THEN
      SELECT COALESCE(array_agg(DISTINCT u.sha256), ARRAY[]::TEXT[]) INTO v_late_shas
      FROM public.corpus_uploads u WHERE u.sha256 = ANY(v_seen_shas) AND NOT u.is_trashed AND u.status <> 'failed';
    END IF;
    IF COALESCE(array_length(v_seen_contents, 1), 0) > 0 THEN
      SELECT COALESCE(array_agg(DISTINCT u.content_sha256), ARRAY[]::TEXT[]) INTO v_late_contents
      FROM public.corpus_uploads u WHERE u.content_sha256 = ANY(v_seen_contents) AND NOT u.is_trashed AND u.status <> 'failed';
    END IF;
    IF COALESCE(array_length(v_seen_v21_batches, 1), 0) > 0 THEN
      SELECT COALESCE(array_agg(DISTINCT u.v21_batch_id), ARRAY[]::TEXT[]) INTO v_late_v21_batches
      FROM public.corpus_uploads u WHERE u.v21_batch_id = ANY(v_seen_v21_batches) AND NOT u.is_trashed AND u.status <> 'failed';
    END IF;
    IF COALESCE(array_length(v_seen_case_hashes, 1), 0) > 0 THEN
      SELECT COALESCE(array_agg(DISTINCT h), ARRAY[]::TEXT[]) INTO v_late_case_hashes
      FROM public.corpus_uploads u, LATERAL unnest(u.v21_case_raw_hashes) h
      WHERE u.v21_case_raw_hashes && v_seen_case_hashes AND NOT u.is_trashed AND u.status <> 'failed' AND h = ANY(v_seen_case_hashes);
    END IF;

    SELECT COALESCE(MAX(cu.corpus_seq), 0) INTO v_base_seq
    FROM public.corpus_uploads cu
    WHERE cu.corpus_seq IS NOT NULL;

    FOR i IN 1 .. array_length(v_ins_idx, 1) LOOP
      v_pos := v_ins_idx[i];
      v_case_arr := CASE WHEN v_ins_case_json[i] IS NULL OR jsonb_typeof(v_ins_case_json[i]) <> 'array' THEN ARRAY[]::TEXT[] ELSE ARRAY(SELECT jsonb_array_elements_text(v_ins_case_json[i])) END;
      v_late_reason := NULL;

      IF v_ins_shas[i] IS NOT NULL AND v_ins_shas[i] = ANY(v_late_shas) THEN
        v_late_reason := 'Already uploaded (exact file match)';
      ELSIF v_ins_contents[i] IS NOT NULL AND v_ins_contents[i] = ANY(v_late_contents) THEN
        v_late_reason := 'Already uploaded (identical inner archive data)';
      ELSIF v_ins_v21_batches[i] IS NOT NULL AND v_ins_v21_batches[i] = ANY(v_late_v21_batches) THEN
        v_late_reason := 'Already uploaded (duplicate batch ID)';
      ELSIF array_length(v_case_arr, 1) > 0 AND v_case_arr && v_late_case_hashes THEN
        v_late_reason := 'Already uploaded (identical inner corpus case data)';
      END IF;

      IF v_late_reason IS NOT NULL THEN
        v_out_statuses[v_pos] := 'skipped_duplicate';
        v_out_reasons[v_pos] := v_late_reason;
        v_out_upload_ids[v_pos] := NULL;
        v_out_seqs[v_pos] := NULL;
      ELSE
        v_next_seq := v_next_seq + 1;
        v_out_statuses[v_pos] := 'uploaded';
        v_out_seqs[v_pos] := (v_base_seq + v_next_seq)::INTEGER;

        v_final_idx := array_append(v_final_idx, v_pos);
        v_final_upload_ids := array_append(v_final_upload_ids, v_ins_upload_ids[i]);
        v_final_batch_uuids := array_append(v_final_batch_uuids, v_ins_batch_uuids[i]);
        v_final_owners := array_append(v_final_owners, v_ins_owners[i]);
        v_final_filenames := array_append(v_final_filenames, v_ins_filenames[i]);
        v_final_paths := array_append(v_final_paths, v_ins_paths[i]);
        v_final_sizes := array_append(v_final_sizes, v_ins_sizes[i]);
        v_final_shas := array_append(v_final_shas, v_ins_shas[i]);
        v_final_contents := array_append(v_final_contents, v_ins_contents[i]);
        v_final_v21_batches := array_append(v_final_v21_batches, v_ins_v21_batches[i]);
        v_final_case_json := array_append(v_final_case_json, v_ins_case_json[i]);
        v_final_mimes := array_append(v_final_mimes, v_ins_mimes[i]);
        v_final_datasets := array_append(v_final_datasets, v_ins_datasets[i]);
        v_final_models := array_append(v_final_models, v_ins_models[i]);
        v_final_seqs := array_append(v_final_seqs, v_out_seqs[v_pos]);
      END IF;
    END LOOP;

    IF COALESCE(array_length(v_final_idx, 1), 0) > 0 THEN
      PERFORM set_config('craftly.batch_assigning_seq', 'on', true);

      INSERT INTO public.corpus_uploads (
        id, batch_id, uploaded_by, original_filename, storage_path, file_size_bytes,
        sha256, content_sha256, v21_batch_id, v21_case_raw_hashes,
        mime_type, dataset_name, model_version, status, corpus_seq
      )
      SELECT
        u.id,
        u.batch_id,
        u.uploaded_by,
        u.original_filename,
        u.storage_path,
        u.file_size_bytes,
        u.sha256,
        u.content_sha256,
        u.v21_batch_id,
        CASE WHEN u.case_json IS NULL OR jsonb_typeof(u.case_json) <> 'array' THEN NULL ELSE ARRAY(SELECT jsonb_array_elements_text(u.case_json)) END,
        u.mime_type,
        u.dataset_name,
        u.model_version,
        'queued',
        u.corpus_seq
      FROM unnest(
        v_final_upload_ids, v_final_batch_uuids, v_final_owners, v_final_filenames,
        v_final_paths, v_final_sizes, v_final_shas, v_final_contents,
        v_final_v21_batches, v_final_case_json, v_final_mimes, v_final_datasets,
        v_final_models, v_final_seqs
      ) AS u(
        id, batch_id, uploaded_by, original_filename, storage_path, file_size_bytes,
        sha256, content_sha256, v21_batch_id, case_json, mime_type, dataset_name, model_version, corpus_seq
      );
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    o.item_id,
    o.status,
    o.reason,
    o.upload_id,
    o.corpus_seq,
    o.storage_path
  FROM unnest(v_out_ids, v_out_statuses, v_out_reasons, v_out_upload_ids, v_out_seqs, v_out_paths)
    WITH ORDINALITY AS o(item_id, status, reason, upload_id, corpus_seq, storage_path, ord)
  ORDER BY o.ord;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_corpus_uploads_batch(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_corpus_uploads_batch(JSONB) TO authenticated, service_role;
