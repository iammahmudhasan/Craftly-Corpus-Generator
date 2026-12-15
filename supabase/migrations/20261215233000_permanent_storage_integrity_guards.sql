-- ============================================================================
-- Permanent Storage Integrity Guards & Stage-First Commit Consistency
-- ============================================================================
-- Prevents any active corpus_uploads row from referencing a missing or
-- size-mismatched object in storage.objects (corpus-archives), verifies
-- destination objects before serial/batch storage_path updates, supports
-- stage-first commits in commit_screened_corpus_batch, includes file_size_bytes
-- in list_non_canonical_storage_uploads, and restricts orphan pruning to
-- temporary .staging_/.staged_commit_/.trashed_/pending paths.

-- ----------------------------------------------------------------------------
-- 1. Hard DB Trigger: active corpus_uploads rows MUST have a matching object
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.verify_corpus_upload_storage_object()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_obj_size BIGINT;
BEGIN
  IF COALESCE(current_setting('craftly.bypass_storage_check', true), 'off') = 'on' THEN
    RETURN NEW;
  END IF;

  IF COALESCE(NEW.is_trashed, false) = false
     AND NEW.status <> 'failed'
     AND NEW.storage_path IS NOT NULL
  THEN
    SELECT NULLIF(o.metadata->>'size', '')::BIGINT
    INTO v_obj_size
    FROM storage.objects o
    WHERE o.bucket_id = 'corpus-archives'
      AND o.name = NEW.storage_path
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Storage object missing in corpus-archives for storage_path=%', NEW.storage_path
        USING ERRCODE = '23514';
    END IF;

    IF v_obj_size IS NOT NULL
       AND COALESCE(NEW.file_size_bytes, 0) > 0
       AND v_obj_size <> NEW.file_size_bytes
    THEN
      RAISE EXCEPTION 'Storage object size mismatch in corpus-archives (% != %) for storage_path=%',
        v_obj_size, NEW.file_size_bytes, NEW.storage_path
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_verify_corpus_storage_exists ON public.corpus_uploads;
CREATE TRIGGER trg_verify_corpus_storage_exists
  BEFORE INSERT OR UPDATE OF storage_path, is_trashed, status ON public.corpus_uploads
  FOR EACH ROW
  EXECUTE FUNCTION public.verify_corpus_upload_storage_object();

-- ----------------------------------------------------------------------------
-- 2. submit_corpus_uploads_batch: verify staged blob exists & matches byte size
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.submit_corpus_uploads_batch(p_items jsonb)
RETURNS TABLE(item_id text, status text, reason text, upload_id uuid, corpus_seq integer, storage_path text)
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

  -- Step 1 (NO LOCK): Run global preflight duplicate check across uploads + indexed cases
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

  -- Step 2 (NO LOCK): Classify items, check storage presence, and deduplicate intra-batch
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

    -- Verify staged storage object actually exists in storage.objects before reserving serial/inserting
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
$$;

REVOKE ALL ON FUNCTION public.submit_corpus_uploads_batch(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_corpus_uploads_batch(JSONB) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. commit_screened_corpus_batch: support stage_first so blob always exists
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.commit_screened_corpus_batch(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_batch_id TEXT := p_payload->>'batch_id';
  v_source_sha TEXT := p_payload->>'source_sha256';
  v_candidate_sha TEXT := p_payload->>'candidate_sha256';
  v_content_sha TEXT := NULLIF(lower(trim(p_payload->>'content_sha256')), '');
  v_projection TEXT := p_payload->>'projection_hash';
  v_mode TEXT := COALESCE(p_payload->>'mode', 'admit');
  v_uploaded_by UUID := NULLIF(p_payload->>'uploaded_by', '')::UUID;
  v_orig_filename TEXT := COALESCE(NULLIF(p_payload->>'original_filename', ''), 'corpus.zip');
  v_dataset_name TEXT := COALESCE(NULLIF(p_payload->>'dataset_name', ''), 'default-corpus');
  v_model_version TEXT := COALESCE(NULLIF(p_payload->>'model_version', ''), 'v1.0');
  v_format_version TEXT := NULLIF(trim(p_payload->>'format_version'), '');
  v_r12_summary JSONB := CASE
    WHEN jsonb_typeof(p_payload->'r12_summary') = 'object' THEN p_payload->'r12_summary'
    ELSE NULL::JSONB
  END;
  v_storage_path TEXT := p_payload->>'storage_path';
  v_target_storage_path TEXT := p_payload->>'storage_path';
  v_stage_first BOOLEAN := COALESCE((p_payload->>'stage_first')::BOOLEAN, false);
  v_orig_storage_path TEXT := p_payload->>'original_storage_path';
  v_cand_storage_path TEXT := p_payload->>'candidate_storage_path';
  v_file_size BIGINT := COALESCE((p_payload->>'file_size_bytes')::BIGINT, 0);
  v_upload_batch_uuid UUID := COALESCE(NULLIF(p_payload->>'upload_batch_uuid', '')::UUID, gen_random_uuid());
  v_raw_batch_uuid_present BOOLEAN := NULLIF(trim(COALESCE(p_payload->>'upload_batch_uuid', '')), '') IS NOT NULL;
  v_effective_v21_batch TEXT;
  v_case_raw_hashes TEXT[];
  v_index_status TEXT;
  v_existing RECORD;
  v_dup_case RECORD;
  v_case JSONB;
  v_key TEXT;
  v_role JSONB;
  v_role_conflict INT;
  v_seq BIGINT := NULLIF(p_payload->>'published_corpus_seq', '')::BIGINT;
  v_upload_id UUID := NULL;
  v_event_id UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_index.admit_lock'));

  v_effective_v21_batch := NULLIF(
    CASE
      WHEN v_batch_id IS NOT NULL AND trim(v_batch_id) <> ''
           AND (NOT v_raw_batch_uuid_present OR trim(v_batch_id) <> v_upload_batch_uuid::TEXT)
      THEN trim(v_batch_id)
      ELSE NULL
    END,
    ''
  );

  SELECT NULLIF(
    ARRAY(
      SELECT DISTINCT h
      FROM (
        SELECT NULLIF(lower(trim(x)), '') AS h
        FROM jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(p_payload->'case_raw_hashes') = 'array' THEN p_payload->'case_raw_hashes' ELSE '[]'::JSONB END
        ) AS x
        UNION ALL
        SELECT NULLIF(lower(trim(c->>'raw_sha256')), '') AS h
        FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(p_payload->'cases') = 'array' THEN p_payload->'cases' ELSE '[]'::JSONB END
        ) AS c
      ) s
      WHERE h IS NOT NULL
    ),
    ARRAY[]::TEXT[]
  )
  INTO v_case_raw_hashes;

  SELECT index_status INTO v_index_status
  FROM public.corpus_reconciliation_state
  WHERE id = 'primary';

  IF v_mode = 'admit' AND COALESCE(v_index_status, 'partial') <> 'ready' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'http_status', 503,
      'code', 'index_incomplete',
      'message', 'Index scan is partial or stale; publication is withheld until reconciliation completes.'
    );
  END IF;

  SELECT batch_id, source_sha256, projection_hash, receipt, published_corpus_seq, decision, code
  INTO v_existing
  FROM public.corpus_index_batches
  WHERE (batch_id = v_batch_id OR source_sha256 = v_source_sha)
    AND indexed_active = true
  LIMIT 1;

  IF FOUND THEN
    IF v_mode = 'baseline' AND (v_raw_batch_uuid_present OR v_seq IS NOT NULL) THEN
      UPDATE public.corpus_uploads
      SET
        sha256 = COALESCE(sha256, NULLIF(lower(trim(v_source_sha)), '')),
        content_sha256 = COALESCE(content_sha256, v_content_sha),
        v21_batch_id = COALESCE(v21_batch_id, v_effective_v21_batch),
        v21_case_raw_hashes = COALESCE(v21_case_raw_hashes, v_case_raw_hashes),
        format_version = COALESCE(format_version, v_format_version),
        r12_summary = COALESCE(r12_summary, v_r12_summary)
      WHERE is_trashed = false
        AND status <> 'failed'
        AND (
          (v_raw_batch_uuid_present AND batch_id = v_upload_batch_uuid)
          OR (v_seq IS NOT NULL AND corpus_seq = v_seq)
        )
        AND (
          sha256 IS NULL
          OR content_sha256 IS NULL
          OR v21_batch_id IS NULL
          OR v21_case_raw_hashes IS NULL
          OR (v_format_version IS NOT NULL AND format_version IS NULL)
          OR (v_r12_summary IS NOT NULL AND r12_summary IS NULL)
        );
    END IF;

    IF v_existing.batch_id = v_batch_id
       AND v_existing.source_sha256 = v_source_sha
       AND v_existing.projection_hash = v_projection THEN
      RETURN jsonb_build_object(
        'ok', true,
        'idempotent', true,
        'http_status', 200,
        'code', 'already_indexed',
        'corpus_seq', v_existing.published_corpus_seq,
        'receipt', v_existing.receipt
      );
    ELSE
      RETURN jsonb_build_object(
        'ok', false,
        'http_status', 409,
        'code', 'identity_conflict',
        'message', 'Batch ID or archive digest conflicts with a previously registered archive.'
      );
    END IF;
  END IF;

  FOR v_case IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'cases', '[]'::JSONB))
  LOOP
    SELECT cid, batch_id INTO v_dup_case
    FROM public.corpus_index_cases c
    WHERE c.cid = v_case->>'cid'
       OR c.raw_sha256 = v_case->>'raw_sha256'
       OR c.norm_sha256 = v_case->>'norm_sha256'
    LIMIT 1;

    IF FOUND THEN
      IF v_mode = 'baseline' AND (v_raw_batch_uuid_present OR v_seq IS NOT NULL) THEN
        UPDATE public.corpus_uploads
        SET
          sha256 = COALESCE(sha256, NULLIF(lower(trim(v_source_sha)), '')),
          content_sha256 = COALESCE(content_sha256, v_content_sha),
          v21_batch_id = COALESCE(v21_batch_id, v_effective_v21_batch),
          v21_case_raw_hashes = COALESCE(v21_case_raw_hashes, v_case_raw_hashes),
          format_version = COALESCE(format_version, v_format_version),
          r12_summary = COALESCE(r12_summary, v_r12_summary)
        WHERE is_trashed = false
          AND status <> 'failed'
          AND (
            (v_raw_batch_uuid_present AND batch_id = v_upload_batch_uuid)
            OR (v_seq IS NOT NULL AND corpus_seq = v_seq)
          )
          AND (
            sha256 IS NULL
            OR content_sha256 IS NULL
            OR v21_batch_id IS NULL
            OR v21_case_raw_hashes IS NULL
            OR (v_format_version IS NOT NULL AND format_version IS NULL)
            OR (v_r12_summary IS NOT NULL AND r12_summary IS NULL)
          );
      END IF;

      RETURN jsonb_build_object(
        'ok', false,
        'http_status', 409,
        'code', 'repeated_workflow',
        'colliding_case_id', v_case->>'cid',
        'existing_case_id', v_dup_case.cid,
        'existing_batch_id', v_dup_case.batch_id
      );
    END IF;
  END LOOP;

  FOR v_role IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'role_pairs', '[]'::JSONB))
  LOOP
    SELECT COUNT(*) INTO v_role_conflict
    FROM public.corpus_role_targets rt
    WHERE rt.input_sha256 = v_role->>'input_sha256'
      AND rt.target_sha256 <> v_role->>'target_sha256';

    IF v_role_conflict > 0 THEN
      RETURN jsonb_build_object(
        'ok', false,
        'http_status', 422,
        'code', 'conflicting_role_targets',
        'input_sha256', v_role->>'input_sha256'
      );
    END IF;
  END LOOP;

  IF v_mode = 'admit' THEN
    INSERT INTO public.corpus_uploads (
      batch_id,
      uploaded_by,
      original_filename,
      storage_path,
      file_size_bytes,
      sha256,
      content_sha256,
      v21_batch_id,
      v21_case_raw_hashes,
      format_version,
      r12_summary,
      mime_type,
      dataset_name,
      model_version,
      status
    )
    VALUES (
      v_upload_batch_uuid,
      v_uploaded_by,
      v_orig_filename,
      v_storage_path,
      v_file_size,
      COALESCE(v_candidate_sha, v_source_sha),
      v_content_sha,
      v_effective_v21_batch,
      v_case_raw_hashes,
      v_format_version,
      v_r12_summary,
      'application/zip',
      v_dataset_name,
      v_model_version,
      'queued'
    )
    RETURNING id, corpus_seq INTO v_upload_id, v_seq;

    v_target_storage_path := public.canonical_corpus_storage_path(v_uploaded_by, v_seq);
    IF NOT v_stage_first THEN
      v_storage_path := v_target_storage_path;
      UPDATE public.corpus_uploads
      SET storage_path = v_storage_path
      WHERE id = v_upload_id;
    END IF;
  ELSIF v_mode = 'baseline' AND (v_raw_batch_uuid_present OR v_seq IS NOT NULL) THEN
    UPDATE public.corpus_uploads
    SET
      sha256 = COALESCE(sha256, NULLIF(lower(trim(v_source_sha)), '')),
      content_sha256 = COALESCE(content_sha256, v_content_sha),
      v21_batch_id = COALESCE(v21_batch_id, v_effective_v21_batch),
      v21_case_raw_hashes = COALESCE(v21_case_raw_hashes, v_case_raw_hashes),
      format_version = COALESCE(format_version, v_format_version),
      r12_summary = COALESCE(r12_summary, v_r12_summary)
    WHERE is_trashed = false
      AND status <> 'failed'
      AND (
        (v_raw_batch_uuid_present AND batch_id = v_upload_batch_uuid)
        OR (v_seq IS NOT NULL AND corpus_seq = v_seq)
      )
      AND (
        sha256 IS NULL
        OR content_sha256 IS NULL
        OR v21_batch_id IS NULL
        OR v21_case_raw_hashes IS NULL
        OR (v_format_version IS NOT NULL AND format_version IS NULL)
        OR (v_r12_summary IS NOT NULL AND r12_summary IS NULL)
      );
  END IF;

  INSERT INTO public.corpus_index_batches (
    batch_id,
    uploaded_by,
    original_filename,
    source_sha256,
    candidate_sha256,
    original_storage_path,
    candidate_storage_path,
    partition,
    mode,
    decision,
    code,
    projection_hash,
    case_count,
    role_row_count,
    events,
    receipt,
    published_corpus_seq,
    indexed_active
  )
  VALUES (
    v_batch_id,
    v_uploaded_by,
    v_orig_filename,
    v_source_sha,
    v_candidate_sha,
    v_orig_storage_path,
    COALESCE(v_target_storage_path, v_storage_path, v_cand_storage_path),
    'train',
    v_mode,
    'PASS',
    CASE WHEN v_mode = 'baseline' THEN 'historical_index_only' ELSE 'screened_candidate' END,
    v_projection,
    COALESCE((p_payload->>'case_count')::INT, 0),
    COALESCE((p_payload->>'role_row_count')::INT, 0),
    COALESCE(p_payload->'events', '[]'::JSONB),
    jsonb_set(
      COALESCE(p_payload->'receipt', '{}'::JSONB),
      '{corpus_seq}',
      COALESCE(to_jsonb(v_seq), 'null'::JSONB),
      true
    ),
    v_seq,
    true
  );

  FOR v_case IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'cases', '[]'::JSONB))
  LOOP
    INSERT INTO public.corpus_index_cases (
      cid, batch_id, root_cid, is_root, variant_relation,
      track, language, difficulty, family, domain,
      keywords, novelty_signals, raw_sha256, norm_sha256, view_json
    )
    VALUES (
      v_case->>'cid',
      v_batch_id,
      v_case->>'root_cid',
      COALESCE((v_case->>'is_root')::BOOLEAN, true),
      COALESCE(v_case->>'variant_relation', 'primary'),
      COALESCE(v_case->>'track', 'unspecified'),
      COALESCE(v_case->>'language', 'unspecified'),
      COALESCE(v_case->>'difficulty', 'unspecified'),
      COALESCE(v_case->>'family', 'unspecified'),
      COALESCE(v_case->>'domain', 'unspecified'),
      COALESCE(v_case->'keywords', '[]'::JSONB),
      COALESCE(v_case->'novelty_signals', '{}'::JSONB),
      v_case->>'raw_sha256',
      v_case->>'norm_sha256',
      COALESCE(v_case->'view_json', '{}'::JSONB)
    );

    FOR v_key IN SELECT jsonb_array_elements_text(COALESCE(v_case->'keys', '[]'::JSONB))
    LOOP
      INSERT INTO public.corpus_index_keys (key, cid)
      VALUES (v_key, v_case->>'cid')
      ON CONFLICT DO NOTHING;
    END LOOP;
  END LOOP;

  FOR v_role IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'role_pairs', '[]'::JSONB))
  LOOP
    INSERT INTO public.corpus_role_targets (
      input_sha256, target_sha256, batch_id, case_id, row_id, operation
    )
    VALUES (
      v_role->>'input_sha256',
      v_role->>'target_sha256',
      v_batch_id,
      v_role->>'case_id',
      v_role->>'row_id',
      v_role->>'operation'
    )
    ON CONFLICT DO NOTHING;
  END LOOP;

  INSERT INTO public.corpus_intake_events (
    batch_id, event_type, actor_id, source_sha256, payload
  )
  VALUES (
    v_batch_id,
    CASE WHEN v_mode = 'baseline' THEN 'baseline_indexed' ELSE 'candidate_committed' END,
    v_uploaded_by,
    v_source_sha,
    jsonb_build_object('corpus_seq', v_seq, 'candidate_sha256', v_candidate_sha)
  )
  RETURNING event_id INTO v_event_id;

  UPDATE public.corpus_reconciliation_state
  SET
    indexed_archives_count = (SELECT COUNT(*) FROM public.corpus_index_batches WHERE indexed_active = true),
    last_reconciled_at = now()
  WHERE id = 'primary';

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'http_status', CASE WHEN v_mode = 'baseline' THEN 200 ELSE 201 END,
    'code', CASE WHEN v_mode = 'baseline' THEN 'historical_index_only' ELSE 'screened_candidate' END,
    'upload_id', v_upload_id,
    'corpus_seq', v_seq,
    'storage_path', v_storage_path,
    'target_storage_path', COALESCE(v_target_storage_path, v_storage_path),
    'event_id', v_event_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.commit_screened_corpus_batch(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_screened_corpus_batch(JSONB) TO service_role;

-- ----------------------------------------------------------------------------
-- 4. Verify destination blob exists + matches size before updating paths
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.update_corpus_serial_storage_path(
  p_upload_id uuid,
  p_new_storage_path text,
  p_expected_old_path text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row RECORD;
  v_expected_canonical TEXT;
  v_expected_park TEXT;
  v_expected_trashed TEXT;
  v_is_valid_target BOOLEAN := false;
  v_obj_size BIGINT;
BEGIN
  IF p_upload_id IS NULL OR NULLIF(trim(COALESCE(p_new_storage_path, '')), '') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Missing upload_id or new storage_path');
  END IF;

  SELECT id, batch_id, uploaded_by, corpus_seq, storage_path, status, is_trashed, file_size_bytes
  INTO v_row
  FROM public.corpus_uploads
  WHERE id = p_upload_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Corpus upload row not found');
  END IF;

  v_expected_park := v_row.uploaded_by::text || '/.compact_' || v_row.batch_id::text || '.zip';
  v_expected_trashed := v_row.uploaded_by::text || '/.trashed_' || v_row.batch_id::text || '.zip';

  IF p_new_storage_path = v_expected_park OR p_new_storage_path = v_expected_trashed THEN
    v_is_valid_target := true;
  ELSIF v_row.status <> 'failed' AND COALESCE(v_row.is_trashed, false) = false AND v_row.corpus_seq IS NOT NULL AND v_row.corpus_seq >= 1 THEN
    v_expected_canonical := public.canonical_corpus_storage_path(v_row.uploaded_by, v_row.corpus_seq);
    IF p_new_storage_path = v_expected_canonical THEN
      v_is_valid_target := true;
    END IF;
  END IF;

  IF NOT v_is_valid_target THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Requested storage_path does not match canonical serial or authorized park/trash path'
    );
  END IF;

  SELECT NULLIF(o.metadata->>'size', '')::BIGINT
  INTO v_obj_size
  FROM storage.objects o
  WHERE o.bucket_id = 'corpus-archives'
    AND o.name = p_new_storage_path
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Destination object missing in corpus-archives'
    );
  END IF;

  IF v_obj_size IS NOT NULL
     AND COALESCE(v_row.file_size_bytes, 0) > 0
     AND v_obj_size <> v_row.file_size_bytes
  THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Destination object size mismatch in corpus-archives'
    );
  END IF;

  IF v_row.storage_path = p_new_storage_path THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_canonical', true,
      'storage_path', p_new_storage_path,
      'corpus_seq', v_row.corpus_seq
    );
  END IF;

  IF p_expected_old_path IS NOT NULL AND v_row.storage_path <> p_expected_old_path THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Concurrent storage_path change detected'
    );
  END IF;

  UPDATE public.corpus_uploads
  SET
    storage_path = p_new_storage_path,
    updated_at = now()
  WHERE id = v_row.id;

  UPDATE public.corpus_index_batches
  SET candidate_storage_path = p_new_storage_path
  WHERE batch_id = v_row.batch_id::text;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_row.id,
    'corpus_seq', v_row.corpus_seq,
    'previous_storage_path', v_row.storage_path,
    'storage_path', p_new_storage_path
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_corpus_serial_storage_path(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_corpus_serial_storage_path(UUID, TEXT, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.update_corpus_serial_storage_paths_batch(p_updates jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_updated INT := 0;
BEGIN
  IF p_updates IS NULL OR jsonb_typeof(p_updates) <> 'array' THEN
    RETURN 0;
  END IF;

  UPDATE public.corpus_uploads u
  SET storage_path = upd.new_path
  FROM (
    SELECT
      (elem->>'upload_id')::UUID AS upload_id,
      elem->>'new_path' AS new_path,
      elem->>'expected_old_path' AS expected_old_path
    FROM jsonb_array_elements(p_updates) AS elem
    WHERE NULLIF(trim(elem->>'upload_id'), '') IS NOT NULL
      AND NULLIF(trim(elem->>'new_path'), '') IS NOT NULL
  ) upd
  WHERE u.id = upd.upload_id
    AND (upd.expected_old_path IS NULL OR u.storage_path = upd.expected_old_path)
    AND EXISTS (
      SELECT 1
      FROM storage.objects o
      WHERE o.bucket_id = 'corpus-archives'
        AND o.name = upd.new_path
        AND (
          NULLIF(o.metadata->>'size', '') IS NULL
          OR COALESCE(u.file_size_bytes, 0) <= 0
          OR (o.metadata->>'size')::BIGINT = u.file_size_bytes
        )
    );

  GET DIAGNOSTICS v_updated = ROW_COUNT;

  UPDATE public.corpus_index_batches b
  SET
    candidate_storage_path = u.storage_path,
    original_storage_path = COALESCE(b.original_storage_path, u.storage_path)
  FROM public.corpus_uploads u,
       (
         SELECT (elem->>'upload_id')::UUID AS upload_id
         FROM jsonb_array_elements(p_updates) AS elem
         WHERE NULLIF(trim(elem->>'upload_id'), '') IS NOT NULL
       ) upd
  WHERE u.id = upd.upload_id
    AND b.batch_id = u.batch_id::text
    AND b.candidate_storage_path IS DISTINCT FROM u.storage_path;

  UPDATE public.corpus_index_batches b
  SET
    candidate_storage_path = u.storage_path,
    original_storage_path = COALESCE(b.original_storage_path, u.storage_path)
  FROM public.corpus_uploads u,
       (
         SELECT (elem->>'upload_id')::UUID AS upload_id
         FROM jsonb_array_elements(p_updates) AS elem
         WHERE NULLIF(trim(elem->>'upload_id'), '') IS NOT NULL
       ) upd
  WHERE u.id = upd.upload_id
    AND u.corpus_seq IS NOT NULL
    AND b.published_corpus_seq = u.corpus_seq
    AND b.candidate_storage_path IS DISTINCT FROM u.storage_path;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.update_corpus_serial_storage_paths_batch(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_corpus_serial_storage_paths_batch(JSONB) TO service_role;

-- ----------------------------------------------------------------------------
-- 5. Include file_size_bytes in list_non_canonical_storage_uploads
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.list_non_canonical_storage_uploads(
  p_limit integer DEFAULT 100,
  p_include_trashed boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
  v_total_published BIGINT := 0;
  v_non_canonical_count BIGINT := 0;
  v_rows JSONB := '[]'::jsonb;
BEGIN
  SELECT COUNT(*) INTO v_total_published
  FROM public.corpus_uploads u
  WHERE u.status <> 'failed'
    AND u.corpus_seq IS NOT NULL
    AND u.corpus_seq >= 1
    AND (p_include_trashed OR u.is_trashed = false);

  SELECT COUNT(*) INTO v_non_canonical_count
  FROM public.corpus_uploads u
  WHERE u.status <> 'failed'
    AND u.corpus_seq IS NOT NULL
    AND u.corpus_seq >= 1
    AND (p_include_trashed OR u.is_trashed = false)
    AND u.storage_path IS DISTINCT FROM public.canonical_corpus_storage_path(u.uploaded_by, u.corpus_seq);

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sub.id,
        'batch_id', sub.batch_id,
        'uploaded_by', sub.uploaded_by,
        'corpus_seq', sub.corpus_seq,
        'original_filename', sub.original_filename,
        'storage_path', sub.storage_path,
        'status', sub.status,
        'is_trashed', sub.is_trashed,
        'file_size_bytes', sub.file_size_bytes
      )
      ORDER BY sub.corpus_seq ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM (
    SELECT
      u.id,
      u.batch_id,
      u.uploaded_by,
      u.corpus_seq,
      u.original_filename,
      u.storage_path,
      u.status,
      u.is_trashed,
      u.file_size_bytes
    FROM public.corpus_uploads u
    WHERE u.status <> 'failed'
      AND u.corpus_seq IS NOT NULL
      AND u.corpus_seq >= 1
      AND (p_include_trashed OR u.is_trashed = false)
      AND u.storage_path IS DISTINCT FROM public.canonical_corpus_storage_path(u.uploaded_by, u.corpus_seq)
    ORDER BY u.corpus_seq ASC
    LIMIT v_limit
  ) sub;

  RETURN jsonb_build_object(
    'total_published', v_total_published,
    'total_non_canonical', v_non_canonical_count,
    'rows', v_rows
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_non_canonical_storage_uploads(INTEGER, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_non_canonical_storage_uploads(INTEGER, BOOLEAN) TO service_role;

-- ----------------------------------------------------------------------------
-- 6. Harden list_orphaned_corpus_storage_objects (never prune corpus_/compact_)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.list_orphaned_corpus_storage_objects(
  p_limit integer DEFAULT 100,
  p_min_age_minutes integer DEFAULT 60
)
RETURNS jsonb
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
  SELECT COUNT(*)
  INTO v_total_orphans
  FROM storage.objects o
  WHERE o.bucket_id = 'corpus-archives'
    AND o.created_at <= NOW() - make_interval(mins => v_min_age)
    AND (
      o.name LIKE '%/.staging_%'
      OR o.name LIKE '%/.staged_commit_%'
      OR o.name LIKE '%/.trashed_%'
      OR o.name LIKE 'pending/%'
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
    );

  SELECT COALESCE(jsonb_agg(to_jsonb(sub)), '[]'::jsonb)
  INTO v_objects
  FROM (
    SELECT
      o.name AS storage_path,
      COALESCE((o.metadata->>'size')::bigint, 0) AS size_bytes,
      o.created_at
    FROM storage.objects o
    WHERE o.bucket_id = 'corpus-archives'
      AND o.created_at <= NOW() - make_interval(mins => v_min_age)
      AND (
        o.name LIKE '%/.staging_%'
        OR o.name LIKE '%/.staged_commit_%'
        OR o.name LIKE '%/.trashed_%'
        OR o.name LIKE 'pending/%'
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
    ORDER BY o.created_at ASC, o.name ASC
    LIMIT v_limit
  ) sub;

  RETURN jsonb_build_object(
    'total_orphans', v_total_orphans,
    'min_age_minutes', v_min_age,
    'objects', v_objects
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_orphaned_corpus_storage_objects(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_orphaned_corpus_storage_objects(INTEGER, INTEGER) TO service_role;
