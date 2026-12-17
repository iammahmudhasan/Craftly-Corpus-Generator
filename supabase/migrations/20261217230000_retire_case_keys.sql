-- Retire the write-only case-key table.
--
-- public.corpus_index_keys held 1.8M derived (key, cid) rows (548 MB, over
-- half the database). commit_screened_corpus_batch inserted into it, but no
-- function, view, policy or edge/client code ever read it: since the stats
-- reset on 2026-11-19 its only index scans were the inserts' own conflict
-- checks, and idx_corpus_index_keys_key was never scanned. The keys can be
-- recomputed from the stored archives if a reader is ever added.
--
-- The commit RPC stops writing keys, the table is emptied and its two
-- secondary indexes are dropped. The table itself, its primary key and its
-- grants stay, so older payloads that still carry 'keys' remain valid input.
-- Corpus rows (corpus_uploads), archives (storage) and the duplicate-check
-- tables (corpus_case_hashes, corpus_index_cases, corpus_role_targets) are
-- untouched.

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

TRUNCATE TABLE public.corpus_index_keys;

DROP INDEX IF EXISTS public.idx_corpus_index_keys_key;
DROP INDEX IF EXISTS public.idx_corpus_index_keys_cid;
