-- Removing somebody has two ways (docs/decisions/0033): they may apply again with the same email, or
-- that email can never apply again. Their work stays in both. An account keeps its email until the
-- same mailbox really applies again; only then is the address taken off the removed account.
SET lock_timeout = '3s';

ALTER TABLE public.org_members
  ADD COLUMN IF NOT EXISTS may_reapply BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS former_email TEXT;
ALTER TABLE public.org_events DROP CONSTRAINT IF EXISTS org_events_action_check;
ALTER TABLE public.org_events ADD CONSTRAINT org_events_action_check
  CHECK (action IN ('placed', 'removed', 'dismissed', 'reinstated', 'email_open', 'email_blocked'));

-- Gives a removed account another address, or its own back. Its sign-in stays blocked by the dismissal.
CREATE OR REPLACE FUNCTION private.set_account_email(p_user UUID, p_email TEXT)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE auth.users SET email = lower(p_email), updated_at = now() WHERE id = p_user;
  UPDATE auth.identities SET identity_data = jsonb_set(identity_data, '{email}', to_jsonb(lower(p_email))), updated_at = now()
  WHERE user_id = p_user AND provider = 'email';
$$;
REVOKE ALL ON FUNCTION private.set_account_email(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- A removal for good, also when the address has already left the account.
CREATE OR REPLACE FUNCTION private.email_blocked(p_email TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.org_members m
                 WHERE m.dismissed_at IS NOT NULL AND NOT m.may_reapply AND m.former_email IS NOT NULL
                   AND private.email_key(m.former_email) = private.email_key(p_email));
$$;
REVOKE ALL ON FUNCTION private.email_blocked(TEXT) FROM PUBLIC, anon, authenticated;

-- account-signup asks this before it makes an account: 'free', 'used' (an account or a request exists)
-- or 'closed' (removed for good, or turned down). A removed account that may apply again gives its address up here.
CREATE OR REPLACE FUNCTION public.claim_signup_email(p_email TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_key TEXT := private.email_key(p_email);
  v_states TEXT[];
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('signup:' || v_key, 0));
  IF private.email_blocked(p_email) THEN
    RETURN 'closed';
  END IF;
  SELECT array_agg(DISTINCT CASE
           WHEN m.dismissed_at IS NOT NULL AND m.may_reapply THEN 'free'
           WHEN m.dismissed_at IS NOT NULL OR r.status = 'rejected' THEN 'closed'
           ELSE 'used' END) INTO v_states
  FROM auth.users u
  LEFT JOIN public.org_members m ON m.user_id = u.id
  LEFT JOIN public.signup_requests r ON r.user_id = u.id
  WHERE private.email_key(u.email) = v_key;
  IF 'used' = ANY (v_states) THEN
    RETURN 'used';
  ELSIF 'closed' = ANY (v_states) THEN
    RETURN 'closed';
  END IF;
  UPDATE public.org_members m SET former_email = u.email, updated_at = now()
  FROM auth.users u WHERE u.id = m.user_id AND private.email_key(u.email) = v_key;
  PERFORM private.set_account_email(u.id, 'removed-' || u.id || '@craftly.invalid')
  FROM auth.users u WHERE private.email_key(u.email) = v_key;
  RETURN 'free';
END;
$$;
REVOKE ALL ON FUNCTION public.claim_signup_email(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_signup_email(TEXT) TO service_role;

-- The database refuses too, whatever way an account is made.
CREATE OR REPLACE FUNCTION public.hold_new_signup()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.email_confirmed_at IS NULL
     AND NOT COALESCE(NEW.is_anonymous, false)
     AND NOT COALESCE(NEW.is_sso_user, false) THEN
    IF NEW.email IS NOT NULL THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('signup:' || private.email_key(NEW.email), 0));
      IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id <> NEW.id AND private.email_key(u.email) = private.email_key(NEW.email))
         OR private.email_blocked(NEW.email) THEN
        RAISE EXCEPTION 'This mailbox cannot open a new account' USING ERRCODE = '23505';
      END IF;
    END IF;
    NEW.banned_until := TIMESTAMPTZ '2999-01-01 00:00:00+00';
  END IF;
  RETURN NEW;
END;
$$;

-- One answer for a mailbox: older removed accounts of the same address follow the last decision.
CREATE OR REPLACE FUNCTION private.set_reapply(p_user UUID, p_allowed BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_key TEXT;
BEGIN
  SELECT private.email_key(COALESCE(m.former_email, u.email)) INTO v_key
  FROM public.org_members m JOIN auth.users u ON u.id = m.user_id WHERE m.user_id = p_user;
  UPDATE public.org_members m SET may_reapply = p_allowed, updated_at = now()
  WHERE m.user_id = p_user OR (m.dismissed_at IS NOT NULL AND m.former_email IS NOT NULL AND private.email_key(m.former_email) = v_key);
  INSERT INTO public.org_events (member_id, actor_id, action)
  VALUES (p_user, auth.uid(), CASE WHEN p_allowed THEN 'email_open' ELSE 'email_blocked' END);
END;
$$;
REVOKE ALL ON FUNCTION private.set_reapply(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;

DROP FUNCTION IF EXISTS public.dismiss_member(UUID, TEXT);
CREATE OR REPLACE FUNCTION public.dismiss_member(p_user_id UUID, p_reason TEXT, p_may_reapply BOOLEAN DEFAULT false)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.org_members;
BEGIN
  v_row := private.org_begin_change(p_user_id);
  IF char_length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'Write the reason' USING ERRCODE = '22023';
  END IF;
  IF v_row.dismissed_at IS NOT NULL THEN
    RETURN;
  END IF;
  UPDATE public.org_members
  SET position_key = NULL, branch = NULL, interim = false, single_seat = false, dismissed_at = now(), updated_at = now()
  WHERE user_id = p_user_id;
  UPDATE public.profiles SET position_title = 'Member', role = 'contributor', is_ceo = false WHERE id = p_user_id;
  UPDATE public.cli_api_keys SET is_active = false WHERE created_by = p_user_id AND is_active;
  UPDATE auth.users SET banned_until = TIMESTAMPTZ '2999-01-01 00:00:00+00', updated_at = now() WHERE id = p_user_id;
  DELETE FROM auth.sessions WHERE user_id = p_user_id;
  INSERT INTO public.org_events (member_id, actor_id, action, detail) VALUES (p_user_id, auth.uid(), 'dismissed', left(trim(p_reason), 500));
  PERFORM private.set_reapply(p_user_id, COALESCE(p_may_reapply, false));
END;
$$;
REVOKE ALL ON FUNCTION public.dismiss_member(UUID, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dismiss_member(UUID, TEXT, BOOLEAN) TO authenticated;

-- The choice can be changed afterwards.
CREATE OR REPLACE FUNCTION public.set_member_reapply(p_user_id UUID, p_allowed BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.org_members;
BEGIN
  v_row := private.org_begin_change(p_user_id);
  IF v_row.dismissed_at IS NULL THEN
    RAISE EXCEPTION 'This person has not been removed' USING ERRCODE = '22023';
  END IF;
  IF v_row.may_reapply IS DISTINCT FROM COALESCE(p_allowed, false) THEN
    PERFORM private.set_reapply(p_user_id, COALESCE(p_allowed, false));
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.set_member_reapply(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_member_reapply(UUID, BOOLEAN) TO authenticated;

-- Bringing back also returns the address, unless a newer account has it.
CREATE OR REPLACE FUNCTION public.reinstate_member(p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.org_members;
BEGIN
  v_row := private.org_begin_change(p_user_id);
  IF v_row.dismissed_at IS NULL THEN
    RETURN;
  END IF;
  IF v_row.former_email IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('signup:' || private.email_key(v_row.former_email), 0));
    IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id <> p_user_id AND private.email_key(u.email) = private.email_key(v_row.former_email)) THEN
      RAISE EXCEPTION 'This person has already applied again with a new account. Use that account' USING ERRCODE = '23505';
    END IF;
    PERFORM private.set_account_email(p_user_id, v_row.former_email);
  END IF;
  UPDATE public.org_members SET dismissed_at = NULL, may_reapply = false, former_email = NULL, updated_at = now() WHERE user_id = p_user_id;
  UPDATE auth.users SET banned_until = NULL, updated_at = now() WHERE id = p_user_id;
  INSERT INTO public.org_events (member_id, actor_id, action) VALUES (p_user_id, auth.uid(), 'reinstated');
END;
$$;

CREATE OR REPLACE FUNCTION public.org_person(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can open the people database' USING ERRCODE = '42501';
  END IF;
  RETURN (
    SELECT jsonb_build_object('id', pr.id, 'name', COALESCE(NULLIF(trim(pr.full_name), ''), split_part(COALESCE(pr.email, ''), '@', 1)), 'email', pr.email,
      'avatar_url', pr.avatar_url, 'title', pr.position_title, 'joined_at', pr.created_at, 'position_key', m.position_key, 'branch', m.branch,
      'interim', COALESCE(m.interim, false),
      'status', CASE WHEN m.dismissed_at IS NOT NULL THEN 'dismissed' WHEN m.position_key = 'member' THEN 'member' WHEN m.position_key IS NOT NULL THEN 'placed' ELSE 'waiting' END,
      'may_reapply', COALESCE(m.may_reapply, false), 'signed_version', s.version, 'signed_at', s.signed_at, 'legal_name', s.legal_name)
    FROM public.profiles pr
    LEFT JOIN public.org_members m ON m.user_id = pr.id
    LEFT JOIN LATERAL (SELECT c.version, c.signed_at, c.legal_name FROM public.conduct_signatures c WHERE c.user_id = pr.id ORDER BY c.version DESC LIMIT 1) s ON true
    WHERE pr.id = p_user_id
  );
END;
$$;

-- Whoever approves sees that the same mailbox was removed before.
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
      ),
      'removed_before', (
        SELECT max(m.dismissed_at) FROM public.org_members m
        WHERE m.former_email IS NOT NULL AND m.user_id <> r.user_id AND private.email_key(m.former_email) = private.email_key(r.email)
      )
    ) ORDER BY (r.status = 'pending') DESC, r.requested_at DESC)
    FROM (
      (SELECT * FROM public.signup_requests w WHERE w.status = 'pending' ORDER BY w.requested_at LIMIT 1000)
      UNION ALL
      (SELECT * FROM public.signup_requests d WHERE d.status <> 'pending' AND d.decided_at > now() - interval '30 days' ORDER BY d.decided_at DESC LIMIT 200)
    ) r
    LEFT JOIN auth.users u ON u.id = r.user_id
  ), '[]'::JSONB);
END;
$$;
