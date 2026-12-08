-- ============================================================================
-- Fix infinite recursion on public.profiles UPDATE RLS policy
-- ============================================================================
-- Previous WITH CHECK queried `public.profiles` directly, triggering RLS
-- infinite recursion on any profile UPDATE (display name or avatar_url).
-- Reading the caller's current role via a non-exposed SECURITY DEFINER helper in
-- `private` preserves strict self-service role immutability without recursion.

CREATE OR REPLACE FUNCTION private.current_user_profile_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT role
  FROM public.profiles
  WHERE id = (select auth.uid());
$$;

REVOKE ALL ON FUNCTION private.current_user_profile_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.current_user_profile_role() TO authenticated, service_role;

ALTER POLICY "Users update own non-role profile or admins update any"
  ON public.profiles
  WITH CHECK (
    (select private.is_current_user_admin())
    OR (
      (select auth.uid()) = id
      AND role = (select private.current_user_profile_role())
    )
  );
