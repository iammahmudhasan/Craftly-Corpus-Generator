-- Bulk-download alert. Every download link an edge function issues to a caller
-- (archive_links, corpus-api, corpus-cli, training manifests) and every coding-task
-- package an admin opens is logged with the account, and the hourly ops watchdog
-- alerts when one account takes 200 or more in an hour (1,000 is a failure).
-- A stolen admin login or key shows up as a spike instead of going unnoticed.
CREATE TABLE IF NOT EXISTS public.archive_access_log (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor UUID,
  source TEXT NOT NULL CHECK (length(source) BETWEEN 1 AND 40),
  objects INTEGER NOT NULL CHECK (objects > 0)
);
CREATE INDEX IF NOT EXISTS idx_archive_access_log_at ON public.archive_access_log (at);
ALTER TABLE public.archive_access_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.archive_access_log FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.archive_access_log TO service_role;

CREATE OR REPLACE FUNCTION public.get_ops_health_report()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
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

  -- 10. 5xx responses recorded by the edge functions themselves (edge_errors.ts).
  --     index_incomplete is the index_status check above, so it is not counted twice.
  DELETE FROM public.edge_error_events e WHERE e.at < now() - interval '30 days';
  SELECT count(*),
         COALESCE(jsonb_agg(jsonb_build_object('fn', x.fn, 'action', x.action, 'status', x.status,
           'code', x.code, 'message', left(x.message, 160), 'at', x.at) ORDER BY x.at DESC)
           FILTER (WHERE x.rn <= 5), '[]'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT e.*, row_number() OVER (ORDER BY e.at DESC) AS rn
    FROM public.edge_error_events e
    WHERE e.at > now() - interval '2 hours'
      AND COALESCE(e.code, '') <> 'index_incomplete'
  ) x;
  v_checks := v_checks || jsonb_build_object('id', 'edge_errors',
    'status', CASE WHEN v_n >= 5 THEN 'fail' WHEN v_n > 0 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('count', v_n, 'latest', v_detail));

  -- 11. Bulk downloads: download links issued to one account in the last hour
  --     (archive_access_log, written by the edge functions). A training export
  --     by an admin also counts: the alert names the account so they can tell.
  DELETE FROM public.archive_access_log a WHERE a.at < now() - interval '90 days';
  SELECT COALESCE(max(x.n), 0),
         COALESCE(jsonb_agg(jsonb_build_object('actor', x.actor, 'name', x.name, 'objects', x.n, 'sources', x.sources)
           ORDER BY x.n DESC) FILTER (WHERE x.n >= 200), '[]'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT a.actor, max(COALESCE(NULLIF(p.full_name, ''), p.email, a.actor::TEXT)) AS name,
           sum(a.objects) AS n, jsonb_agg(DISTINCT a.source) AS sources
    FROM public.archive_access_log a
    LEFT JOIN public.profiles p ON p.id = a.actor
    WHERE a.at > now() - interval '1 hour'
    GROUP BY a.actor
  ) x;
  v_checks := v_checks || jsonb_build_object('id', 'bulk_downloads',
    'status', CASE WHEN v_n >= 1000 THEN 'fail' WHEN v_n >= 200 THEN 'warn' ELSE 'ok' END,
    'detail', jsonb_build_object('max_per_account', v_n, 'accounts', v_detail,
      'summary', CASE WHEN v_n >= 200 THEN
        (SELECT string_agg(format('%s: %s', e ->> 'name', e ->> 'objects'), ', ')
         FROM jsonb_array_elements(v_detail) e) END));

  RETURN jsonb_build_object('generated_at', now(), 'checks', v_checks);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_ops_health_report() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_ops_health_report() TO service_role;
