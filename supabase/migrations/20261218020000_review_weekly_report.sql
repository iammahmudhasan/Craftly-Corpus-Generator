-- Weekly review report: every Sunday morning (09:13 Asia/Dhaka) admins get a push
-- notification with the week's review progress: cases reviewed (and the week before),
-- contributor tiers set and the share of R12 data they cover, reviews still needed
-- before every tier is set, coding tasks reviewed and waiting, and open disputes.
-- No contributor is named. Sent by prompt-push ?action=review_report.

CREATE TABLE IF NOT EXISTS public.review_report_state (
  id TEXT PRIMARY KEY DEFAULT 'primary' CHECK (id = 'primary'),
  last_sent_at TIMESTAMPTZ,
  last_result JSONB
);
INSERT INTO public.review_report_state (id) VALUES ('primary') ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.review_report_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.review_report_state FROM PUBLIC, anon, authenticated;

-- The week's numbers. Counts only, no names or ids.
CREATE OR REPLACE FUNCTION public.get_review_weekly_report()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH rc AS (
    SELECT * FROM private.review_calibration() WHERE r12_archives > 0
  ),
  earlier AS (
    SELECT q.author_id, count(*) AS n
    FROM public.case_quality q
    WHERE q.final_verdict IS NOT NULL AND q.updated_at < now() - interval '7 days'
    GROUP BY q.author_id
  ),
  total AS (SELECT GREATEST(sum(r12_archives), 1)::NUMERIC AS n FROM rc)
  SELECT jsonb_build_object(
    'reviews_week', (SELECT count(*) FROM public.case_reviews WHERE created_at >= now() - interval '7 days'),
    'reviews_prev_week', (SELECT count(*) FROM public.case_reviews
                          WHERE created_at >= now() - interval '14 days' AND created_at < now() - interval '7 days'),
    'reviewers_week', (SELECT count(DISTINCT reviewer_id) FROM public.case_reviews WHERE created_at >= now() - interval '7 days'),
    'contributors', (SELECT count(*) FROM rc),
    'calibrated', (SELECT count(*) FROM rc WHERE rc.reviewed >= 10),
    'newly_calibrated', (SELECT count(*) FROM rc LEFT JOIN earlier e ON e.author_id = rc.user_id
                         WHERE rc.reviewed >= 10 AND COALESCE(e.n, 0) < 10),
    'calibrated_share', (SELECT round(COALESCE(sum(rc.r12_archives) FILTER (WHERE rc.reviewed >= 10), 0) / t.n, 4) FROM rc, total t GROUP BY t.n),
    'reviews_needed', (SELECT COALESCE(sum(GREATEST(10 - rc.reviewed, 0)), 0) FROM rc),
    'tasks_reviewed_week', (SELECT count(*) FROM public.coding_tasks WHERE reviewed_at >= now() - interval '7 days'),
    'tasks_waiting', (SELECT count(*) FROM public.coding_tasks WHERE status = 'accepted' AND review_status = 'unreviewed'),
    'disputes_open', (SELECT count(*) FROM public.case_quality WHERE status = 'disputed')
  );
$$;
REVOKE ALL ON FUNCTION public.get_review_weekly_report() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_review_weekly_report() TO service_role;

-- One report per run: a retried or doubled cron call within 12 hours sends nothing.
CREATE OR REPLACE FUNCTION public.claim_review_weekly_report()
RETURNS BOOLEAN
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH c AS (
    UPDATE public.review_report_state
    SET last_sent_at = now()
    WHERE id = 'primary' AND (last_sent_at IS NULL OR last_sent_at < now() - interval '12 hours')
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM c);
$$;
REVOKE ALL ON FUNCTION public.claim_review_weekly_report() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_review_weekly_report() TO service_role;

-- Schedules (or reschedules) the weekly report for this environment, e.g.
--   SELECT public.schedule_review_weekly_report('https://<ref>.supabase.co/functions/v1/prompt-push');
-- Sunday 03:13 UTC = 09:13 in Dhaka, the start of the working week.
CREATE OR REPLACE FUNCTION public.schedule_review_weekly_report(p_function_url TEXT)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_job BIGINT;
BEGIN
  IF p_function_url IS NULL OR p_function_url !~ '^https://[A-Za-z0-9.-]+/functions/v1/prompt-push$' THEN
    RAISE EXCEPTION 'invalid_function_url' USING ERRCODE = '22023';
  END IF;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'review-weekly-report';
  SELECT cron.schedule(
    'review-weekly-report',
    '13 3 * * 0',
    format(
      $job$SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-dispatch-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'prompt_push_dispatch_secret')
        ),
        body := '{"action":"review_report"}'::jsonb,
        timeout_milliseconds := 25000
      );$job$,
      p_function_url || '?action=review_report'
    )
  ) INTO v_job;
  RETURN v_job;
END;
$$;
REVOKE ALL ON FUNCTION public.schedule_review_weekly_report(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schedule_review_weekly_report(TEXT) TO service_role;
