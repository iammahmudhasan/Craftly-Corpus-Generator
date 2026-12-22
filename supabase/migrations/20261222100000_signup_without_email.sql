-- Sign-up no longer depends on an email being sent (docs/decisions/0022): the account waits for an
-- admin, several can be approved at once, and whether the email is really the member's is kept
-- apart from the approval. Safe to run twice.
SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.member_verified_emails (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  verified_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.member_verified_emails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.member_verified_emails FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.member_verified_emails TO service_role;

-- Members from before the approval step confirmed through the emailed link.
INSERT INTO public.member_verified_emails (user_id, email, verified_at)
SELECT u.id, lower(u.email), u.email_confirmed_at FROM auth.users u
WHERE u.email IS NOT NULL AND u.email_confirmed_at > u.confirmation_sent_at + interval '3 seconds'
  AND NOT EXISTS (SELECT 1 FROM public.signup_requests r WHERE r.user_id = u.id)
ON CONFLICT (user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.list_signup_requests()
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
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'user_id', r.user_id,
      'email', r.email,
      'full_name', r.full_name,
      'requested_at', r.requested_at,
      'status', r.status,
      'decided_at', r.decided_at,
      'email_verified', EXISTS (
        SELECT 1 FROM public.member_verified_emails v WHERE v.user_id = u.id AND v.email = lower(u.email)
      )
    ) ORDER BY (r.status = 'pending') DESC, r.requested_at DESC)
    FROM public.signup_requests r
    LEFT JOIN auth.users u ON u.id = r.user_id
    WHERE r.status = 'pending' OR r.decided_at > now() - interval '30 days'
  ), '[]'::JSONB);
END;
$$;

-- Several at once. Only requests still waiting are decided, so a list that is a few minutes old
-- cannot turn another admin's decision around.
CREATE OR REPLACE FUNCTION public.decide_signup_requests(p_user_ids UUID[], p_decision TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id UUID;
  v_count INTEGER := 0;
BEGIN
  IF NOT (SELECT private.is_current_user_admin()) THEN
    RAISE EXCEPTION 'Only admins can review sign-ups' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(cardinality(p_user_ids), 0) > 200 THEN
    RAISE EXCEPTION 'At most 200 sign-ups at once' USING ERRCODE = '22023';
  END IF;
  FOR v_id IN
    SELECT r.user_id FROM public.signup_requests r
    WHERE r.user_id = ANY (p_user_ids) AND r.status = 'pending'
    ORDER BY r.user_id FOR UPDATE
  LOOP
    PERFORM public.decide_signup_request(v_id, p_decision);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.decide_signup_requests(UUID[], TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_signup_requests(UUID[], TEXT) TO authenticated;
