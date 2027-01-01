-- SQL checks of "copies stay out of training" (ADR 0067) on the local staging database.
-- psql -v ON_ERROR_STOP=1 -f scripts/local-staging/training-copies.sql ; everything is rolled back.
BEGIN;
CREATE FUNCTION pg_temp.up(p_user UUID, p_n INT, p_keys JSONB) RETURNS UUID LANGUAGE sql AS $$
  INSERT INTO storage.objects(bucket_id, name, owner, owner_id, metadata)
  VALUES ('corpus-archives', p_user || '/copies_' || p_n || '.zip', p_user, p_user::TEXT, '{"size":300000}');
  INSERT INTO public.corpus_uploads(original_filename, batch_id, storage_path, file_size_bytes, sha256, format_version, uploaded_by, created_at, r12_summary)
  VALUES ('copies.zip', gen_random_uuid(), p_user || '/copies_' || p_n || '.zip', 300000, encode(extensions.digest('copies' || p_n, 'sha256'), 'hex'), 'r12.1-zip/1',
          p_user, '2026-12-15', jsonb_build_object('case_count', 3, 'shape_keys', p_keys)) RETURNING id;
$$;
-- "upload:case" of what the plan leaves out as a copy.
CREATE FUNCTION pg_temp.dropped() RETURNS TEXT LANGUAGE sql AS $$
  SELECT COALESCE(string_agg(substring(p.storage_path FROM 'copies_(\d+)') || ':' || (c ->> 'case_id'), ' ' ORDER BY p.corpus_seq, c ->> 'case_id'), '')
  FROM private.training_archive_plan('{}') p, jsonb_array_elements(p.cases) c WHERE c ->> 'reason' = 'templated_copy' AND p.storage_path LIKE '%/copies_%';
$$;
DO $$
DECLARE
  v_user UUID := gen_random_uuid(); u1 UUID; u2 UUID; u3 UUID; v_before BIGINT; v_sum JSONB;
BEGIN
  INSERT INTO auth.users(id, email) VALUES (v_user, 'copies@example.org');
  INSERT INTO public.profiles(id, email) VALUES (v_user, 'copies@example.org') ON CONFLICT DO NOTHING;
  v_before := (private.training_plan_summary('{}') ->> 'cases_estimated')::BIGINT;
  u1 := pg_temp.up(v_user, 1, '{"a": [911, 912, 913, 914, 915], "b": [921, 922, 923, 924, 925], "c": [931, 932, 933, 934, 935]}');
  ASSERT pg_temp.dropped() = '', 'three different cases all train';
  u2 := pg_temp.up(v_user, 2, '{"a": [911, 2, 3, 4, 5], "d": [941, 942, 943, 944, 945], "e": [951, 942, 953, 954, 955]}');
  ASSERT pg_temp.dropped() = '2:a 2:e', 'a copy of an earlier archive and one of its own archive: ' || pg_temp.dropped();
  u3 := pg_temp.up(v_user, 3, '{"a": [911, 12, 13, 14, 15], "f": [961, 962, 963, 964, 965]}');
  ASSERT pg_temp.dropped() = '2:a 2:e 3:a', pg_temp.dropped();
  v_sum := private.training_plan_summary('{}');
  ASSERT (v_sum ->> 'cases_estimated')::BIGINT = v_before + 6, 'one of every group: ' || v_sum::TEXT;
  ASSERT (v_sum -> 'cases_dropped_by_review' ->> 'templated_copy')::INT >= 3;
  -- The original leaves the corpus: the oldest copy takes its place.
  UPDATE public.corpus_uploads SET is_trashed = true, trashed_at = now() WHERE id = u1;
  ASSERT pg_temp.dropped() = '2:e 3:a', 'the next one trains: ' || pg_temp.dropped();
  UPDATE public.corpus_uploads SET is_trashed = false, trashed_at = NULL WHERE id = u1;
  -- A broken case is not the one that stays.
  INSERT INTO private.case_gate_flags(upload_id, case_id, rule) VALUES (u2, 'd', 'test');
  ASSERT pg_temp.dropped() = '2:a 3:a', 'd is broken, so e trains: ' || pg_temp.dropped();
  -- Computed again by the server: a later archive never becomes the original of an earlier one.
  DELETE FROM private.corpus_case_shapes WHERE upload_id = u1;
  PERFORM public.record_case_shapes(u1, '{"a": [911, 912, 913, 914, 916], "b": [921, 922, 923, 924, 925], "c": [931, 932, 933, 934, 935]}');
  ASSERT pg_temp.dropped() = '2:a 3:a', pg_temp.dropped();
  DELETE FROM public.corpus_uploads WHERE id = u3;
  ASSERT NOT EXISTS (SELECT 1 FROM private.case_copies WHERE upload_id = u3), 'deleting an upload forgets its copies';
  ASSERT NOT has_table_privilege('authenticated', 'private.case_copies', 'SELECT');
END;
$$;
ROLLBACK;
\echo training copies ok
