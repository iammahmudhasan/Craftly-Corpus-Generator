-- SQL checks of ADR 0058 on the local staging database; everything is rolled back.
BEGIN;
DO $$
DECLARE
  v_user UUID := gen_random_uuid();
  v_n INT;
BEGIN
  INSERT INTO auth.users(id, email) VALUES (v_user, 'settled@example.org');
  INSERT INTO storage.objects(bucket_id, name, metadata, created_at)
  SELECT 'corpus-archives', v_user || '/.staging_' || i || '.zip', '{"size":300000}', now() - interval '1 day' FROM generate_series(1, 400) i;
  ASSERT private.corpus_upload_room(v_user) IS NULL, 'left-over staged files do not block the next upload';
  INSERT INTO storage.objects(bucket_id, name, metadata)
  SELECT 'corpus-archives', v_user || '/.staging_new' || i || '.zip', '{"size":300000}' FROM generate_series(1, 301) i;
  ASSERT private.corpus_upload_room(v_user) = 'queue_full', 'files on their way still count';

  INSERT INTO public.staged_upload_recoveries(storage_path, owner_id, status, detail, attempts, object_created_at, updated_at)
  SELECT v_user || '/.staging_' || i || '.zip', v_user, s, 'x', a, now() - interval '1 day', now() - age
  FROM (VALUES (1, 'duplicate_copy', 1, interval '2 hours'), (2, 'duplicate_copy', 1, interval '5 minutes'),
               (3, 'needs_attention', 1, interval '2 days'), (4, 'needs_attention', 1, interval '8 days'),
               (5, 'failed', 2, interval '8 days'), (6, 'failed', 5, interval '8 days')) t(i, s, a, age);
  ASSERT (SELECT array_agg(right(name, 6) ORDER BY name) FROM public.list_storage_sweep_objects('settled', 500)
          WHERE name LIKE v_user || '/%') = ARRAY['_1.zip', '_4.zip', '_6.zip'], 'only what is settled leaves';
  UPDATE storage.objects SET created_at = now() - interval '2 hours' WHERE name = v_user || '/.staging_1.zip';
  ASSERT NOT EXISTS (SELECT 1 FROM public.list_storage_sweep_objects('settled', 500) WHERE name = v_user || '/.staging_1.zip'),
    'a file sent again is a new file';

  DELETE FROM cron.job_run_details;
  PERFORM cron.schedule('t-minute', '* * * * *', 'select 1');
  PERFORM cron.schedule('t-weekly', '13 3 * * 0', 'select 1');
  INSERT INTO cron.job_run_details(jobid, status, start_time, end_time)
  SELECT j.jobid, 'succeeded', now() - d * interval '1 day', now() - d * interval '1 day'
  FROM cron.job j, unnest(ARRAY[1, 7, 20]) d WHERE j.jobname IN ('t-minute', 't-weekly');
  ASSERT private.prune_cron_log() = 3, 'three days, two weeks for a weekly job';
  SELECT count(*) INTO v_n FROM cron.job_run_details d JOIN cron.job j USING (jobid) WHERE j.jobname = 't-weekly';
  ASSERT v_n = 2;
END;
$$;
ROLLBACK;
\echo settled staging ok
