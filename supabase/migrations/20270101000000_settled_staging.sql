-- ADR 0058: what the server has already decided about no longer blocks an upload.
--
-- One member had 301 staged ZIPs the database had refused as templated. Nothing removed
-- them, and corpus_upload_room counted them as "waiting", so every later upload of theirs
-- waited fifteen minutes and then failed.

-- 1. Only archives that are really on their way count. A browser commits a staged file
--    within minutes; an older .staging_ object is left over and belongs to staged recovery.
--    The ceiling on all of Supabase Storage still holds.
CREATE OR REPLACE FUNCTION private.corpus_upload_room(p_uid UUID)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_state private.upload_capacity_state%ROWTYPE;
  v_lim RECORD;
  v_waiting INTEGER;
BEGIN
  SELECT * INTO v_lim FROM private.upload_capacity_limits();
  SELECT * INTO v_state FROM private.upload_capacity_state WHERE id = 1;
  IF v_state.checked_at > now() - interval '15 minutes' AND v_state.supabase_bytes > v_lim.max_supabase_bytes THEN
    RETURN 'storage_busy';
  END IF;
  IF p_uid IS NOT NULL THEN
    SELECT count(*) INTO v_waiting FROM (
      SELECT 1 FROM storage.objects o
      WHERE o.bucket_id = 'corpus-archives' AND o.name LIKE lower(p_uid::TEXT) || '/%'
        AND NOT (o.name LIKE '%/.staging\_%' AND o.created_at < now() - interval '15 minutes')
      LIMIT v_lim.max_waiting_per_user + 1
    ) w;
    IF v_waiting > v_lim.max_waiting_per_user THEN
      RETURN 'queue_full';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.corpus_upload_room(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.corpus_upload_room(UUID) TO authenticated, service_role;

-- 2. The storage sweep also lists staged uploads that recovery has settled: an extra copy or
--    a refused one after an hour, one that needs attention after a week. The edge function
--    copies each to R2 (staging-archive/, verified) before it leaves Supabase.
CREATE OR REPLACE FUNCTION public.list_storage_sweep_objects(p_kind TEXT, p_limit INTEGER DEFAULT 100)
RETURNS TABLE (name TEXT, size_bytes BIGINT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT o.name, NULLIF(o.metadata->>'size', '')::BIGINT
  FROM storage.objects o
  WHERE (p_kind = 'staging'
          AND o.bucket_id = 'corpus-staging'
          AND o.created_at <= now() - interval '60 minutes')
     OR (p_kind = 'pending'
          AND o.bucket_id = 'corpus-archives'
          AND o.name LIKE 'pending/%'
          AND o.created_at <= now() - interval '1 day')
     OR (p_kind = 'settled'
          AND o.bucket_id = 'corpus-archives'
          AND o.name LIKE '%/.staging\_%'
          AND NOT EXISTS (SELECT 1 FROM public.corpus_uploads u WHERE u.storage_path = o.name)
          AND EXISTS (
            SELECT 1 FROM public.staged_upload_recoveries r
            WHERE r.storage_path = o.name
              AND r.object_created_at = o.created_at
              AND ((r.status = 'duplicate_copy' AND r.updated_at <= now() - interval '1 hour')
                OR (r.status = 'needs_attention' AND r.updated_at <= now() - interval '7 days')
                OR (r.status = 'failed' AND r.attempts >= 5 AND r.updated_at <= now() - interval '7 days'))
          ))
  ORDER BY o.created_at ASC, o.name ASC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
$$;
REVOKE ALL ON FUNCTION public.list_storage_sweep_objects(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_storage_sweep_objects(TEXT, INTEGER) TO service_role;

-- 3. The log of scheduled jobs grew by 10,000 rows a day and was never emptied: 92 MB of a
--    500 MB database. Three days are kept; two weeks for jobs that run once a day or week,
--    because the watchdog looks back eight days for those.
CREATE OR REPLACE FUNCTION private.prune_cron_log()
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_gone BIGINT;
BEGIN
  DELETE FROM cron.job_run_details d
  WHERE COALESCE(d.end_time, d.start_time) < now() - CASE
    WHEN EXISTS (SELECT 1 FROM cron.job j WHERE j.jobid = d.jobid AND j.schedule ~ '^[0-9]+ [0-9]+ ')
    THEN interval '14 days' ELSE interval '3 days' END;
  GET DIAGNOSTICS v_gone = ROW_COUNT;
  RETURN v_gone;
END;
$$;
REVOKE ALL ON FUNCTION private.prune_cron_log() FROM PUBLIC, anon, authenticated;

SELECT cron.schedule('cron-log-cleanup', '23 2 * * *', 'SELECT private.prune_cron_log();');
