-- ============================================================================
-- 11. Five Canonical Departments & CEO vs. Assigned-Department Access
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS department TEXT NOT NULL DEFAULT 'operations',
  ADD COLUMN IF NOT EXISTS position_title TEXT NOT NULL DEFAULT 'Contributor',
  ADD COLUMN IF NOT EXISTS is_ceo BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS reports_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'profiles_department_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_department_check
      CHECK (department IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_profiles_department_role
  ON public.profiles (department, role);

CREATE INDEX IF NOT EXISTS idx_profiles_is_ceo
  ON public.profiles (id)
  WHERE is_ceo = true;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (
    id,
    email,
    full_name,
    avatar_url,
    role,
    department,
    position_title,
    is_ceo
  )
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''), split_part(NEW.email, '@', 1)),
    NULLIF(trim(NEW.raw_user_meta_data->>'avatar_url'), ''),
    'contributor',
    'operations',
    'Contributor',
    false
  )
  ON CONFLICT (id) DO UPDATE
  SET
    email = COALESCE(EXCLUDED.email, public.profiles.email),
    full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name),
    avatar_url = COALESCE(NULLIF(trim(public.profiles.avatar_url), ''), NULLIF(trim(EXCLUDED.avatar_url), '')),
    role = public.profiles.role,
    department = public.profiles.department,
    position_title = public.profiles.position_title,
    is_ceo = public.profiles.is_ceo,
    updated_at = now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO service_role;

-- Non-exposed SECURITY DEFINER helpers for CEO & assigned-department RLS checks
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
        OR lower(trim(position_title)) IN ('ceo', 'chief executive officer')
      )
  );
$$;

CREATE OR REPLACE FUNCTION private.current_user_department()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT department
      FROM public.profiles
      WHERE id = (select auth.uid())
    ),
    'operations'
  );
$$;

CREATE OR REPLACE FUNCTION private.current_user_position_title()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT position_title
      FROM public.profiles
      WHERE id = (select auth.uid())
    ),
    'Contributor'
  );
$$;

CREATE OR REPLACE FUNCTION private.current_user_is_ceo()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT is_ceo
      FROM public.profiles
      WHERE id = (select auth.uid())
    ),
    false
  );
$$;

CREATE OR REPLACE FUNCTION private.current_user_reports_to()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT reports_to
  FROM public.profiles
  WHERE id = (select auth.uid());
$$;

CREATE OR REPLACE FUNCTION private.target_profile_is_ceo(target_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT is_ceo
      FROM public.profiles
      WHERE id = target_id
    ),
    false
  );
$$;

REVOKE ALL ON FUNCTION private.is_current_user_ceo() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.current_user_department() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.current_user_position_title() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.current_user_is_ceo() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.current_user_reports_to() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.target_profile_is_ceo(UUID) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION private.is_current_user_ceo() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.current_user_department() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.current_user_position_title() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.current_user_is_ceo() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.current_user_reports_to() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.target_profile_is_ceo(UUID) TO authenticated, service_role;

-- Harden profile UPDATE policy so non-CEO users cannot self-escalate department, position, or CEO status
DROP POLICY IF EXISTS "Users update own non-role profile or admins update any" ON public.profiles;
CREATE POLICY "Users update own non-role profile or admins update any"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (
    (select auth.uid()) = id
    OR (select private.is_current_user_ceo())
    OR (select private.is_current_user_admin())
  )
  WITH CHECK (
    (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND is_ceo = (select private.target_profile_is_ceo(id))
    )
    OR (
      (select auth.uid()) = id
      AND role = (select private.current_user_profile_role())
      AND department = (select private.current_user_department())
      AND position_title = (select private.current_user_position_title())
      AND is_ceo = (select private.current_user_is_ceo())
      AND reports_to IS NOT DISTINCT FROM (select private.current_user_reports_to())
    )
  );

-- Five Canonical Departments Table
CREATE TABLE IF NOT EXISTS public.departments (
  id TEXT PRIMARY KEY CHECK (
    id IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations')
  ),
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  lead_title TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.departments (id, name, description, lead_title, sort_order)
VALUES
  ('operations', 'Operations', 'Delivery execution, corpus training workflows, and operational cadence.', 'Chief Operational Officer', 1),
  ('marketing', 'Marketing', 'Campaign planning, audience growth, and acquisition experiments.', 'Head of Marketing', 2),
  ('human_resources', 'Human Resources', 'Hiring pipelines, onboarding playbooks, and contributor readiness.', 'Head of People & HR', 3),
  ('finance', 'Finance', 'Operating budgets, vendor approvals, and contributor payouts.', 'Head of Finance', 4),
  ('public_relations', 'Public Relations', 'Press announcements, brand partnerships, and external communications.', 'Head of Public Relations', 5)
ON CONFLICT (id) DO UPDATE
SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  lead_title = EXCLUDED.lead_title,
  sort_order = EXCLUDED.sort_order;

ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.departments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.departments TO authenticated;
GRANT ALL ON TABLE public.departments TO service_role;

DROP POLICY IF EXISTS "CEO reads all departments or member reads assigned department" ON public.departments;
CREATE POLICY "CEO reads all departments or member reads assigned department"
  ON public.departments
  FOR SELECT
  TO authenticated
  USING (
    (select private.is_current_user_ceo())
    OR id = (select private.current_user_department())
  );

-- Department Resources Table (Projects, Applicants, Playbook, Blockers)
CREATE TABLE IF NOT EXISTS public.department_resources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id TEXT NOT NULL REFERENCES public.departments(id) ON DELETE CASCADE,
  resource_type TEXT NOT NULL CHECK (resource_type IN ('projects', 'applicants', 'playbook', 'blockers')),
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  owner_name TEXT,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_department_resources_dept_type
  ON public.department_resources (department_id, resource_type, created_at DESC);

ALTER TABLE public.department_resources ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.department_resources FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.department_resources TO authenticated;
GRANT ALL ON TABLE public.department_resources TO service_role;

DROP POLICY IF EXISTS "CEO reads all department resources or scoped member reads assigned" ON public.department_resources;
CREATE POLICY "CEO reads all department resources or scoped member reads assigned"
  ON public.department_resources
  FOR SELECT
  TO authenticated
  USING (
    (select private.is_current_user_ceo())
    OR (
      department_id = (select private.current_user_department())
      AND (
        resource_type <> 'applicants'
        OR (select private.is_current_user_admin())
      )
    )
  );

DROP POLICY IF EXISTS "CEO or department admins manage department resources" ON public.department_resources;
CREATE POLICY "CEO or department admins manage department resources"
  ON public.department_resources
  FOR ALL
  TO authenticated
  USING (
    (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND department_id = (select private.current_user_department())
    )
  )
  WITH CHECK (
    (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND department_id = (select private.current_user_department())
    )
  );

-- Scoped Department Roster RPC (server-side CEO vs assigned-department enforcement)
CREATE OR REPLACE FUNCTION public.get_department_members(target_department TEXT DEFAULT NULL)
RETURNS TABLE (
  id UUID,
  full_name TEXT,
  email TEXT,
  avatar_url TEXT,
  role TEXT,
  department TEXT,
  position_title TEXT,
  is_ceo BOOLEAN,
  reports_to UUID,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (select auth.uid());
  v_is_ceo BOOLEAN := (select private.is_current_user_ceo());
  v_is_admin BOOLEAN := (select private.is_current_user_admin());
  v_assigned_dept TEXT := (select private.current_user_department());
  v_effective_dept TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF v_is_ceo THEN
    v_effective_dept := COALESCE(NULLIF(lower(trim(target_department)), ''), v_assigned_dept);
  ELSE
    v_effective_dept := v_assigned_dept;
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.full_name,
    CASE WHEN v_is_ceo OR v_is_admin OR p.id = v_uid THEN p.email ELSE NULL END AS email,
    p.avatar_url,
    p.role,
    p.department,
    p.position_title,
    p.is_ceo,
    p.reports_to,
    p.created_at
  FROM public.profiles p
  WHERE p.department = v_effective_dept
  ORDER BY p.is_ceo DESC, (p.role = 'admin') DESC, p.created_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_department_members(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_department_members(TEXT) TO authenticated, service_role;
