-- ============================================================================
-- 28. Durable upload intake: fast duplicate checks and staged-upload recovery
-- ============================================================================
-- A browser upload stores the ZIP first (<owner>/.staging_*.zip), then commits
-- its row with submit_corpus_uploads_batch. When that commit timed out, the
-- bytes stayed in storage with no row, the contributor was told to upload
-- again, and orphan cleanup could later delete them. Two fixes:
--   1. The case-hash duplicate check used a GIN "&&" overlap that slows down
--      sharply above ~100 hashes (0.5-2 s for one 8-file batch, run twice,
--      the second time under the global serial lock). A btree lookup table
--      replaces it, so a batch commit no longer queues behind another.
--   2. Staged bytes are never thrown away: orphan cleanup skips .staging_
--      objects unless they are a byte-identical copy of a committed archive,
--      and corpus-upload?action=recover_staged_uploads (pg_cron, every 15 min)
--      screens each unreferenced staged ZIP and commits it for its owner.
-- Design: docs/decisions/0007-durable-upload-intake.md

-- ----------------------------------------------------------------------------
-- 1. Case-hash lookup table (btree), kept in step with corpus_uploads
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.corpus_case_hashes (
  hash TEXT NOT NULL,
  upload_id UUID NOT NULL REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  PRIMARY KEY (hash, upload_id)
);
CREATE INDEX IF NOT EXISTS idx_corpus_case_hashes_upload ON public.corpus_case_hashes (upload_id);
ALTER TABLE public.corpus_case_hashes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.corpus_case_hashes FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.corpus_case_hashes TO service_role;

CREATE OR REPLACE FUNCTION private.sync_corpus_case_hashes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.v21_case_raw_hashes IS NOT DISTINCT FROM NEW.v21_case_raw_hashes THEN
    RETURN NULL;
  END IF;
  DELETE FROM public.corpus_case_hashes WHERE upload_id = NEW.id;
  IF NEW.v21_case_raw_hashes IS NOT NULL THEN
    INSERT INTO public.corpus_case_hashes (hash, upload_id)
    SELECT DISTINCT h, NEW.id
    FROM unnest(NEW.v21_case_raw_hashes) AS h
    WHERE NULLIF(trim(h), '') IS NOT NULL
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.sync_corpus_case_hashes() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sync_corpus_case_hashes ON public.corpus_uploads;
CREATE TRIGGER trg_sync_corpus_case_hashes
  AFTER INSERT OR UPDATE OF v21_case_raw_hashes ON public.corpus_uploads
  FOR EACH ROW
  EXECUTE FUNCTION private.sync_corpus_case_hashes();

INSERT INTO public.corpus_case_hashes (hash, upload_id)
SELECT DISTINCT h, u.id
FROM public.corpus_uploads u, LATERAL unnest(u.v21_case_raw_hashes) AS h
WHERE u.v21_case_raw_hashes IS NOT NULL AND NULLIF(trim(h), '') IS NOT NULL
ON CONFLICT DO NOTHING;
ANALYZE public.corpus_case_hashes;

-- Hashes from p_hashes that an active (not trashed, not failed) upload already holds.
CREATE OR REPLACE FUNCTION private.active_case_hash_matches(p_hashes TEXT[], p_exclude_upload UUID)
RETURNS TEXT[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  -- Join on unnest, not "= ANY(array)": with ~1,000 keys the planner otherwise
  -- picks a bitmap scan that is 20-40x slower.
  SELECT COALESCE(array_agg(DISTINCT x.hash), ARRAY[]::TEXT[])
  FROM unnest(p_hashes) AS k(hash)
  JOIN public.corpus_case_hashes x ON x.hash = k.hash
  JOIN public.corpus_uploads u ON u.id = x.upload_id
  WHERE u.is_trashed = false
    AND u.status <> 'failed'
    AND (p_exclude_upload IS NULL OR u.id <> p_exclude_upload);
$$;
REVOKE ALL ON FUNCTION private.active_case_hash_matches(TEXT[], UUID) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Duplicate checks use the lookup table (bodies otherwise unchanged)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_corpus_duplicates_batch(p_items jsonb)
 RETURNS TABLE(item_id text, is_duplicate boolean, match_type text, reason text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '30s'
AS $function$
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
    v_matched_upload_case_hashes := private.active_case_hash_matches(v_all_case_hashes, NULL);

    WITH raw_hits AS MATERIALIZED (
      SELECT c.batch_id, c.raw_sha256
      FROM unnest(v_all_case_hashes) AS k(h)
      JOIN public.corpus_index_cases c ON c.raw_sha256 = k.h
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
      FROM unnest(v_all_case_ids) AS k(cid)
      JOIN public.corpus_index_cases c ON c.cid = k.cid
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
$function$;

CREATE OR REPLACE FUNCTION public.submit_corpus_uploads_batch(p_items jsonb)
 RETURNS TABLE(item_id text, status text, reason text, upload_id uuid, corpus_seq integer, storage_path text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '45s'
AS $function$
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
  v_ins_format_versions TEXT[] := ARRAY[]::TEXT[];
  v_ins_r12_summaries JSONB[] := ARRAY[]::JSONB[];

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
  v_final_format_versions TEXT[] := ARRAY[]::TEXT[];
  v_final_r12_summaries JSONB[] := ARRAY[]::JSONB[];
  v_final_seqs INTEGER[] := ARRAY[]::INTEGER[];

  v_rec RECORD;
  v_pos INT;
  v_dup_pos INT;
  v_next_seq INT := 0;
  v_uid_new UUID;
  v_case_arr TEXT[];
  v_late_reason TEXT;
  v_obj_size BIGINT;
BEGIN
  IF v_caller_uid IS NULL AND NOT v_is_service THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RETURN;
  END IF;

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
      COALESCE(NULLIF(trim(t.elem->>'model_version'), ''), 'v1.0') AS model_version,
      NULLIF(trim(t.elem->>'format_version'), '') AS format_version,
      CASE
        WHEN jsonb_typeof(t.elem->'r12_summary') = 'object' THEN t.elem->'r12_summary'
        ELSE NULL::JSONB
      END AS r12_summary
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

    IF v_rec.file_size_bytes <= 0 OR v_rec.file_size_bytes > 5242880 THEN
      v_out_statuses := array_append(v_out_statuses, 'rejected_size');
      v_out_reasons := array_append(v_out_reasons, 'Exceeds 5 MB limit');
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

    SELECT NULLIF(o.metadata->>'size', '')::BIGINT
    INTO v_obj_size
    FROM storage.objects o
    WHERE o.bucket_id = 'corpus-archives'
      AND o.name = v_rec.storage_path
    LIMIT 1;

    IF NOT FOUND THEN
      v_out_statuses := array_append(v_out_statuses, 'failed');
      v_out_reasons := array_append(v_out_reasons, 'Staged storage file missing — retry upload');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    IF v_obj_size IS NOT NULL AND v_obj_size <> v_rec.file_size_bytes THEN
      v_out_statuses := array_append(v_out_statuses, 'failed');
      v_out_reasons := array_append(v_out_reasons, 'Staged storage file size mismatch — retry upload');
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
    v_ins_format_versions := array_append(v_ins_format_versions, v_rec.format_version);
    v_ins_r12_summaries := array_append(v_ins_r12_summaries, v_rec.r12_summary);
  END LOOP;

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
      v_late_case_hashes := private.active_case_hash_matches(v_seen_case_hashes, NULL);
    END IF;

    SELECT public.corpus_seq_issued_max() INTO v_base_seq;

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
        v_final_format_versions := array_append(v_final_format_versions, v_ins_format_versions[i]);
        v_final_r12_summaries := array_append(v_final_r12_summaries, v_ins_r12_summaries[i]);
        v_final_seqs := array_append(v_final_seqs, v_out_seqs[v_pos]);
      END IF;
    END LOOP;

    IF COALESCE(array_length(v_final_idx, 1), 0) > 0 THEN
      PERFORM set_config('craftly.batch_assigning_seq', 'on', true);

      INSERT INTO public.corpus_uploads (
        id, batch_id, uploaded_by, original_filename, storage_path, file_size_bytes,
        sha256, content_sha256, v21_batch_id, v21_case_raw_hashes,
        mime_type, dataset_name, model_version, format_version, r12_summary, status, corpus_seq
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
        u.format_version,
        u.r12_summary,
        'queued',
        u.corpus_seq
      FROM unnest(
        v_final_upload_ids, v_final_batch_uuids, v_final_owners, v_final_filenames,
        v_final_paths, v_final_sizes, v_final_shas, v_final_contents,
        v_final_v21_batches, v_final_case_json, v_final_mimes, v_final_datasets,
        v_final_models, v_final_format_versions, v_final_r12_summaries, v_final_seqs
      ) AS u(
        id, batch_id, uploaded_by, original_filename, storage_path, file_size_bytes,
        sha256, content_sha256, v21_batch_id, case_json, mime_type, dataset_name, model_version, format_version, r12_summary, corpus_seq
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
$function$;

CREATE OR REPLACE FUNCTION public.assert_corpus_upload_not_duplicate(p_id uuid, p_sha256 text, p_content_sha256 text, p_v21_batch_id text, p_case_hashes text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF p_sha256 IS NOT NULL AND length(trim(p_sha256)) > 0 AND EXISTS (
    SELECT 1 FROM public.corpus_uploads u
    WHERE u.sha256 = p_sha256 AND u.is_trashed = false AND u.status <> 'failed' AND u.id <> p_id
  ) THEN
    RAISE EXCEPTION 'duplicate_corpus_sha256: Archive already uploaded' USING ERRCODE = '23505';
  END IF;

  IF p_content_sha256 IS NOT NULL AND length(trim(p_content_sha256)) > 0 AND EXISTS (
    SELECT 1 FROM public.corpus_uploads u
    WHERE u.content_sha256 = p_content_sha256 AND u.is_trashed = false AND u.status <> 'failed' AND u.id <> p_id
  ) THEN
    RAISE EXCEPTION 'duplicate_corpus_content_sha256: Identical inner archive data already uploaded'
      USING ERRCODE = '23505';
  END IF;

  IF p_v21_batch_id IS NOT NULL AND length(trim(p_v21_batch_id)) > 0 AND EXISTS (
    SELECT 1 FROM public.corpus_uploads u
    WHERE u.v21_batch_id = p_v21_batch_id AND u.is_trashed = false AND u.status <> 'failed' AND u.id <> p_id
  ) THEN
    RAISE EXCEPTION 'duplicate_corpus_v21_batch_id: Duplicate batch ID already uploaded'
      USING ERRCODE = '23505';
  END IF;

  IF p_case_hashes IS NOT NULL AND array_length(p_case_hashes, 1) > 0
     AND cardinality(private.active_case_hash_matches(p_case_hashes, p_id)) > 0 THEN
    RAISE EXCEPTION 'duplicate_corpus_v21_case_content: Identical inner corpus case data already uploaded'
      USING ERRCODE = '23505';
  END IF;
END;
$function$;

-- ----------------------------------------------------------------------------
-- 3. Staged-upload recovery log
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staged_upload_recoveries (
  storage_path TEXT PRIMARY KEY,
  owner_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  file_size_bytes BIGINT,
  sha256 TEXT,
  status TEXT NOT NULL CHECK (status IN ('recovered', 'duplicate_copy', 'needs_attention', 'failed')),
  detail TEXT,
  upload_id UUID REFERENCES public.corpus_uploads(id) ON DELETE SET NULL,
  corpus_seq INTEGER,
  attempts INTEGER NOT NULL DEFAULT 1,
  object_created_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_staged_upload_recoveries_sha ON public.staged_upload_recoveries (sha256);
ALTER TABLE public.staged_upload_recoveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staged_upload_recoveries FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.staged_upload_recoveries TO authenticated;
GRANT ALL ON public.staged_upload_recoveries TO service_role;
DROP POLICY IF EXISTS staged_upload_recoveries_admin_read ON public.staged_upload_recoveries;
CREATE POLICY staged_upload_recoveries_admin_read ON public.staged_upload_recoveries
  FOR SELECT TO authenticated
  USING (private.is_current_user_admin());

-- Unreferenced browser staging objects old enough that their upload has given up.
-- needs_attention rows wait for an admin; failed rows are retried up to 5 times.
CREATE OR REPLACE FUNCTION public.list_recoverable_staged_uploads(
  p_min_age_minutes INTEGER DEFAULT 20,
  p_limit INTEGER DEFAULT 10
)
RETURNS TABLE (
  storage_path TEXT,
  owner_id UUID,
  size_bytes BIGINT,
  object_created_at TIMESTAMPTZ,
  attempts INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT o.name, split_part(o.name, '/', 1)::UUID, NULLIF(o.metadata->>'size', '')::BIGINT, o.created_at,
         COALESCE(r.attempts, 0)
  FROM storage.objects o
  LEFT JOIN public.staged_upload_recoveries r ON r.storage_path = o.name
  WHERE o.bucket_id = 'corpus-archives'
    AND o.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/\.staging_[^/]+\.zip$'
    AND o.created_at <= now() - make_interval(mins => LEAST(GREATEST(COALESCE(p_min_age_minutes, 20), 15), 525600))
    AND NOT EXISTS (SELECT 1 FROM public.corpus_uploads u WHERE u.storage_path = o.name)
    AND (r.storage_path IS NULL OR (r.status = 'failed' AND r.attempts < 5))
  ORDER BY o.created_at ASC, o.name ASC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 10), 1), 50);
$$;
REVOKE ALL ON FUNCTION public.list_recoverable_staged_uploads(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_recoverable_staged_uploads(INTEGER, INTEGER) TO service_role;

-- Records one recovery outcome, then resolves upload diagnostics whose every
-- failed file is now an active archive.
CREATE OR REPLACE FUNCTION public.record_staged_upload_recovery(
  p_storage_path TEXT,
  p_owner_id UUID,
  p_size BIGINT,
  p_sha256 TEXT,
  p_status TEXT,
  p_detail TEXT,
  p_upload_id UUID,
  p_corpus_seq INTEGER,
  p_object_created_at TIMESTAMPTZ
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_resolved INTEGER := 0;
BEGIN
  INSERT INTO public.staged_upload_recoveries AS r (
    storage_path, owner_id, file_size_bytes, sha256, status, detail, upload_id, corpus_seq, object_created_at
  ) VALUES (
    p_storage_path, p_owner_id, p_size, p_sha256, p_status, left(p_detail, 1000), p_upload_id, p_corpus_seq, p_object_created_at
  )
  ON CONFLICT (storage_path) DO UPDATE SET
    sha256 = COALESCE(EXCLUDED.sha256, r.sha256),
    status = EXCLUDED.status,
    detail = EXCLUDED.detail,
    upload_id = COALESCE(EXCLUDED.upload_id, r.upload_id),
    corpus_seq = COALESCE(EXCLUDED.corpus_seq, r.corpus_seq),
    attempts = r.attempts + 1,
    updated_at = now();

  IF p_status IN ('recovered', 'duplicate_copy') THEN
    WITH done AS (
      SELECT d.id
      FROM public.upload_diagnostics d
      WHERE d.status = 'open'
        AND d.stage = 'db_commit'
        AND jsonb_typeof(d.sample_items) = 'array'
        AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(d.sample_items) x WHERE x->>'file_sha256' = p_sha256
        )
        AND NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(d.sample_items) x
          WHERE NOT EXISTS (
            SELECT 1 FROM public.corpus_uploads u
            WHERE u.sha256 = x->>'file_sha256' AND u.is_trashed = false AND u.status <> 'failed'
          )
        )
    )
    UPDATE public.upload_diagnostics d
    SET status = 'resolved',
        resolution_note = 'Recovered automatically from the staged upload: every file in this report is now in the corpus. No re-upload needed.',
        resolved_at = now(),
        updated_at = now()
    FROM done
    WHERE d.id = done.id;
    GET DIAGNOSTICS v_resolved = ROW_COUNT;
  END IF;
  RETURN v_resolved;
END;
$$;
REVOKE ALL ON FUNCTION public.record_staged_upload_recovery(TEXT, UUID, BIGINT, TEXT, TEXT, TEXT, UUID, INTEGER, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_staged_upload_recovery(TEXT, UUID, BIGINT, TEXT, TEXT, TEXT, UUID, INTEGER, TIMESTAMPTZ) TO service_role;

-- ----------------------------------------------------------------------------
-- 4. Orphan cleanup never deletes staged bytes that were not recovered
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_orphaned_corpus_storage_objects(
  p_limit INTEGER DEFAULT 100,
  p_min_age_minutes INTEGER DEFAULT 60
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'storage'
AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
  v_min_age INT := LEAST(GREATEST(COALESCE(p_min_age_minutes, 60), 5), 525600);
  v_total_orphans BIGINT := 0;
  v_objects JSONB := '[]'::jsonb;
BEGIN
  WITH c AS (
    SELECT o.name AS storage_path, COALESCE((o.metadata->>'size')::bigint, 0) AS size_bytes, o.created_at
    FROM storage.objects o
    WHERE o.bucket_id = 'corpus-archives'
      AND o.created_at <= NOW() - make_interval(mins => v_min_age)
      AND (
        o.name LIKE '%/.staging_%'
        OR o.name LIKE '%/.staged_commit_%'
        OR o.name LIKE '%/.trashed_%'
        OR o.name LIKE 'pending/%'
      )
      -- A browser staging object may hold the only copy of an upload whose commit
      -- failed: delete it only once recovery found it is a byte-identical copy.
      AND (
        o.name NOT LIKE '%/.staging_%'
        OR EXISTS (
          SELECT 1 FROM public.staged_upload_recoveries r
          WHERE r.storage_path = o.name AND r.status = 'duplicate_copy'
        )
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.corpus_uploads u WHERE u.storage_path = o.name
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.corpus_staging cs WHERE cs.storage_path = o.name
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.corpus_index_batches cb
        WHERE cb.original_storage_path = o.name OR cb.candidate_storage_path = o.name
      )
  )
  SELECT
    (SELECT COUNT(*) FROM c),
    (SELECT COALESCE(jsonb_agg(to_jsonb(sub)), '[]'::jsonb)
     FROM (SELECT c.storage_path, c.size_bytes, c.created_at FROM c ORDER BY c.created_at ASC, c.storage_path ASC LIMIT v_limit) sub)
  INTO v_total_orphans, v_objects;

  RETURN jsonb_build_object(
    'total_orphans', v_total_orphans,
    'min_age_minutes', v_min_age,
    'objects', v_objects
  );
END;
$$;
REVOKE ALL ON FUNCTION public.list_orphaned_corpus_storage_objects(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_orphaned_corpus_storage_objects(INTEGER, INTEGER) TO service_role;

-- ----------------------------------------------------------------------------
-- 5. Scheduled recovery (pg_cron -> corpus-upload, authenticated by a vault secret)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'staged_recovery_secret') THEN
    PERFORM vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'staged_recovery_secret');
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_staged_recovery_secret(p_secret TEXT)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_secret IS NOT NULL AND length(p_secret) >= 32 AND EXISTS (
    SELECT 1 FROM vault.decrypted_secrets
    WHERE name = 'staged_recovery_secret' AND decrypted_secret = p_secret
  );
$$;
REVOKE ALL ON FUNCTION public.verify_staged_recovery_secret(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_staged_recovery_secret(TEXT) TO service_role;

-- Schedules (or reschedules) recovery every 15 minutes for this environment.
-- Run once per environment with that environment's function URL, e.g.
--   SELECT public.schedule_staged_upload_recovery('https://<ref>.supabase.co/functions/v1/corpus-upload');
CREATE OR REPLACE FUNCTION public.schedule_staged_upload_recovery(p_function_url TEXT)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_job BIGINT;
BEGIN
  IF p_function_url IS NULL OR p_function_url !~ '^https://[A-Za-z0-9.-]+/functions/v1/corpus-upload$' THEN
    RAISE EXCEPTION 'invalid_function_url' USING ERRCODE = '22023';
  END IF;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'staged-upload-recovery';
  SELECT cron.schedule(
    'staged-upload-recovery',
    '*/15 * * * *',
    format(
      $job$SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-recovery-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'staged_recovery_secret')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 120000
      );$job$,
      p_function_url || '?action=recover_staged_uploads'
    )
  ) INTO v_job;
  RETURN v_job;
END;
$$;
REVOKE ALL ON FUNCTION public.schedule_staged_upload_recovery(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schedule_staged_upload_recovery(TEXT) TO service_role;
