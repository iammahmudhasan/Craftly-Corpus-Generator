-- ============================================================================
-- Canonical Serial Storage Filenames (`<uploaded_by>/corpus_000001.zip`)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.format_corpus_serial_filename(p_seq BIGINT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_seq IS NULL OR p_seq < 1 THEN NULL
    ELSE 'corpus_' || lpad(p_seq::text, 6, '0') || '.zip'
  END;
$$;

CREATE OR REPLACE FUNCTION public.canonical_corpus_storage_path(
  p_uploaded_by UUID,
  p_seq BIGINT
)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_uploaded_by IS NULL OR p_seq IS NULL OR p_seq < 1 THEN NULL
    ELSE p_uploaded_by::text || '/' || public.format_corpus_serial_filename(p_seq)
  END;
$$;

-- Service-role atomic helper to update storage_path after storage object move
CREATE OR REPLACE FUNCTION public.update_corpus_serial_storage_path(
  p_upload_id UUID,
  p_new_storage_path TEXT,
  p_expected_old_path TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row RECORD;
  v_expected_canonical TEXT;
BEGIN
  IF p_upload_id IS NULL OR NULLIF(trim(COALESCE(p_new_storage_path, '')), '') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Missing upload_id or new storage_path');
  END IF;

  SELECT id, batch_id, uploaded_by, corpus_seq, storage_path, status
  INTO v_row
  FROM public.corpus_uploads
  WHERE id = p_upload_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Corpus upload row not found');
  END IF;

  IF v_row.status = 'failed' OR v_row.corpus_seq IS NULL OR v_row.corpus_seq < 1 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Upload has no valid published serial number');
  END IF;

  v_expected_canonical := public.canonical_corpus_storage_path(v_row.uploaded_by, v_row.corpus_seq);
  IF p_new_storage_path <> v_expected_canonical THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Requested storage_path does not match canonical serial path'
    );
  END IF;

  IF v_row.storage_path = v_expected_canonical THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_canonical', true,
      'storage_path', v_expected_canonical,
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
    storage_path = v_expected_canonical,
    updated_at = now()
  WHERE id = v_row.id;

  UPDATE public.corpus_index_batches
  SET candidate_storage_path = v_expected_canonical
  WHERE batch_id = v_row.batch_id::text;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_row.id,
    'corpus_seq', v_row.corpus_seq,
    'previous_storage_path', v_row.storage_path,
    'storage_path', v_expected_canonical
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_corpus_serial_storage_path(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_corpus_serial_storage_path(UUID, TEXT, TEXT) TO service_role;

-- Update commit_screened_corpus_batch so admitted Edge uploads receive canonical serial storage_path
CREATE OR REPLACE FUNCTION public.commit_screened_corpus_batch(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_batch_id TEXT := p_payload->>'batch_id';
  v_source_sha TEXT := p_payload->>'source_sha256';
  v_candidate_sha TEXT := p_payload->>'candidate_sha256';
  v_projection TEXT := p_payload->>'projection_hash';
  v_mode TEXT := COALESCE(p_payload->>'mode', 'admit');
  v_uploaded_by UUID := NULLIF(p_payload->>'uploaded_by', '')::UUID;
  v_orig_filename TEXT := COALESCE(NULLIF(p_payload->>'original_filename', ''), 'corpus.zip');
  v_dataset_name TEXT := COALESCE(NULLIF(p_payload->>'dataset_name', ''), 'default-corpus');
  v_model_version TEXT := COALESCE(NULLIF(p_payload->>'model_version', ''), 'v1.0');
  v_storage_path TEXT := p_payload->>'storage_path';
  v_orig_storage_path TEXT := p_payload->>'original_storage_path';
  v_cand_storage_path TEXT := p_payload->>'candidate_storage_path';
  v_file_size BIGINT := COALESCE((p_payload->>'file_size_bytes')::BIGINT, 0);
  v_upload_batch_uuid UUID := COALESCE(NULLIF(p_payload->>'upload_batch_uuid', '')::UUID, gen_random_uuid());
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

  -- Check idempotency or identity conflict
  SELECT batch_id, source_sha256, projection_hash, receipt, published_corpus_seq, decision, code
  INTO v_existing
  FROM public.corpus_index_batches
  WHERE (batch_id = v_batch_id OR source_sha256 = v_source_sha)
    AND indexed_active = true
  LIMIT 1;

  IF FOUND THEN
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

  -- Re-check exact duplicate inside transaction lock to block simultaneous duplicate copies
  FOR v_case IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'cases', '[]'::JSONB))
  LOOP
    SELECT cid, batch_id INTO v_dup_case
    FROM public.corpus_index_cases c
    WHERE c.cid = v_case->>'cid'
       OR c.raw_sha256 = v_case->>'raw_sha256'
       OR c.norm_sha256 = v_case->>'norm_sha256'
    LIMIT 1;

    IF FOUND THEN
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

  -- Re-check deterministic EXTRACT/TRACE target conflicts under lock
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
      'application/zip',
      v_dataset_name,
      v_model_version,
      'queued'
    )
    RETURNING id, corpus_seq INTO v_upload_id, v_seq;

    v_storage_path := public.canonical_corpus_storage_path(v_uploaded_by, v_seq);
    UPDATE public.corpus_uploads
    SET storage_path = v_storage_path
    WHERE id = v_upload_id;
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
    COALESCE(v_storage_path, v_cand_storage_path),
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
    'event_id', v_event_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.commit_screened_corpus_batch(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_screened_corpus_batch(JSONB) TO service_role;
