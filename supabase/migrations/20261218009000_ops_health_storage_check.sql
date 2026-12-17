-- Ops health watchdog: add a file-storage check.
--
-- Supabase Storage on this plan holds 1 GB. Archives are offloaded to R2, so
-- the buckets should stay small; if the offload stalls, uploads keep landing in
-- Supabase Storage until it is full and uploads fail. The new storage_size check
-- warns above 700 MB and fails above 900 MB (sum of all buckets), and reports
-- how many archives still sit in corpus-archives. The other checks are
-- unchanged.

CREATE OR REPLACE FUNCTION public.get_ops_health_report()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_checks JSONB := '[]'::JSONB;
  v_n BIGINT;
  v_detail JSONB;
  v_db_bytes BIGINT;
  v_storage_bytes BIGINT;
  v_audit JSONB;
  v_index_status TEXT;
BEGIN
  -- 1. pg_cron runs that failed.
  SELECT count(*), COALESCE(jsonb_object_agg(jobname, n), '{}'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT j.jobname, count(*) AS n
    FROM cron.job_run_details d
    JOIN cron.job j ON j.jobid = d.jobid
    WHERE d.start_time > now() - interval '2 hours'
      AND d.status = 'failed'
    GROUP BY j.jobname
  ) f;
  v_checks := v_checks || jsonb_build_object('id', 'cron_failed',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', v_detail);

  -- 2. Active jobs that ran before but not in the last two hours (every job runs
  --    hourly or faster). A job with no run history yet is new, not silent.
  SELECT count(*), COALESCE(jsonb_agg(jobname ORDER BY jobname), '[]'::JSONB)
  INTO v_n, v_detail
  FROM cron.job j
  WHERE j.active
    AND EXISTS (SELECT 1 FROM cron.job_run_details d WHERE d.jobid = j.jobid)
    AND NOT EXISTS (
      SELECT 1 FROM cron.job_run_details d
      WHERE d.jobid = j.jobid AND d.start_time > now() - interval '2 hours'
    );
  v_checks := v_checks || jsonb_build_object('id', 'cron_silent',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', v_detail);

  -- 3. Edge calls made by cron that failed or reported failures in their body.
  SELECT count(*), COALESCE(jsonb_agg(jsonb_build_object(
           'status', r.status_code, 'error', left(COALESCE(r.error_msg, r.content), 160)) ORDER BY r.id DESC)
           FILTER (WHERE r.rn <= 5), '[]'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT x.*, row_number() OVER (ORDER BY x.id DESC) AS rn
    FROM net._http_response x
    WHERE x.created > now() - interval '2 hours'
      AND (x.timed_out IS TRUE
        OR x.error_msg IS NOT NULL
        OR x.status_code IS NULL
        OR x.status_code NOT BETWEEN 200 AND 299
        OR x.content ~ '"(failed|needs_attention)":\s*[1-9]')
  ) r;
  v_checks := v_checks || jsonb_build_object('id', 'job_http_errors',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', jsonb_build_object('count', v_n, 'latest', v_detail));

  -- 4 and 5. Archives missing from storage, and the intake index status.
  PERFORM public.run_corpus_storage_and_index_audit();
  v_audit := public.get_corpus_storage_audit();
  v_n := jsonb_array_length(COALESCE(v_audit -> 'missing_from_storage', '[]'::JSONB));
  v_checks := v_checks || jsonb_build_object('id', 'archives_missing',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n,
      'sample', (SELECT COALESCE(jsonb_agg(e), '[]'::JSONB) FROM (
        SELECT e FROM jsonb_array_elements(COALESCE(v_audit -> 'missing_from_storage', '[]'::JSONB)) e LIMIT 5) s)));
  SELECT s.index_status INTO v_index_status FROM public.corpus_reconciliation_state s WHERE s.id = 'primary';
  v_checks := v_checks || jsonb_build_object('id', 'index_status',
    'status', CASE WHEN COALESCE(v_index_status, 'ready') = 'ready' THEN 'ok' ELSE 'warn' END,
    'detail', jsonb_build_object('index_status', v_index_status));

  -- 6. Database size against the 500 MB plan limit.
  v_db_bytes := pg_database_size(current_database());
  v_checks := v_checks || jsonb_build_object('id', 'db_size',
    'status', CASE WHEN v_db_bytes > 450 * 1024 * 1024 THEN 'fail'
                   WHEN v_db_bytes > 380 * 1024 * 1024 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('mb', round(v_db_bytes / 1048576.0)));

  -- 7. Upload failures caused by the system (not by archive content).
  SELECT count(*), COALESCE(jsonb_agg(DISTINCT d.error_code), '[]'::JSONB)
  INTO v_n, v_detail
  FROM public.upload_diagnostics d
  WHERE d.status = 'open'
    AND d.last_seen_at > now() - interval '2 hours'
    AND (d.stage IN ('db_commit', 'finalize', 'storage')
      OR d.error_code IN ('network_timeout', 'unexpected_server_error', 'storage_error'));
  v_checks := v_checks || jsonb_build_object('id', 'upload_system_errors',
    'status', CASE WHEN v_n > 0 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n, 'codes', v_detail));

  -- 8. Stored uploads that automatic recovery could not finish.
  SELECT count(*) INTO v_n FROM public.staged_upload_recoveries r WHERE r.status = 'needs_attention';
  v_checks := v_checks || jsonb_build_object('id', 'staged_needs_attention',
    'status', CASE WHEN v_n > 0 THEN 'warn' ELSE 'ok' END, 'detail', jsonb_build_object('count', v_n));

  -- 9. File storage (all Supabase Storage buckets) against the 1 GB plan limit.
  --    Archives move to R2, so this should stay small; growth means the offload stalled.
  SELECT COALESCE(sum((o.metadata ->> 'size')::BIGINT), 0),
         count(*) FILTER (WHERE o.bucket_id = 'corpus-archives')
  INTO v_storage_bytes, v_n
  FROM storage.objects o;
  v_checks := v_checks || jsonb_build_object('id', 'storage_size',
    'status', CASE WHEN v_storage_bytes > 900 * 1024 * 1024 THEN 'fail'
                   WHEN v_storage_bytes > 700 * 1024 * 1024 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('mb', round(v_storage_bytes / 1048576.0), 'archives_in_supabase', v_n));

  RETURN jsonb_build_object('generated_at', now(), 'checks', v_checks);
END;
$$;
REVOKE ALL ON FUNCTION public.get_ops_health_report() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_ops_health_report() TO service_role;
