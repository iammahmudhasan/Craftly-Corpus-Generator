-- SQL checks of the uploads from before the server looked at every upload (ADR 0084). Rolled back.
BEGIN;
DO $$
DECLARE
  v_id UUID := gen_random_uuid();
  v_new UUID := gen_random_uuid(); v_v21 UUID := gen_random_uuid(); v_r12 UUID := gen_random_uuid(); v_later UUID := gen_random_uuid();
  r RECORD;
BEGIN
  -- Others that are on this database do not count here.
  UPDATE public.corpus_uploads SET is_trashed = true WHERE NOT is_trashed;
  INSERT INTO auth.users(id, email, email_confirmed_at) VALUES (v_id, v_id || '@example.org', now());
  INSERT INTO public.profiles(id, email) VALUES (v_id, v_id || '@example.org') ON CONFLICT (id) DO NOTHING;
  FOR r IN SELECT * FROM (VALUES
      (v_v21, NULL, '2026-12-01 10:00+00'), (v_r12, 'r12.1-zip/1', '2026-12-12 10:00+00'),
      (v_later, 'r12.1-zip/1', '2026-12-19 14:59:59+00'), (v_new, 'r12.1-zip/1', '2026-12-19 15:00:00+00')) AS t(id, fmt, at)
  LOOP
    INSERT INTO storage.objects(bucket_id, name, metadata) VALUES ('corpus-archives', v_id || '/' || r.id || '.zip', '{"size": 300000, "mimetype": "application/zip"}');
    INSERT INTO public.corpus_uploads(id, batch_id, uploaded_by, original_filename, storage_path, file_size_bytes, sha256, format_version, created_at)
    VALUES (r.id, gen_random_uuid(), v_id, r.id || '.zip', v_id || '/' || r.id || '.zip', 300000, encode(sha256(r.id::TEXT::BYTEA), 'hex'), r.fmt, r.at::TIMESTAMPTZ);
  END LOOP;

  ASSERT ARRAY(SELECT id FROM public.list_unchecked_old_uploads()) = ARRAY[v_r12, v_later, v_v21], 'the old ones, those of the present format first';
  ASSERT ARRAY(SELECT id FROM public.list_unscreened_corpus_uploads('2026-12-19 15:00+00', 5)) = ARRAY[v_new], 'the new one is in the other list';
  ASSERT (SELECT count(*) FROM public.list_unchecked_old_uploads(1)) = 1;

  INSERT INTO public.corpus_upload_screens(upload_id, via, outcome) VALUES (v_r12, 'old', 'passed'), (v_later, 'old', 'error');
  ASSERT ARRAY(SELECT id FROM public.list_unchecked_old_uploads()) = ARRAY[v_v21], 'passed is done, an error waits an hour';
  UPDATE public.corpus_upload_screens SET screened_at = now() - interval '61 minutes' WHERE upload_id = v_later;
  ASSERT ARRAY(SELECT id FROM public.list_unchecked_old_uploads()) = ARRAY[v_later, v_v21];

  BEGIN
    INSERT INTO public.corpus_upload_screens(upload_id, via, outcome) VALUES (v_v21, 'by hand', 'passed');
    ASSERT false, 'an unknown way of checking is not written down';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  ASSERT NOT has_function_privilege('authenticated', 'public.list_unchecked_old_uploads(integer)', 'EXECUTE');
  ASSERT NOT has_function_privilege('anon', 'public.list_unchecked_old_uploads(integer)', 'EXECUTE');
END;
$$;

-- The job that works them off: there while one waits, quiet while a new upload waits, gone afterwards.
\ir ../../supabase/migrations/20270103130000_check_old_uploads.sql
DO $$
DECLARE v_command TEXT; v_ask TEXT; v_rows INTEGER;
BEGIN
  SELECT command INTO v_command FROM cron.job WHERE jobname = 'old-upload-check' AND schedule = '* * * * *';
  ASSERT v_command LIKE '%action=screen_uploads%x-recovery-secret%', 'it calls what upload-server-screen calls';
  ASSERT v_command NOT LIKE '%% 10 = 1%', 'without the minutes of the other job';
  v_ask := replace(split_part(v_command, E';\nSELECT cron.unschedule', 1), 'extract(minute FROM now())::INT % 10 <> 1', 'true');
  EXECUTE v_ask; GET DIAGNOSTICS v_rows = ROW_COUNT;
  ASSERT v_rows = 0, 'a new upload goes first';
  INSERT INTO public.corpus_upload_screens(upload_id, via, outcome) SELECT id, 'sweep', 'passed' FROM public.list_unscreened_corpus_uploads('2026-12-19 15:00+00', 5);
  EXECUTE v_ask; GET DIAGNOSTICS v_rows = ROW_COUNT;
  ASSERT v_rows = 1, 'now the old ones';
  EXECUTE v_command;
  ASSERT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'old-upload-check'), 'it stays while one waits';
  INSERT INTO public.corpus_upload_screens(upload_id, via, outcome) SELECT id, 'old', 'passed' FROM public.list_unchecked_old_uploads()
  ON CONFLICT (upload_id) DO UPDATE SET outcome = 'passed';
  EXECUTE v_command;
  ASSERT NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'old-upload-check'), 'and takes itself away';
END;
$$;
\ir ../../supabase/migrations/20270103130000_check_old_uploads.sql
DO $$ BEGIN ASSERT NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'old-upload-check'), 'with nothing to do there is no job'; END; $$;
ROLLBACK;
