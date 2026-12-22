-- New sign-ups reach the Chairman and the CEOs at once (docs/decisions/0027).
--
-- Requests were recorded, but the notice came up to five minutes later and opened Home, and the
-- requests themselves were on a page of their own that nobody found. Now:
--   * an open page hears of a new request over the live connection. Only the id, the state and
--     the time are readable, and only by those who run the workspace; names and emails still come
--     from list_signup_requests.
--   * signup_waiting(): how many wait, and a marker that changes with every request and decision.
--   * the notice leaves with the request itself; the job, now every minute, sends what is left.
SET lock_timeout = '3s';

GRANT SELECT (user_id, status, requested_at) ON public.signup_requests TO authenticated;
DROP POLICY IF EXISTS "Workspace leads hear of sign-ups" ON public.signup_requests;
CREATE POLICY "Workspace leads hear of sign-ups" ON public.signup_requests
  FOR SELECT TO authenticated USING ((SELECT private.is_current_user_admin()));
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'signup_requests') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.signup_requests;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.signup_waiting()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (SELECT private.is_current_user_admin()) THEN
    RAISE EXCEPTION 'Only admins can review sign-ups' USING ERRCODE = '42501';
  END IF;
  RETURN (
    SELECT jsonb_build_object(
      'count', count(*) FILTER (WHERE r.status = 'pending'),
      'marker', concat_ws('|', count(*), max(r.requested_at), max(r.decided_at))
    )
    FROM public.signup_requests r
  );
END;
$$;
REVOKE ALL ON FUNCTION public.signup_waiting() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.signup_waiting() TO authenticated;

SELECT cron.unschedule('signup-approval-notice') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'signup-approval-notice');
SELECT cron.schedule(
  'signup-approval-notice',
  '* * * * *',
  $job$SELECT net.http_post(
    url := 'https://vtvxsofkpbtreuzprfxg.supabase.co/functions/v1/prompt-push?action=signup_notice',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-dispatch-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'prompt_push_dispatch_secret')
    ),
    body := '{"action":"signup_notice"}'::jsonb,
    timeout_milliseconds := 25000
  ) WHERE EXISTS (SELECT 1 FROM public.signup_requests r WHERE r.status = 'pending' AND r.notified_at IS NULL);$job$
);

-- Runs the job's own command, so its address and secret stay in one place. In a rush only the
-- first request does this; the job sends one notice for the rest.
CREATE OR REPLACE FUNCTION private.notify_new_signup()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_command TEXT;
BEGIN
  IF NEW.status <> 'pending' OR EXISTS (
    SELECT 1 FROM public.signup_requests r
    WHERE r.user_id <> NEW.user_id AND r.requested_at > now() - interval '1 minute'
  ) THEN
    RETURN NULL;
  END IF;
  BEGIN
    SELECT j.command INTO v_command FROM cron.job j WHERE j.jobname = 'signup-approval-notice' AND j.active;
    IF v_command IS NOT NULL THEN
      EXECUTE v_command;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL; -- a notice never stops a sign-up; the job sends it
  END;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.notify_new_signup() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_signup_requests_notify ON public.signup_requests;
CREATE TRIGGER trg_signup_requests_notify
  AFTER INSERT ON public.signup_requests
  FOR EACH ROW EXECUTE FUNCTION private.notify_new_signup();

-- Notices already in the inbox open the requests too.
UPDATE public.user_notifications SET url = '/#people' WHERE kind = 'signup' AND url = '/';
