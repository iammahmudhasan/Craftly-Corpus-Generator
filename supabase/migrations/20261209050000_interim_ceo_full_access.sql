-- ============================================================================
-- 15. Interim CEO Role Recognition, Full Control RLS & Mahmud Hasan Promotion
-- ============================================================================

-- Recognize 'ceo', 'chief executive officer', and 'interim ceo' as CEO across RLS
CREATE OR REPLACE FUNCTION private.is_current_user_ceo()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = (select auth.uid())
      AND (
        is_ceo = true
        OR lower(trim(position_title)) IN ('ceo', 'chief executive officer', 'interim ceo')
      )
  );
$$;

-- Guarantee CEO / Interim CEO automatically holds full admin/control permissions everywhere
CREATE OR REPLACE FUNCTION private.is_current_user_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = (select auth.uid())
      AND (
        lower(trim(role)) = 'admin'
        OR is_ceo = true
        OR lower(trim(position_title)) IN ('ceo', 'chief executive officer', 'interim ceo')
      )
  );
$$;

REVOKE ALL ON FUNCTION private.is_current_user_ceo() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_current_user_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_current_user_ceo() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_current_user_admin() TO authenticated, service_role;

-- Promote Mahmud Hasan to Interim CEO with full administrative and CEO control
UPDATE public.profiles
SET
  role = 'admin',
  department = 'operations',
  position_title = 'Interim CEO',
  is_ceo = true,
  updated_at = now()
WHERE lower(trim(email)) = 'iammahmudhasanofficial@gmail.com'
   OR id = '417bebd0-cdbd-4ef5-8ee5-3160ffdc5f12'::uuid;
