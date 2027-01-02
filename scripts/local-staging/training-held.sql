-- SQL checks of the archives held back from training as a whole (ADR 0085). Rolled back.
BEGIN;
CREATE FUNCTION pg_temp.up(p_user UUID, p_n INT, p_seq INT, p_keys JSONB) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v_id UUID;
BEGIN
  INSERT INTO storage.objects(bucket_id, name, owner, owner_id, metadata)
  VALUES ('corpus-archives', p_user || '/held_' || p_n || '.zip', p_user, p_user::TEXT, '{"size":300000}');
  INSERT INTO public.corpus_uploads(original_filename, batch_id, storage_path, file_size_bytes, sha256, format_version, uploaded_by, created_at, r12_summary)
  VALUES ('held.zip', gen_random_uuid(), p_user || '/held_' || p_n || '.zip', 300000, encode(extensions.digest('held' || p_n, 'sha256'), 'hex'), 'r12.1-zip/1',
          p_user, '2026-12-12', jsonb_build_object('case_count', 2, 'shape_keys', p_keys)) RETURNING id INTO v_id;
  ALTER TABLE public.corpus_uploads DISABLE TRIGGER USER;
  UPDATE public.corpus_uploads SET corpus_seq = p_seq WHERE id = v_id;
  ALTER TABLE public.corpus_uploads ENABLE TRIGGER USER;
  UPDATE private.case_copies SET first_case = 'a' WHERE first_upload = v_id;
  RETURN v_id;
END;
$$;
DO $$
DECLARE v_user UUID := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id, email) VALUES (v_user, 'held@example.org');
  INSERT INTO public.profiles(id, email) VALUES (v_user, 'held@example.org') ON CONFLICT DO NOTHING;
  -- 5907 is on the list, 5904 is not and has a copy of its first case.
  PERFORM pg_temp.up(v_user, 1, 5907, '{"a": [811, 812, 813, 814, 815], "b": [821, 822, 823, 824, 825]}');
  PERFORM pg_temp.up(v_user, 2, 5904, '{"a": [811, 2, 3, 4, 5], "c": [841, 842, 843, 844, 845]}');
  CREATE TEMP TABLE before ON COMMIT DROP AS SELECT private.training_plan_summary('{}') AS s;
  ASSERT (SELECT decision FROM private.training_archive_plan('{}') WHERE corpus_seq = 5907) = 'include', 'both train before';
  ASSERT (SELECT cases @> '[{"case_id": "a", "reason": "templated_copy"}]' FROM private.training_archive_plan('{}') WHERE corpus_seq = 5904), 'the copy does not';
END;
$$;
\ir ../../supabase/migrations/20270103140000_training_held_archives.sql
DO $$
DECLARE v_held UUID := (SELECT id FROM public.corpus_uploads WHERE corpus_seq = 5907); v_was JSONB := (SELECT s FROM before); v_now JSONB; r RECORD;
BEGIN
  ASSERT (SELECT array_agg(rule) FROM private.training_held_archives WHERE upload_id IN (SELECT id FROM public.corpus_uploads WHERE corpus_seq IN (5904, 5907))) = ARRAY['old_layout'], 'only the one on the list, with its rule';
  SELECT * INTO r FROM private.training_archive_plan('{}') WHERE corpus_seq = 5907;
  ASSERT (r.decision, r.reason, r.unreviewed_weight) = ('exclude', 'held_for_quality', 0), format('it stays out: %s', r);
  SELECT * INTO r FROM private.training_archive_plan('{}') WHERE corpus_seq = 5904;
  ASSERT r.decision = 'include' AND r.cases = '[]', format('the other trains, and its copy takes the place of the original: %s', r);
  v_now := private.training_plan_summary('{}');
  ASSERT (v_now ->> 'cases_estimated')::INT = (v_was ->> 'cases_estimated')::INT - 1, 'two cases out, one copy in';
  ASSERT (v_now -> 'archives_excluded' ->> 'held_for_quality')::INT >= 1;
  ASSERT (SELECT status FROM public.corpus_uploads WHERE id = v_held) = 'queued', 'nothing else about the upload changes';

  UPDATE private.training_held_archives SET released_at = now() WHERE upload_id = v_held;
  ASSERT (SELECT decision FROM private.training_archive_plan('{}') WHERE corpus_seq = 5907) = 'include', 'released, it trains again';
  ASSERT NOT has_table_privilege('authenticated', 'private.training_held_archives', 'SELECT');
  ASSERT NOT has_function_privilege('authenticated', 'private.training_archive_plan(jsonb)', 'EXECUTE');
END;
$$;
-- Once more: what somebody released is not held again.
\ir ../../supabase/migrations/20270103140000_training_held_archives.sql
DO $$ BEGIN ASSERT (SELECT decision FROM private.training_archive_plan('{}') WHERE corpus_seq = 5907) = 'include', 'released stays released'; END; $$;
ROLLBACK;
\echo training held ok
