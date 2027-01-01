-- SQL checks of the table of the uploads on local staging (ADR 0071): a database made from schema.sql
-- works like the hosted one. Rolled back.
BEGIN;
DO $$
DECLARE v_id UUID := gen_random_uuid(); v_up UUID := gen_random_uuid(); v_col TEXT;
BEGIN
  INSERT INTO auth.users(id, email, email_confirmed_at) VALUES (v_id, v_id || '@example.org', now());
  INSERT INTO public.profiles(id, email, role, position_title, is_ceo) VALUES (v_id, v_id || '@example.org', 'admin', 'CEO', true)
  ON CONFLICT (id) DO UPDATE SET role = 'admin', is_ceo = true, position_title = 'CEO';
  INSERT INTO storage.objects(bucket_id, name, metadata)
  SELECT 'corpus-archives', v_id || '/' || n, '{"size": 300000, "mimetype": "application/zip"}' FROM unnest(ARRAY['a.zip', 'b.zip']) n;
  INSERT INTO public.corpus_uploads(id, batch_id, uploaded_by, original_filename, storage_path, file_size_bytes, sha256)
  VALUES (v_up, gen_random_uuid(), v_id, 'a.zip', v_id || '/a.zip', 300000, encode(sha256(v_up::TEXT::BYTEA), 'hex'));
  ASSERT (SELECT corpus_seq FROM public.corpus_uploads WHERE id = v_up) >= 1, 'an upload gets its number';

  -- The two lists answer.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_id, 'role', 'authenticated', 'aal', 'aal2')::TEXT, true);
  PERFORM set_config('request.jwt.claim.sub', v_id::TEXT, true);
  SET LOCAL ROLE authenticated;
  ASSERT EXISTS (SELECT 1 FROM public.list_corpus_uploads_page()), 'the list of the uploads answers';
  PERFORM * FROM public.next_review_task();
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);

  -- A failed upload has no number.
  INSERT INTO public.corpus_uploads(batch_id, uploaded_by, original_filename, storage_path, file_size_bytes, status)
  VALUES (gen_random_uuid(), v_id, 'b.zip', v_id || '/b.zip', 300000, 'failed');

  -- What an upload must have cannot be taken away.
  FOREACH v_col IN ARRAY ARRAY['batch_id', 'uploaded_by', 'original_filename', 'storage_path', 'file_size_bytes', 'status', 'dataset_name', 'model_version', 'mime_type'] LOOP
    BEGIN
      EXECUTE format('UPDATE public.corpus_uploads SET %I = NULL WHERE id = %L', v_col, v_up);
      ASSERT false, v_col || ' may be empty';
    EXCEPTION WHEN not_null_violation THEN NULL;
    END;
  END LOOP;
  BEGIN
    UPDATE public.corpus_uploads SET status = 'gone' WHERE id = v_up;
    ASSERT false, 'any word is a status';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- Deleting an account never deletes what the person made.
  BEGIN
    DELETE FROM auth.users WHERE id = v_id;
    ASSERT false, 'an account with uploads was deleted';
  EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN NULL;
  END;
  ASSERT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE connamespace IN ('public'::regnamespace, 'private'::regnamespace) AND NOT convalidated), 'a rule is not checked for old rows';
END $$;
ROLLBACK;
\echo uploads table ok
