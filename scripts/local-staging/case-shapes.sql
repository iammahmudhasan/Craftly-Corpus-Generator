-- SQL checks of the templated-work gate (ADR 0019) on the local staging database.
-- psql -v ON_ERROR_STOP=1 -f scripts/local-staging/case-shapes.sql ; everything is rolled back.
BEGIN;
CREATE FUNCTION pg_temp.keys(p_from INT, p_n INT) RETURNS JSONB LANGUAGE sql AS $$
  SELECT jsonb_object_agg('c-' || i, jsonb_build_array(i * 10, i * 10 + 1, i * 10 + 2, i * 10 + 3, i * 10 + 4)) FROM generate_series(p_from, p_from + p_n - 1) i;
$$;
DO $$
DECLARE
  v_user UUID := gen_random_uuid();
  v_batch JSONB; v_rows JSONB; v_n INT;
  k1 JSONB := pg_temp.keys(90000001, 10);                                  -- all new
  k2 JSONB := pg_temp.keys(90000009, 10);                                  -- 2 of 10 as in k1: refused
  k3 JSONB := pg_temp.keys(90000101, 9) || jsonb_build_object('z', '[900000010, 1, 2, 3, 4]'::JSONB); -- 1 of 10: stored
  k4 JSONB := (SELECT jsonb_object_agg('s-' || i, '[5, 6, 7, 8, 9]'::JSONB) FROM generate_series(1, 6) i); -- all alike inside
BEGIN
  INSERT INTO auth.users(id, email) VALUES (v_user, 'shapes@example.org');
  INSERT INTO public.profiles(id, email) VALUES (v_user, 'shapes@example.org') ON CONFLICT DO NOTHING;
  SELECT jsonb_agg(jsonb_build_object('id', 'i' || n, 'batch_id', gen_random_uuid(), 'storage_path', v_user || '/.staging_' || n || '.zip',
      'file_size_bytes', 300000, 'sha256', encode(extensions.digest('shape' || n, 'sha256'), 'hex'), 'format_version', 'r12.1-zip/1',
      'uploaded_by', v_user, 'r12_summary', jsonb_build_object('case_count', 10, 'shape_keys', k)) ORDER BY n)
  INTO v_batch FROM unnest(ARRAY[k1, k2, k3, k4]) WITH ORDINALITY AS t(k, n);
  INSERT INTO storage.objects(bucket_id, name, owner, owner_id, metadata)
  SELECT 'corpus-archives', e->>'storage_path', v_user, v_user::TEXT, '{"size":300000}' FROM jsonb_array_elements(v_batch) e;
  SELECT jsonb_object_agg(r.item_id, r.status || ':' || COALESCE(r.reason, '')) INTO v_rows FROM public.submit_corpus_uploads_batch(v_batch) r;
  ASSERT v_rows->>'i1' = 'uploaded:', v_rows::TEXT;
  ASSERT v_rows->>'i2' LIKE 'skipped_duplicate:Templated cases: 2 of 10%', 'same batch: ' || v_rows::TEXT;
  ASSERT v_rows->>'i3' = 'uploaded:', 'one in ten is allowed: ' || v_rows::TEXT;
  ASSERT v_rows->>'i4' LIKE 'skipped_duplicate:Templated cases: 5 of 6%', 'inside one archive: ' || v_rows::TEXT;
  SELECT count(*) INTO v_n FROM public.corpus_uploads u WHERE u.uploaded_by = v_user AND u.r12_summary ? 'shape_keys';
  ASSERT v_n = 0, 'keys never stay in corpus_uploads';
  SELECT count(*) INTO v_n FROM private.corpus_case_shapes s JOIN public.corpus_uploads u ON u.id = s.upload_id WHERE u.uploaded_by = v_user;
  ASSERT v_n = 2, 'stored archives keep their keys';
  ASSERT public.case_shape_refusal(k2, v_user) LIKE '%closest earlier uploads: corpus_%', 'a later upload is compared with stored ones';
  ASSERT public.case_shape_refusal(NULL, v_user) IS NULL;
  SELECT count(*) INTO v_n FROM private.case_shape_refusals WHERE uploaded_by = v_user;
  ASSERT v_n = 3, 'refusals are counted';
  ASSERT public.record_case_shapes((SELECT id FROM public.corpus_uploads WHERE uploaded_by = v_user ORDER BY corpus_seq LIMIT 1), k1) IS NULL, 'its own keys do not count against it';
  DELETE FROM public.corpus_uploads WHERE uploaded_by = v_user;
  SELECT count(*) INTO v_n FROM private.corpus_case_shapes s WHERE s.keys && ARRAY[900000010];
  ASSERT v_n = 0, 'deleting an upload frees its keys';
END;
$$;
ROLLBACK;
\echo case shapes ok
