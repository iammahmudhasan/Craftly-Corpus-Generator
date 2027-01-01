-- SQL checks of ADR 0060 on the local staging database: a batch_id or a case id that is taken
-- refuses nobody, the same cases still do. Everything is rolled back.
BEGIN;
DO $$
DECLARE
  v_user UUID := gen_random_uuid();
  v_batch JSONB; v_rows JSONB; v_r JSONB; v_n INT;
  v_commit JSONB;
BEGIN
  INSERT INTO auth.users(id, email) VALUES (v_user, 'label@example.org');
  INSERT INTO public.profiles(id, email) VALUES (v_user, 'label@example.org') ON CONFLICT DO NOTHING;
  -- 110 different files that all carry one batch_id, as a member sends them (chunks of up to 50).
  FOR c IN 0..2 LOOP
    SELECT jsonb_agg(jsonb_build_object('id', 'i' || n, 'batch_id', gen_random_uuid(), 'storage_path', v_user || '/.staging_' || n || '.zip',
        'file_size_bytes', 300000, 'sha256', encode(extensions.digest('label' || n, 'sha256'), 'hex'), 'format_version', 'r12.1-zip/1',
        'v21_batch_id', 'pilot-60-01', 'case_raw_hashes', jsonb_build_array(encode(extensions.digest('case' || n, 'sha256'), 'hex')),
        'uploaded_by', v_user, 'r12_summary', '{"case_count": 60}'::JSONB))
    INTO v_batch FROM generate_series(c * 50 + 1, LEAST(c * 50 + 50, 110)) n;
    INSERT INTO storage.objects(bucket_id, name, owner, owner_id, metadata)
    SELECT 'corpus-archives', e->>'storage_path', v_user, v_user::TEXT, '{"size":300000}' FROM jsonb_array_elements(v_batch) e;
    SELECT count(*) INTO v_n FROM public.submit_corpus_uploads_batch(v_batch) r WHERE r.status = 'uploaded';
    ASSERT v_n = jsonb_array_length(v_batch), format('chunk %s: %s of %s stored', c, v_n, jsonb_array_length(v_batch));
  END LOOP;

  -- The preflight: a new file with the same label passes, a new file with a stored case does not.
  SELECT jsonb_object_agg(x->>'item_id', x->>'is_duplicate') INTO v_rows FROM (
    SELECT to_jsonb(d) AS x FROM public.check_corpus_duplicates_batch(jsonb_build_array(
      jsonb_build_object('id', 'new', 'sha256', repeat('a', 64), 'batch_id', 'pilot-60-01', 'v21_batch_id', 'pilot-60-01', 'case_raw_hashes', jsonb_build_array(repeat('b', 64))),
      jsonb_build_object('id', 'old', 'sha256', repeat('c', 64), 'batch_id', 'other', 'v21_batch_id', 'other', 'case_raw_hashes', jsonb_build_array(encode(extensions.digest('case7', 'sha256'), 'hex')))
    )) d) t;
  ASSERT v_rows->>'new' = 'false' AND v_rows->>'old' = 'true', v_rows::TEXT;

  -- API and CLI commits: the same case ids in two archives.
  PERFORM set_config('craftly.batch_assigning_seq', 'off', true); -- each request is its own transaction in production
  UPDATE public.corpus_reconciliation_state SET index_status = 'ready' WHERE id = 'primary';
  FOR i IN 1..2 LOOP
    INSERT INTO storage.objects(bucket_id, name, owner, owner_id, metadata)
    VALUES ('corpus-archives', v_user || '/api' || i || '.zip', v_user, v_user::TEXT, '{"size":300000}');
    v_commit := jsonb_build_object('batch_id', 'api-' || i, 'source_sha256', encode(extensions.digest('api' || i, 'sha256'), 'hex'),
      'candidate_sha256', encode(extensions.digest('api' || i, 'sha256'), 'hex'), 'projection_hash', 'p' || i, 'mode', 'admit', 'uploaded_by', v_user,
      'storage_path', v_user || '/api' || i || '.zip', 'stage_first', true, 'file_size_bytes', 300000, 'case_count', 1,
      'cases', jsonb_build_array(jsonb_build_object('cid', 'srq-01', 'root_cid', 'srq-01', 'raw_sha256', 'r' || i, 'norm_sha256', 'n' || i, 'is_root', true)));
    v_r := public.commit_screened_corpus_batch(v_commit);
    ASSERT (v_r->>'ok')::BOOLEAN, v_r::TEXT;
  END LOOP;
  ASSERT (SELECT array_agg(cid ORDER BY cid) FROM public.corpus_index_cases WHERE batch_id LIKE 'api-_') = ARRAY['srq-01', 'srq-01@api-2'];
  v_r := public.commit_screened_corpus_batch(v_commit || jsonb_build_object('batch_id', 'api-3', 'source_sha256', repeat('d', 64)));
  ASSERT v_r->>'code' = 'repeated_workflow', 'the same case is still refused: ' || v_r::TEXT;
END;
$$;
ROLLBACK;
\echo batch label ok
