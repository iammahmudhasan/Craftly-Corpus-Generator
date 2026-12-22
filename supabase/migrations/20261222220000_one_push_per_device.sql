-- One push registration per browser. A device had several: one for the old site address, and pairs
-- made in the same second when two parts of the page registered at once. Each one rang.
SET lock_timeout = '3s';

ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS device_id UUID;

DROP FUNCTION IF EXISTS public.upsert_push_subscription(TEXT, TEXT, TEXT, TEXT);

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
  IF p_endpoint IS NULL OR p_endpoint !~ '^https://' OR length(p_endpoint) > 2048 THEN
    RAISE EXCEPTION 'invalid_push_endpoint' USING ERRCODE = '22023';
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
