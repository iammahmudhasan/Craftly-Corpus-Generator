-- One account per mailbox (docs/decisions/0022). Supabase refuses the same address twice, but Gmail
-- delivers r.ahim@gmail.com, rahim+2@gmail.com and rahim@googlemail.com to one mailbox.
SET lock_timeout = '3s';

CREATE OR REPLACE FUNCTION private.email_key(p_email TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE WHEN split_part(e, '@', 2) IN ('gmail.com', 'googlemail.com')
    THEN replace(split_part(split_part(e, '@', 1), '+', 1), '.', '') || '@gmail.com' ELSE e END
  FROM (SELECT lower(trim(COALESCE(p_email, ''))) AS e) x;
$$;
REVOKE ALL ON FUNCTION private.email_key(TEXT) FROM PUBLIC, anon, authenticated;

-- account-signup asks first, so it can answer in words.
CREATE OR REPLACE FUNCTION public.signup_email_taken(p_email TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM auth.users u WHERE private.email_key(u.email) = private.email_key(p_email));
$$;
REVOKE ALL ON FUNCTION public.signup_email_taken(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.signup_email_taken(TEXT) TO service_role;

-- And the database refuses, whatever way a self-service account is made, also two at the same moment.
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
      IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id <> NEW.id AND private.email_key(u.email) = private.email_key(NEW.email)) THEN
        RAISE EXCEPTION 'This mailbox already has an account' USING ERRCODE = '23505';
      END IF;
    END IF;
    NEW.banned_until := TIMESTAMPTZ '2999-01-01 00:00:00+00';
  END IF;
  RETURN NEW;
END;
$$;
