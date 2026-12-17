-- Run the R2 archive offload every 3 minutes instead of every 10.
--
-- A run moves up to 150 archives in about 52 seconds. More parallel workers do
-- not help (8 workers moved 291 archives in 124 s, the same rate as 4), so the
-- job runs more often instead. Each run stops starting new copies after its
-- 110 s budget and the HTTP call times out at 140 s, so runs 180 s apart do not
-- overlap. Backlog on 2026-12-17: 6,517 archives (~600 MB) in Supabase Storage,
-- now about 2 hours instead of about 7.

CREATE OR REPLACE FUNCTION public.schedule_r2_archive_offload(p_function_url TEXT)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_job BIGINT;
BEGIN
  IF p_function_url IS NULL OR p_function_url !~ '^https://[A-Za-z0-9.-]+/functions/v1/corpus-upload$' THEN
    RAISE EXCEPTION 'invalid_function_url' USING ERRCODE = '22023';
  END IF;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'r2-archive-offload';
  SELECT cron.schedule(
    'r2-archive-offload',
    '*/3 * * * *',
    format(
      $job$SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-recovery-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'staged_recovery_secret')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 140000
      );$job$,
      p_function_url || '?action=offload_archives_to_r2'
    )
  ) INTO v_job;
  RETURN v_job;
END;
$$;
REVOKE ALL ON FUNCTION public.schedule_r2_archive_offload(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schedule_r2_archive_offload(TEXT) TO service_role;

-- Reschedule the existing job in place; environments without it are untouched.
SELECT cron.alter_job(jobid, schedule := '*/3 * * * *')
FROM cron.job
WHERE jobname = 'r2-archive-offload';
