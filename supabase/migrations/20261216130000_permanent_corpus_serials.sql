-- Permanent corpus serials (CORPUS-NOTE-16DEC).
-- Once a corpus_seq is given it never changes and is never handed out again:
--   * trashing, failing, restoring or deleting other rows no longer renumbers anything;
--   * a high-water mark remembers the largest number ever issued, so numbers freed by
--     a hard delete are never reused;
--   * compact/repair now only fill in missing numbers for active rows.

CREATE TABLE IF NOT EXISTS public.corpus_seq_high_water (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  max_seq BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.corpus_seq_high_water ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.corpus_seq_high_water FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.corpus_seq_high_water TO service_role;

INSERT INTO public.corpus_seq_high_water (id, max_seq)
SELECT true, COALESCE(MAX(corpus_seq), 0) FROM public.corpus_uploads
ON CONFLICT (id) DO UPDATE
  SET max_seq = GREATEST(public.corpus_seq_high_water.max_seq, EXCLUDED.max_seq),
      updated_at = now();

-- Largest corpus_seq ever issued (live rows or the remembered high-water mark).
CREATE OR REPLACE FUNCTION public.corpus_seq_issued_max()
RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT GREATEST(
    COALESCE((SELECT h.max_seq FROM public.corpus_seq_high_water h WHERE h.id), 0),
    COALESCE((SELECT MAX(u.corpus_seq) FROM public.corpus_uploads u), 0)
  )::BIGINT;
$$;
REVOKE ALL ON FUNCTION public.corpus_seq_issued_max() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.corpus_seq_issued_max() TO service_role;

CREATE OR REPLACE FUNCTION public.bump_corpus_seq_high_water(p_seq BIGINT)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO public.corpus_seq_high_water (id, max_seq)
  VALUES (true, GREATEST(COALESCE(p_seq, 0), 0))
  ON CONFLICT (id) DO UPDATE
    SET max_seq = GREATEST(public.corpus_seq_high_water.max_seq, EXCLUDED.max_seq),
        updated_at = now()
    WHERE EXCLUDED.max_seq > public.corpus_seq_high_water.max_seq;
$$;
REVOKE ALL ON FUNCTION public.bump_corpus_seq_high_water(BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bump_corpus_seq_high_water(BIGINT) TO service_role;

-- Same duplicate rules (and messages) the serial trigger always applied.
CREATE OR REPLACE FUNCTION public.assert_corpus_upload_not_duplicate(
  p_id UUID,
  p_sha256 TEXT,
  p_content_sha256 TEXT,
  p_v21_batch_id TEXT,
  p_case_hashes TEXT[]
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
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

  IF p_case_hashes IS NOT NULL AND array_length(p_case_hashes, 1) > 0 AND EXISTS (
    SELECT 1 FROM public.corpus_uploads u
    WHERE u.v21_case_raw_hashes && p_case_hashes AND u.is_trashed = false AND u.status <> 'failed' AND u.id <> p_id
  ) THEN
    RAISE EXCEPTION 'duplicate_corpus_v21_case_content: Identical inner corpus case data already uploaded'
      USING ERRCODE = '23505';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.assert_corpus_upload_not_duplicate(UUID, TEXT, TEXT, TEXT, TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assert_corpus_upload_not_duplicate(UUID, TEXT, TEXT, TEXT, TEXT[]) TO service_role;

CREATE OR REPLACE FUNCTION public.assign_corpus_upload_serial()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_next BIGINT;
  v_old_active BOOLEAN;
  v_new_active BOOLEAN;
BEGIN
  IF current_setting('craftly.repairing_seq', true) = 'on' THEN
    RETURN NEW;
  END IF;

  v_new_active := NEW.status IS DISTINCT FROM 'failed' AND COALESCE(NEW.is_trashed, false) = false;

  IF TG_OP = 'INSERT' THEN
    IF current_setting('craftly.batch_assigning_seq', true) = 'on' AND NEW.corpus_seq IS NOT NULL THEN
      PERFORM public.bump_corpus_seq_high_water(NEW.corpus_seq);
      RETURN NEW;
    END IF;

    IF NOT v_new_active THEN
      NEW.corpus_seq := NULL;
      RETURN NEW;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));
    PERFORM public.assert_corpus_upload_not_duplicate(
      NEW.id, NEW.sha256, NEW.content_sha256, NEW.v21_batch_id, NEW.v21_case_raw_hashes
    );
    v_next := public.corpus_seq_issued_max() + 1;
    PERFORM public.bump_corpus_seq_high_water(v_next);
    NEW.corpus_seq := v_next;
    RETURN NEW;
  END IF;

  -- UPDATE
  v_old_active := OLD.status IS DISTINCT FROM 'failed' AND COALESCE(OLD.is_trashed, false) = false;

  IF v_new_active AND NOT v_old_active THEN
    -- Restoring a trashed/failed row: it must not collide with an active duplicate.
    PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));
    PERFORM public.assert_corpus_upload_not_duplicate(
      NEW.id, NEW.sha256, NEW.content_sha256, NEW.v21_batch_id, NEW.v21_case_raw_hashes
    );
  END IF;

  IF OLD.corpus_seq IS NOT NULL AND OLD.corpus_seq >= 1 THEN
    -- A given number is permanent: trash, fail, restore and edits all keep it.
    NEW.corpus_seq := OLD.corpus_seq;
    RETURN NEW;
  END IF;

  IF NOT v_new_active THEN
    NEW.corpus_seq := NULL;
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));
  IF v_old_active THEN
    PERFORM public.assert_corpus_upload_not_duplicate(
      NEW.id, NEW.sha256, NEW.content_sha256, NEW.v21_batch_id, NEW.v21_case_raw_hashes
    );
  END IF;
  v_next := public.corpus_seq_issued_max() + 1;
  PERFORM public.bump_corpus_seq_high_water(v_next);
  NEW.corpus_seq := v_next;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.assign_corpus_upload_serial() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_corpus_upload_serial() TO service_role;

-- No more renumbering after trash/restore/delete.
DROP TRIGGER IF EXISTS trg_compact_corpus_seq_on_change ON public.corpus_uploads;
DROP FUNCTION IF EXISTS public.trigger_compact_corpus_seq_stmt();

-- Kept under the old name for existing callers. It never changes an existing number;
-- it only gives the next free numbers to active rows that have none.
CREATE OR REPLACE FUNCTION public.compact_corpus_upload_sequences()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prev_flag TEXT;
  v_base BIGINT;
  v_assigned INT := 0;
  v_active_count BIGINT := 0;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('public.corpus_uploads.corpus_seq'));
  v_prev_flag := current_setting('craftly.repairing_seq', true);
  PERFORM set_config('craftly.repairing_seq', 'on', true);

  v_base := public.corpus_seq_issued_max();

  CREATE TEMP TABLE IF NOT EXISTS _tmp_corpus_seq_fill (
    id UUID PRIMARY KEY,
    batch_id UUID NOT NULL,
    target_seq BIGINT NOT NULL
  ) ON COMMIT DROP;
  TRUNCATE _tmp_corpus_seq_fill;

  INSERT INTO _tmp_corpus_seq_fill (id, batch_id, target_seq)
  SELECT u.id, u.batch_id,
         v_base + ROW_NUMBER() OVER (ORDER BY u.created_at ASC, u.id ASC)
  FROM public.corpus_uploads u
  WHERE u.corpus_seq IS NULL AND u.is_trashed = false AND u.status <> 'failed';
  GET DIAGNOSTICS v_assigned = ROW_COUNT;

  IF v_assigned > 0 THEN
    UPDATE public.corpus_uploads u
    SET corpus_seq = f.target_seq, updated_at = now()
    FROM _tmp_corpus_seq_fill f
    WHERE u.id = f.id;

    UPDATE public.corpus_index_batches b
    SET published_corpus_seq = f.target_seq,
        receipt = jsonb_set(COALESCE(b.receipt, '{}'::jsonb), '{corpus_seq}', to_jsonb(f.target_seq), true)
    FROM _tmp_corpus_seq_fill f
    WHERE b.batch_id = f.batch_id::text;

    PERFORM public.bump_corpus_seq_high_water(v_base + v_assigned);
  END IF;

  PERFORM set_config('craftly.repairing_seq', COALESCE(v_prev_flag, 'off'), true);

  SELECT COUNT(*) INTO v_active_count
  FROM public.corpus_uploads
  WHERE is_trashed = false AND status <> 'failed';

  RETURN jsonb_build_object(
    'cleared_inactive', 0,
    'compacted_count', 0,
    'assigned_count', v_assigned,
    'active_count', v_active_count,
    'highest_issued_seq', public.corpus_seq_issued_max(),
    'renumbering', false
  );
END;
$$;
REVOKE ALL ON FUNCTION public.compact_corpus_upload_sequences() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compact_corpus_upload_sequences() TO service_role;

-- Batch uploads start after the largest number ever issued (not just the live max).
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
      SELECT COALESCE(array_agg(DISTINCT h), ARRAY[]::TEXT[]) INTO v_late_case_hashes
      FROM public.corpus_uploads u, LATERAL unnest(u.v21_case_raw_hashes) h
      WHERE u.v21_case_raw_hashes && v_seen_case_hashes AND NOT u.is_trashed AND u.status <> 'failed' AND h = ANY(v_seen_case_hashes);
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
$$;

REVOKE ALL ON FUNCTION public.submit_corpus_uploads_batch(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_corpus_uploads_batch(JSONB) TO authenticated, service_role;
