-- One account per person (docs/decisions/0064): a name that already has an account cannot open another
-- one with a new email. And a person who cannot sign in is told why: waiting, turned down or closed.
SET lock_timeout = '3s';

-- "Md. Karim  Uddin", "MD Karim Uddin" and "md karim-uddin" are one name. Only spaces and signs are left
-- out, so the vowel signs of a Bangla name stay.
CREATE OR REPLACE FUNCTION private.name_key(p_name TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT regexp_replace(lower(normalize(COALESCE(p_name, ''), NFKC)), '[\s.,;:_''"`’‘()\[\]/\\-]+', '', 'g');
$$;
REVOKE ALL ON FUNCTION private.name_key(TEXT) FROM PUBLIC, anon, authenticated;

-- Somebody has this name: a member, a request (also one turned down), or a person removed for good.
-- A removed account that may apply again does not count.
CREATE OR REPLACE FUNCTION private.name_taken(p_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.name_key(p_name) <> '' AND EXISTS (
    SELECT 1 FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    LEFT JOIN public.signup_requests r ON r.user_id = u.id
    LEFT JOIN public.org_members m ON m.user_id = u.id
    WHERE (m.dismissed_at IS NULL OR NOT m.may_reapply)
      AND private.name_key(p_name) IN (private.name_key(p.full_name), private.name_key(r.full_name)));
$$;
REVOKE ALL ON FUNCTION private.name_taken(TEXT) FROM PUBLIC, anon, authenticated;

-- Why a mailbox can or cannot sign in: 'open', 'waiting', 'rejected', 'closed' (removed),
-- 'reapply' (removed, may apply again) or 'none'.
CREATE OR REPLACE FUNCTION public.signup_state(p_email TEXT)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE WHEN private.email_blocked(p_email) THEN 'closed' ELSE COALESCE((
    SELECT CASE WHEN m.dismissed_at IS NOT NULL AND m.may_reapply THEN 'reapply'
                WHEN m.dismissed_at IS NOT NULL THEN 'closed'
                WHEN u.banned_until IS NULL OR u.banned_until <= now() THEN 'open'
                WHEN r.status = 'rejected' THEN 'rejected'
                WHEN r.status = 'pending' THEN 'waiting'
                ELSE 'closed' END
    FROM auth.users u
    LEFT JOIN public.org_members m ON m.user_id = u.id
    LEFT JOIN public.signup_requests r ON r.user_id = u.id
    WHERE private.email_key(u.email) = private.email_key(p_email)
    ORDER BY (m.dismissed_at IS NULL) DESC, u.created_at DESC LIMIT 1), 'none') END;
$$;
REVOKE ALL ON FUNCTION public.signup_state(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.signup_state(TEXT) TO service_role;

-- account-signup asks this before it makes an account: the answers of claim_signup_email, or 'name'.
-- The name is looked at first, because claim_signup_email takes the address off a removed account.
CREATE OR REPLACE FUNCTION public.claim_signup(p_email TEXT, p_name TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF private.name_taken(p_name) AND public.signup_state(p_email) IN ('none', 'reapply') THEN
    RETURN 'name';
  END IF;
  RETURN public.claim_signup_email(p_email);
END;
$$;
REVOKE ALL ON FUNCTION public.claim_signup(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_signup(TEXT, TEXT) TO service_role;

-- The database refuses too, whatever way an account is made, and when two requests come at once.
CREATE OR REPLACE FUNCTION public.hold_new_signup()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_name TEXT := private.name_key(NEW.raw_user_meta_data->>'full_name');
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
    IF v_name <> '' THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('signup-name:' || v_name, 0));
      IF private.name_taken(v_name) THEN
        RAISE EXCEPTION 'This name already has an account' USING ERRCODE = '23505';
      END IF;
    END IF;
    NEW.banned_until := TIMESTAMPTZ '2999-01-01 00:00:00+00';
  END IF;
  RETURN NEW;
END;
$$;
