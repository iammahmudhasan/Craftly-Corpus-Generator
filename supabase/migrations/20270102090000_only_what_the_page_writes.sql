-- What the website never writes, a signed-in browser may not write either (docs/decisions/0077).
-- An admin's browser could change a row of cli_api_keys by itself: put the hash of a new key into an old row, switch
-- it on and move its date. That made an API key without the code of docs/decisions/0074, and beyond its 90 days.
-- The website does all of this through the edge functions, which ask for the code.
SET lock_timeout = '5s';

DROP POLICY IF EXISTS "Admins can create CLI API keys" ON public.cli_api_keys;
DROP POLICY IF EXISTS "Admins can update CLI API keys" ON public.cli_api_keys;
DROP POLICY IF EXISTS "Admins can delete CLI API keys" ON public.cli_api_keys;
REVOKE INSERT, UPDATE, DELETE ON public.cli_api_keys FROM anon, authenticated;
-- For a later function that changes keys for a signed-in person. Revoking one (is_active) is still free.
DROP TRIGGER IF EXISTS trg_cli_api_keys_fresh_code ON public.cli_api_keys;
CREATE TRIGGER trg_cli_api_keys_fresh_code
  BEFORE INSERT OR UPDATE OF key_hash, scope, created_by, created_at, expires_at ON public.cli_api_keys
  FOR EACH STATEMENT EXECUTE FUNCTION private.require_fresh_code();

-- The page of an upload changes its status and its training status, nothing else.
DROP POLICY IF EXISTS "Admins can delete uploads" ON public.corpus_uploads;
REVOKE INSERT, UPDATE, DELETE ON public.corpus_uploads FROM anon, authenticated;
GRANT UPDATE (status, training_status, training_queued_at, training_queued_by) ON public.corpus_uploads TO authenticated;

-- Written by edge functions and database functions only.
DO $$
DECLARE
  v_policy RECORD;
BEGIN
  FOR v_policy IN
    SELECT p.policyname, p.tablename FROM pg_policies p
    WHERE p.schemaname = 'public' AND p.cmd IN ('INSERT', 'UPDATE', 'DELETE')
      AND p.tablename IN ('audit_reference_archives', 'corpus_coverage_targets')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', v_policy.policyname, v_policy.tablename);
  END LOOP;
END;
$$;
REVOKE INSERT, UPDATE, DELETE ON public.audit_reference_archives, public.corpus_coverage_targets,
  public.department_shift_requests, public.workspace_feedback FROM anon, authenticated;

-- A notification goes to the push service of a browser, not to any address a member writes down: the server calls it.
CREATE OR REPLACE FUNCTION private.is_push_service(p_endpoint TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT COALESCE(p_endpoint ~ '^https://([a-z0-9-]+\.)+(googleapis\.com|google\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)(:443)?/[^[:space:]]*$'
    AND length(p_endpoint) <= 2048, false)
$$;
REVOKE ALL ON FUNCTION private.is_push_service(TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.upsert_push_subscription(
  p_endpoint TEXT, p_p256dh TEXT, p_auth TEXT, p_user_agent TEXT DEFAULT NULL, p_device_id UUID DEFAULT NULL)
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
  IF NOT private.is_push_service(p_endpoint) THEN
    RAISE EXCEPTION 'This browser uses a notification service that Craftly does not know.' USING ERRCODE = '22023', HINT = 'invalid_push_endpoint';
  END IF;
  IF p_p256dh IS NULL OR p_p256dh !~ '^[A-Za-z0-9_-]{80,100}=*$'
     OR p_auth IS NULL OR p_auth !~ '^[A-Za-z0-9_-]{16,32}=*$' THEN
    RAISE EXCEPTION 'invalid_push_keys' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, device_id)
  VALUES (v_uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300), p_device_id)
  ON CONFLICT (endpoint) DO UPDATE
    SET user_id = v_uid,
        p256dh = EXCLUDED.p256dh,
        auth = EXCLUDED.auth,
        user_agent = EXCLUDED.user_agent,
        device_id = COALESCE(EXCLUDED.device_id, public.push_subscriptions.device_id),
        failure_count = 0,
        last_error = NULL,
        updated_at = now()
  RETURNING id INTO v_id;

  -- This browser's earlier registrations, and those of the same kind of browser from before devices
  -- had an id. Another computer caught by the second rule registers again on its next visit.
  IF p_device_id IS NOT NULL THEN
    DELETE FROM public.push_subscriptions s
    WHERE s.user_id = v_uid AND s.id <> v_id
      AND (s.device_id = p_device_id OR (s.device_id IS NULL AND s.user_agent = left(p_user_agent, 300)));
  END IF;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.upsert_push_subscription(TEXT, TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_push_subscription(TEXT, TEXT, TEXT, TEXT, UUID) TO authenticated, service_role;
RESET lock_timeout;
