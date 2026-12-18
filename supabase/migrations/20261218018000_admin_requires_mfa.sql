-- Admin powers need two-step sign-in. private.is_current_user_admin() backs every
-- admin policy (60) and admin function (23); it now also requires the session to
-- be verified with a second factor (JWT claim aal = 'aal2'). An admin who signed
-- in with a password only is treated as a contributor until they enter the code
-- from their authenticator app; the website asks for it (or for setup) at sign-in.
-- CLI and API keys do not go through this function: creating an admin key needs
-- an aal2 session (corpus-upload caller_auth.ts), and keys expire after 90 days.
--
-- Lost authenticator: the project owner deletes the factor in the Supabase
-- dashboard (Authentication -> Users -> the user -> MFA factors), and the admin
-- sets up a new one at the next sign-in.
CREATE OR REPLACE FUNCTION private.is_current_user_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((SELECT auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    AND EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE id = (SELECT auth.uid())
        AND (
          lower(trim(role)) = 'admin'
          OR is_ceo = true
          OR lower(trim(position_title)) IN ('ceo', 'chief executive officer', 'interim ceo', 'chairman')
        )
    );
$$;
