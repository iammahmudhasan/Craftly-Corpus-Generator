-- Web Push for prompt updates.
-- Contributors subscribe their browsers; the prompt-push edge function sends one
-- notification per new prompt version, driven by a pg_cron job (see
-- docs/decisions/0002-prompt-release-and-push.md; the job is scheduled per
-- environment with public.schedule_prompt_push_dispatch()).

CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_cron;

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  topics TEXT[] NOT NULL DEFAULT ARRAY['prompt_updates']::TEXT[],
  failure_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  last_success_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON public.push_subscriptions (user_id);
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.push_subscriptions FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON TABLE public.push_subscriptions TO authenticated;
GRANT ALL ON TABLE public.push_subscriptions TO service_role;

DROP POLICY IF EXISTS push_subscriptions_select_own ON public.push_subscriptions;
CREATE POLICY push_subscriptions_select_own ON public.push_subscriptions
  FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS push_subscriptions_delete_own ON public.push_subscriptions;
CREATE POLICY push_subscriptions_delete_own ON public.push_subscriptions
  FOR DELETE TO authenticated USING (user_id = auth.uid());

-- Saves (or moves to the caller) one browser subscription. A browser endpoint is
-- unique, so a shared computer re-subscribing under another account takes it over.
CREATE OR REPLACE FUNCTION public.upsert_push_subscription(
  p_endpoint TEXT,
  p_p256dh TEXT,
  p_auth TEXT,
  p_user_agent TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '28000';
  END IF;
  IF p_endpoint IS NULL OR p_endpoint !~ '^https://' OR length(p_endpoint) > 2048 THEN
    RAISE EXCEPTION 'invalid_push_endpoint' USING ERRCODE = '22023';
  END IF;
  IF p_p256dh IS NULL OR p_p256dh !~ '^[A-Za-z0-9_-]{80,100}=*$'
     OR p_auth IS NULL OR p_auth !~ '^[A-Za-z0-9_-]{16,32}=*$' THEN
    RAISE EXCEPTION 'invalid_push_keys' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  VALUES (v_uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  ON CONFLICT (endpoint) DO UPDATE
    SET user_id = v_uid,
        p256dh = EXCLUDED.p256dh,
        auth = EXCLUDED.auth,
        user_agent = EXCLUDED.user_agent,
        failure_count = 0,
        last_error = NULL,
        updated_at = now()
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.upsert_push_subscription(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_push_subscription(TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

-- Dispatcher state: which prompt version was last announced.
CREATE TABLE IF NOT EXISTS public.prompt_release_state (
  id TEXT PRIMARY KEY DEFAULT 'primary' CHECK (id = 'primary'),
  last_seen_hash TEXT,
  last_seen_at TIMESTAMPTZ,
  last_notified_hash TEXT,
  last_notified_at TIMESTAMPTZ,
  last_checked_at TIMESTAMPTZ,
  last_result JSONB
);
ALTER TABLE public.prompt_release_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.prompt_release_state FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.prompt_release_state TO service_role;
INSERT INTO public.prompt_release_state (id) VALUES ('primary') ON CONFLICT (id) DO NOTHING;

-- Atomically claims the right to announce p_hash, so overlapping runs never double-send.
CREATE OR REPLACE FUNCTION public.claim_prompt_release_notification(p_hash TEXT)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH claimed AS (
    UPDATE public.prompt_release_state
    SET last_notified_hash = p_hash, last_notified_at = now()
    WHERE id = 'primary' AND last_notified_hash IS DISTINCT FROM p_hash
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM claimed);
$$;
REVOKE ALL ON FUNCTION public.claim_prompt_release_notification(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_prompt_release_notification(TEXT) TO service_role;

-- Shared secret between the cron job and the edge function, kept in Vault.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'prompt_push_dispatch_secret') THEN
    PERFORM vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'prompt_push_dispatch_secret');
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_prompt_push_dispatch_secret(p_secret TEXT)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_secret IS NOT NULL AND length(p_secret) >= 32 AND EXISTS (
    SELECT 1 FROM vault.decrypted_secrets
    WHERE name = 'prompt_push_dispatch_secret' AND decrypted_secret = p_secret
  );
$$;
REVOKE ALL ON FUNCTION public.verify_prompt_push_dispatch_secret(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_prompt_push_dispatch_secret(TEXT) TO service_role;

-- Schedules (or reschedules) the dispatcher every 5 minutes for this environment.
-- Run once per environment with that environment's function URL, e.g.
--   SELECT public.schedule_prompt_push_dispatch('https://<ref>.supabase.co/functions/v1/prompt-push');
CREATE OR REPLACE FUNCTION public.schedule_prompt_push_dispatch(p_function_url TEXT)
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
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'prompt-push-dispatch';
  SELECT cron.schedule(
    'prompt-push-dispatch',
    '*/5 * * * *',
    format(
      $job$SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-dispatch-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'prompt_push_dispatch_secret')
        ),
        body := '{"action":"dispatch"}'::jsonb,
        timeout_milliseconds := 25000
      );$job$,
      p_function_url || '?action=dispatch'
    )
  ) INTO v_job;
  RETURN v_job;
END;
$$;
REVOKE ALL ON FUNCTION public.schedule_prompt_push_dispatch(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schedule_prompt_push_dispatch(TEXT) TO service_role;
