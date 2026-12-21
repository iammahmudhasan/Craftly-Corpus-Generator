-- Two false alarms on the ops watchdog (22 Dec 2026, 00:08 Dhaka):
-- 1. cron_failed: at 16:45 UTC pg_cron hit "job startup timeout" for four jobs due in the
--    same minute; every one ran fine a minute later, yet the alert stayed for two hours.
--    A startup timeout followed by a successful run of the same job no longer counts.
-- 2. upload_system_errors: the server screen judged an upload made at 17:48 UTC by the
--    text-hygiene rule that started at 18:00 UTC, because it screened at 18:01. The
--    screen now applies the rules that were in force when the upload was made, so
--    list_unscreened_corpus_uploads also returns created_at.

DROP FUNCTION IF EXISTS public.list_unscreened_corpus_uploads(TIMESTAMPTZ, INTEGER);
CREATE FUNCTION public.list_unscreened_corpus_uploads(p_since TIMESTAMPTZ, p_limit INTEGER DEFAULT 5)
RETURNS TABLE (
  id UUID, uploaded_by UUID, storage_path TEXT, sha256 TEXT, file_size_bytes BIGINT,
  original_filename TEXT, batch_id UUID, corpus_seq INTEGER, created_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT u.id, u.uploaded_by, u.storage_path, u.sha256, u.file_size_bytes,
         u.original_filename, u.batch_id, u.corpus_seq, u.created_at
  FROM public.corpus_uploads u
  WHERE u.created_at >= p_since
    AND u.created_at < now() - interval '10 minutes'
    AND NOT u.is_trashed
    AND u.status <> 'failed'
    AND NOT EXISTS (
      SELECT 1 FROM public.corpus_upload_screens s
      WHERE s.upload_id = u.id
        AND (s.outcome <> 'error' OR s.screened_at > now() - interval '1 hour')
    )
  ORDER BY u.created_at
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 5), 1), 25);
$$;
REVOKE ALL ON FUNCTION public.list_unscreened_corpus_uploads(TIMESTAMPTZ, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_unscreened_corpus_uploads(TIMESTAMPTZ, INTEGER) TO service_role;

CREATE OR REPLACE FUNCTION public.get_ops_health_report()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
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
  -- 1. pg_cron runs that failed (a startup timeout the job has since recovered from is not a failure).
  SELECT count(*), COALESCE(jsonb_object_agg(jobname, n), '{}'::JSONB)
  INTO v_n, v_detail
  FROM (
    SELECT j.jobname, count(*) AS n
    FROM cron.job_run_details d
    JOIN cron.job j ON j.jobid = d.jobid
    WHERE d.start_time > now() - interval '2 hours'
      AND d.status = 'failed'
      -- pg_cron could not start a worker (several jobs due in the same minute). The job
      -- itself never ran; once a later run of it succeeded there is nothing to fix.
      AND NOT (
        COALESCE(d.return_message, '') ILIKE 'job startup timeout%'
        AND EXISTS (
          SELECT 1 FROM cron.job_run_details l
          WHERE l.jobid = d.jobid AND l.start_time > d.start_time AND l.status = 'succeeded'
        )
      )
    GROUP BY j.jobname
  ) f;
  v_checks := v_checks || jsonb_build_object('id', 'cron_failed',
    'status', CASE WHEN v_n > 0 THEN 'fail' ELSE 'ok' END, 'detail', v_detail);

  -- 2. Active jobs that ran before but not recently. A job that runs every hour or
  --    faster (hour field * or */N) must have run in the last two hours; a job pinned
  --    to an hour (daily or weekly, such as review-weekly-report) in the last eight
  --    days. A job with no run history yet is new, not silent.
  SELECT count(*), COALESCE(jsonb_agg(jobname ORDER BY jobname), '[]'::JSONB)
  INTO v_n, v_detail
  FROM cron.job j
  WHERE j.active
    AND EXISTS (SELECT 1 FROM cron.job_run_details d WHERE d.jobid = j.jobid)
    AND NOT EXISTS (
      SELECT 1 FROM cron.job_run_details d
      WHERE d.jobid = j.jobid
        AND d.start_time > now() - CASE
          WHEN split_part(trim(j.schedule), ' ', 2) ~ '^\*(/[0-9]+)?$' THEN interval '2 hours'
          ELSE interval '8 days'
        END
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
  --     (archive_access_log, written by the edge functions). Admin and CEO
  --     accounts are not counted: they may download in bulk.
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
      -- Admins (and the CEO) may download as many archives as they need at once.
      AND NOT (lower(COALESCE(p.role, '')) = 'admin' OR COALESCE(p.is_ceo, false))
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
