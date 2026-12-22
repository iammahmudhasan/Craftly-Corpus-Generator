-- Company structure (docs/decisions/0025): every member joins without a position; the Chairman and
-- the CEOs place people, move them and dismiss them; the chat units follow from the positions.
-- Men report to men and women to women: a CEO, the chiefs, heads and staff each have a male and a
-- female side. Safe to run twice.
SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.org_positions (
  key TEXT PRIMARY KEY CHECK (key ~ '^[a-z0-9_]{3,80}$'),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 80),
  level TEXT NOT NULL CHECK (level IN ('chairman', 'vice_chairman', 'director', 'ceo', 'chief', 'head', 'staff')),
  department TEXT CHECK (department IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations')),
  team TEXT CHECK (char_length(team) <= 60),
  single_seat BOOLEAN NOT NULL DEFAULT false,
  sort INTEGER NOT NULL DEFAULT 1000,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT org_positions_department_by_level CHECK ((department IS NOT NULL) = (level IN ('chief', 'head', 'staff'))),
  -- These titles carry powers elsewhere (private.is_current_user_ceo), so no other position may use them.
  CONSTRAINT org_positions_reserved_titles CHECK (
    level IN ('chairman', 'ceo') OR lower(trim(title)) NOT IN ('ceo', 'chief executive officer', 'interim ceo', 'chairman'))
);

INSERT INTO public.org_positions (key, title, level, department, team, single_seat, sort) VALUES
  ('chairman', 'Chairman', 'chairman', NULL, NULL, true, 10),
  ('vice_chairman', 'Vice Chairman', 'vice_chairman', NULL, NULL, true, 20),
  ('board_director', 'Board Director', 'director', NULL, NULL, false, 30),
  ('ceo', 'CEO', 'ceo', NULL, NULL, true, 40),
  ('operations_chief', 'Chief Operating Officer', 'chief', 'operations', NULL, true, 50),
  ('operations_head', 'Head of Operations', 'head', 'operations', NULL, true, 60),
  ('operations_llm_application_engineer', 'LLM Application Engineer', 'staff', 'operations', 'AI Engineer', false, 70),
  ('operations_ai_agent_engineer', 'AI Agent Engineer', 'staff', 'operations', 'AI Engineer', false, 80),
  ('operations_inference_serving_engineer', 'Inference & Serving Engineer', 'staff', 'operations', 'AI Engineer', false, 90),
  ('operations_ai_evaluation_engineer', 'AI Evaluation Engineer', 'staff', 'operations', 'AI Engineer', false, 100),
  ('operations_pre_training_engineer', 'Pre-training Engineer', 'staff', 'operations', 'ML Engineer', false, 110),
  ('operations_supervised_fine_tuning_engineer', 'Supervised Fine-Tuning Engineer', 'staff', 'operations', 'ML Engineer', false, 120),
  ('operations_rl_engineer', 'RL Engineer', 'staff', 'operations', 'ML Engineer', false, 130),
  ('operations_rl_researcher', 'RL Researcher', 'staff', 'operations', 'ML Engineer', false, 140),
  ('operations_model_optimization_engineer', 'Model Optimization Engineer', 'staff', 'operations', 'ML Engineer', false, 150),
  ('operations_backend_engineer', 'Backend Engineer', 'staff', 'operations', 'Software Engineer', false, 160),
  ('operations_frontend_engineer', 'Frontend Engineer', 'staff', 'operations', 'Software Engineer', false, 170),
  ('operations_desktop_app_engineer', 'Desktop App Engineer', 'staff', 'operations', 'Software Engineer', false, 180),
  ('operations_distributed_systems_engineer', 'Distributed Systems Engineer', 'staff', 'operations', 'Software Engineer', false, 190),
  ('operations_devops_infrastructure_engineer', 'DevOps & Infrastructure Engineer', 'staff', 'operations', 'Software Engineer', false, 200),
  ('operations_security_engineer', 'Security Engineer', 'staff', 'operations', 'Software Engineer', false, 210),
  ('operations_data_engineer', 'Data Engineer', 'staff', 'operations', 'Data Scientist', false, 220),
  ('operations_data_analyst', 'Data Analyst', 'staff', 'operations', 'Data Scientist', false, 230),
  ('operations_bangla_language_data_specialist', 'Bangla Language Data Specialist', 'staff', 'operations', 'Data Scientist', false, 240),
  ('operations_research_scientist', 'Research Scientist', 'staff', 'operations', 'AI Researcher', false, 250),
  ('operations_algorithms_optimization_researcher', 'Algorithms & Optimization Researcher', 'staff', 'operations', 'AI Researcher', false, 260),
  ('operations_benchmark_evaluation_researcher', 'Benchmark & Evaluation Researcher', 'staff', 'operations', 'AI Researcher', false, 270),
  ('operations_distributed_computing_researcher', 'Distributed Computing Researcher', 'staff', 'operations', 'AI Researcher', false, 280),
  ('marketing_chief', 'Chief Marketing Officer', 'chief', 'marketing', NULL, true, 290),
  ('marketing_head', 'Head of Marketing', 'head', 'marketing', NULL, true, 300),
  ('marketing_marketing_strategist', 'Marketing Strategist', 'staff', 'marketing', NULL, false, 310),
  ('marketing_content_writer_copywriter', 'Content Writer & Copywriter', 'staff', 'marketing', NULL, false, 320),
  ('marketing_video_editor_motion_designer', 'Video Editor & Motion Designer', 'staff', 'marketing', NULL, false, 330),
  ('marketing_graphic_brand_designer', 'Graphic & Brand Designer', 'staff', 'marketing', NULL, false, 340),
  ('marketing_social_media_manager', 'Social Media Manager', 'staff', 'marketing', NULL, false, 350),
  ('marketing_community_manager', 'Community Manager', 'staff', 'marketing', NULL, false, 360),
  ('marketing_seo_web_content_specialist', 'SEO & Web Content Specialist', 'staff', 'marketing', NULL, false, 370),
  ('marketing_developer_relations', 'Developer Relations', 'staff', 'marketing', NULL, false, 380),
  ('human_resources_chief', 'Chief Human Resources Officer', 'chief', 'human_resources', NULL, true, 390),
  ('human_resources_head', 'Head of Human Resources', 'head', 'human_resources', NULL, true, 400),
  ('human_resources_talent_acquisition_specialist', 'Talent Acquisition Specialist', 'staff', 'human_resources', NULL, false, 410),
  ('human_resources_onboarding_coordinator', 'Onboarding Coordinator', 'staff', 'human_resources', NULL, false, 420),
  ('human_resources_people_operations_specialist', 'People Operations Specialist', 'staff', 'human_resources', NULL, false, 430),
  ('human_resources_learning_development_coordinator', 'Learning & Development Coordinator', 'staff', 'human_resources', NULL, false, 440),
  ('human_resources_team_engagement_coordinator', 'Team Engagement Coordinator', 'staff', 'human_resources', NULL, false, 450),
  ('human_resources_hr_policy_compliance', 'HR Policy & Compliance', 'staff', 'human_resources', NULL, false, 460),
  ('finance_chief', 'Chief Financial Officer', 'chief', 'finance', NULL, true, 470),
  ('finance_head', 'Head of Finance', 'head', 'finance', NULL, true, 480),
  ('finance_accountant', 'Accountant', 'staff', 'finance', NULL, false, 490),
  ('finance_financial_analyst', 'Financial Analyst', 'staff', 'finance', NULL, false, 500),
  ('finance_budget_planning_analyst', 'Budget & Planning Analyst', 'staff', 'finance', NULL, false, 510),
  ('finance_grants_funding_specialist', 'Grants & Funding Specialist', 'staff', 'finance', NULL, false, 520),
  ('finance_finance_compliance_audit', 'Finance Compliance & Audit', 'staff', 'finance', NULL, false, 530),
  ('public_relations_chief', 'Chief Public Relations Officer', 'chief', 'public_relations', NULL, true, 540),
  ('public_relations_head', 'Head of Public Relations', 'head', 'public_relations', NULL, true, 550),
  ('public_relations_media_relations_specialist', 'Media Relations Specialist', 'staff', 'public_relations', NULL, false, 560),
  ('public_relations_government_relations_partnerships', 'Government Relations & Partnerships', 'staff', 'public_relations', NULL, false, 570),
  ('public_relations_events_exhibitions_coordinator', 'Events & Exhibitions Coordinator', 'staff', 'public_relations', NULL, false, 580),
  ('public_relations_communications_writer', 'Communications Writer', 'staff', 'public_relations', NULL, false, 590),
  ('public_relations_international_relations_coordinator', 'International Relations Coordinator', 'staff', 'public_relations', NULL, false, 600),
  ('public_relations_public_affairs_policy', 'Public Affairs & Policy', 'staff', 'public_relations', NULL, false, 610)
ON CONFLICT (key) DO NOTHING;

-- One row per member who has, or had, a place. No row means: joined, no position yet.
CREATE TABLE IF NOT EXISTS public.org_members (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  position_key TEXT REFERENCES public.org_positions(key),
  branch TEXT CHECK (branch IN ('male', 'female')),
  interim BOOLEAN NOT NULL DEFAULT false,
  single_seat BOOLEAN NOT NULL DEFAULT false,
  -- Was here before positions existed: keeps the old shared room until placed.
  old_room BOOLEAN NOT NULL DEFAULT false,
  dismissed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT org_members_dismissed_has_no_position CHECK (dismissed_at IS NULL OR position_key IS NULL)
);
-- One Chairman, one CEO and one interim CEO per side, one chief and one head per department and side.
CREATE UNIQUE INDEX IF NOT EXISTS idx_org_members_single_seat
  ON public.org_members (position_key, COALESCE(branch, ''), interim) WHERE single_seat AND position_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_org_members_position ON public.org_members (position_key, branch);

CREATE TABLE IF NOT EXISTS public.org_events (
  id BIGSERIAL PRIMARY KEY,
  member_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  actor_id UUID,
  action TEXT NOT NULL CHECK (action IN ('placed', 'removed', 'dismissed', 'reinstated')),
  detail TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_org_events_member ON public.org_events (member_id, created_at DESC);

ALTER TABLE public.org_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.org_positions, public.org_members, public.org_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.org_events_id_seq FROM PUBLIC, anon, authenticated;

-- Everyone who is here today keeps the old room; the Chairman and the interim CEO keep their seats.
INSERT INTO public.org_members (user_id, old_room)
SELECT p.id, true FROM public.profiles p
WHERE NOT EXISTS (SELECT 1 FROM public.org_members)
ON CONFLICT (user_id) DO NOTHING;
UPDATE public.org_members m
SET position_key = CASE WHEN p.position_title = 'Chairman' THEN 'chairman' ELSE 'ceo' END,
    branch = CASE WHEN p.position_title = 'Chairman' THEN NULL ELSE 'male' END,
    interim = p.position_title = 'Interim CEO', single_seat = true
FROM public.profiles p
WHERE p.id = m.user_id AND m.old_room AND m.position_key IS NULL AND p.is_ceo
  AND p.position_title IN ('Chairman', 'Interim CEO')
  AND NOT EXISTS (SELECT 1 FROM public.org_events);

-- "Contributor" is no longer a title: a member without a position is a Member.
ALTER TABLE public.profiles ALTER COLUMN position_title SET DEFAULT 'Member';
UPDATE public.profiles SET position_title = 'Member' WHERE position_title = 'Contributor';

CREATE OR REPLACE FUNCTION private.create_contributor_profile(p_id UUID, p_email TEXT, p_meta JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, avatar_url, role, department, position_title, is_ceo)
  VALUES (
    p_id,
    p_email,
    COALESCE(NULLIF(trim(p_meta->>'full_name'), ''), split_part(p_email, '@', 1)),
    NULLIF(trim(p_meta->>'avatar_url'), ''),
    'contributor',
    'operations',
    'Member',
    false
  )
  ON CONFLICT (id) DO UPDATE
  SET
    email = COALESCE(EXCLUDED.email, public.profiles.email),
    full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name),
    avatar_url = COALESCE(NULLIF(trim(public.profiles.avatar_url), ''), NULLIF(trim(EXCLUDED.avatar_url), '')),
    updated_at = now();
END;
$$;
REVOKE ALL ON FUNCTION private.create_contributor_profile(UUID, TEXT, JSONB) FROM PUBLIC, anon, authenticated;

-- Title, department and role change only through the functions below. An admin could write
-- "Interim CEO" into a profile through the API before, and so give CEO powers away.
CREATE OR REPLACE FUNCTION private.guard_profile_structure()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.role := 'contributor';
    NEW.department := 'operations';
    NEW.position_title := 'Member';
    NEW.is_ceo := false;
    NEW.reports_to := NULL;
  ELSIF (NEW.role, NEW.department, NEW.position_title, NEW.is_ceo, NEW.reports_to)
        IS DISTINCT FROM (OLD.role, OLD.department, OLD.position_title, OLD.is_ceo, OLD.reports_to) THEN
    RAISE EXCEPTION 'Positions are changed on the People page' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER trg_profiles_guard_structure
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION private.guard_profile_structure();

-- The rooms of one member. board: Chairman, Vice Chairman, directors, CEOs. ceo: a side's CEOs and
-- chiefs. dept: a side's chief, head and staff.
CREATE OR REPLACE FUNCTION private.org_unit_keys(p_user UUID)
RETURNS SETOF TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.unit_key
  FROM public.org_members m
  LEFT JOIN public.org_positions p ON p.key = m.position_key
  JOIN public.profiles pr ON pr.id = m.user_id
  CROSS JOIN LATERAL (VALUES
    (CASE WHEN p.level IN ('chairman', 'vice_chairman', 'director', 'ceo') THEN 'org:board' END),
    (CASE WHEN p.level IN ('ceo', 'chief') THEN 'org:ceo:' || m.branch END),
    (CASE WHEN p.level IN ('chief', 'head', 'staff') THEN 'org:dept:' || p.department || ':' || m.branch END),
    (CASE WHEN m.old_room AND (m.position_key IS NULL OR pr.is_ceo) THEN 'unit:executive_operations' END)
  ) AS u(unit_key)
  WHERE m.user_id = p_user AND m.dismissed_at IS NULL AND u.unit_key IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION private.org_unit_keys(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.can_use_chat_unit(p_unit_key TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_unit_key IN (SELECT private.org_unit_keys((SELECT auth.uid())))
    AND private.conduct_signed((SELECT auth.uid()));
$$;
REVOKE ALL ON FUNCTION private.can_use_chat_unit(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_use_chat_unit(TEXT) TO authenticated, service_role;

UPDATE public.unit_chat_messages SET unit_key = 'org:board' WHERE unit_key = 'unit:chairman_wasif';

-- The caller's rooms, top first, each with its people.
CREATE OR REPLACE FUNCTION public.my_chat_units()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH mine AS (
    SELECT k AS unit_key FROM private.org_unit_keys((SELECT auth.uid())) k
    WHERE private.conduct_signed((SELECT auth.uid()))
  ), people AS (
    SELECT u.k AS unit_key, m.user_id, pr.avatar_url,
           COALESCE(NULLIF(trim(pr.full_name), ''), 'Member') AS name, pr.position_title AS title, m.interim,
           CASE p.level WHEN 'chairman' THEN 1 WHEN 'vice_chairman' THEN 2 WHEN 'director' THEN 3 WHEN 'ceo' THEN 4
                        WHEN 'chief' THEN 5 WHEN 'head' THEN 6 WHEN 'staff' THEN 7 ELSE 8 END AS rank
    FROM public.org_members m
    JOIN public.profiles pr ON pr.id = m.user_id
    LEFT JOIN public.org_positions p ON p.key = m.position_key
    CROSS JOIN LATERAL private.org_unit_keys(m.user_id) u(k)
    WHERE u.k IN (SELECT unit_key FROM mine)
  ), units AS (
    SELECT unit_key,
           jsonb_agg(jsonb_build_object('id', user_id, 'name', name, 'title', title, 'avatar_url', avatar_url)
                     ORDER BY rank, interim, name) AS members
    FROM people GROUP BY unit_key
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('unit_key', unit_key, 'members', members)
    ORDER BY CASE WHEN unit_key = 'org:board' THEN 1 WHEN unit_key LIKE 'org:ceo:%' THEN 2 WHEN unit_key LIKE 'org:dept:%' THEN 3 ELSE 4 END), '[]'::JSONB)
  FROM units;
$$;
REVOKE ALL ON FUNCTION public.my_chat_units() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_chat_units() TO authenticated;

-- Every position, and who holds it: the structure page.
CREATE OR REPLACE FUNCTION public.org_chart()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles me WHERE me.id = auth.uid())
     OR EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = auth.uid() AND m.dismissed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Members only' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'can_manage', (SELECT private.is_current_user_ceo()),
    'positions', (SELECT jsonb_agg(jsonb_build_object('key', p.key, 'title', p.title, 'level', p.level,
        'department', p.department, 'team', p.team, 'single_seat', p.single_seat) ORDER BY p.sort, p.title)
      FROM public.org_positions p),
    'people', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', m.user_id, 'name', COALESCE(NULLIF(trim(pr.full_name), ''), 'Member'),
        'avatar_url', pr.avatar_url, 'position_key', m.position_key, 'branch', m.branch, 'interim', m.interim)
        ORDER BY m.interim, pr.full_name), '[]'::JSONB)
      FROM public.org_members m JOIN public.profiles pr ON pr.id = m.user_id WHERE m.position_key IS NOT NULL)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.org_chart() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.org_chart() TO authenticated;

-- The people database: everyone who joined, for the Chairman and the CEOs.
CREATE OR REPLACE FUNCTION public.org_people(p_search TEXT DEFAULT '', p_filter TEXT DEFAULT 'all', p_limit INTEGER DEFAULT 50, p_offset INTEGER DEFAULT 0)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_like TEXT := '%' || replace(replace(replace(left(trim(COALESCE(p_search, '')), 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can open the people database' USING ERRCODE = '42501';
  END IF;
  RETURN (
    WITH everyone AS (
      SELECT pr.id, COALESCE(NULLIF(trim(pr.full_name), ''), split_part(COALESCE(pr.email, ''), '@', 1)) AS name, pr.email, pr.avatar_url,
             pr.position_title AS title, pr.created_at AS joined_at, m.position_key, m.branch, COALESCE(m.interim, false) AS interim, m.dismissed_at,
             CASE WHEN m.dismissed_at IS NOT NULL THEN 'dismissed' WHEN m.position_key IS NOT NULL THEN 'placed' ELSE 'waiting' END AS status,
             s.version AS signed_version, s.signed_at, s.legal_name
      FROM public.profiles pr
      LEFT JOIN public.org_members m ON m.user_id = pr.id
      LEFT JOIN LATERAL (SELECT c.version, c.signed_at, c.legal_name FROM public.conduct_signatures c
                         WHERE c.user_id = pr.id ORDER BY c.version DESC LIMIT 1) s ON true
    ), found AS (
      SELECT * FROM everyone e
      WHERE (COALESCE(p_filter, 'all') = 'all' AND e.status <> 'dismissed' OR e.status = p_filter)
        AND (e.name ILIKE v_like OR e.email ILIKE v_like OR e.title ILIKE v_like OR e.legal_name ILIKE v_like)
    )
    SELECT jsonb_build_object(
      'total', (SELECT count(*) FROM found),
      'counts', (SELECT jsonb_build_object('waiting', count(*) FILTER (WHERE status = 'waiting'), 'placed', count(*) FILTER (WHERE status = 'placed'),
                   'dismissed', count(*) FILTER (WHERE status = 'dismissed'), 'all', count(*) FILTER (WHERE status <> 'dismissed')) FROM everyone),
      'conduct', (SELECT jsonb_build_object('version', v.version, 'title', v.title, 'body', v.body, 'published_at', v.published_at,
                   'signed', (SELECT count(*) FROM everyone e WHERE e.status <> 'dismissed' AND e.signed_version = v.version))
                 FROM public.conduct_versions v ORDER BY v.version DESC LIMIT 1),
      'rows', (SELECT COALESCE(jsonb_agg(to_jsonb(f) ORDER BY f.joined_at DESC, f.id), '[]'::JSONB)
               FROM (SELECT * FROM found ORDER BY joined_at DESC, id
                     LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200) OFFSET GREATEST(COALESCE(p_offset, 0), 0)) f)
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.org_people(TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.org_people(TEXT, TEXT, INTEGER, INTEGER) TO authenticated;

CREATE OR REPLACE FUNCTION public.org_member_history(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can read this' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT COALESCE(jsonb_agg(to_jsonb(h)), '[]'::JSONB) FROM (
    SELECT e.id, e.action, e.detail, e.created_at, a.full_name AS actor
    FROM public.org_events e LEFT JOIN public.profiles a ON a.id = e.actor_id
    WHERE e.member_id = p_user_id ORDER BY e.id DESC LIMIT 30) h);
END;
$$;
REVOKE ALL ON FUNCTION public.org_member_history(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.org_member_history(UUID) TO authenticated;

-- Shared rules: only the Chairman and the CEOs act, never on themselves, and nobody but the
-- Chairman's own office moves the Chairman. Locks the member's row.
CREATE OR REPLACE FUNCTION private.org_begin_change(p_user UUID)
RETURNS public.org_members
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.org_members;
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can change positions' USING ERRCODE = '42501';
  END IF;
  IF p_user = auth.uid() THEN
    RAISE EXCEPTION 'You cannot change your own position' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles me WHERE me.id = p_user) THEN
    RAISE EXCEPTION 'No such member' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.org_members (user_id) VALUES (p_user) ON CONFLICT (user_id) DO NOTHING;
  SELECT * INTO v_row FROM public.org_members WHERE user_id = p_user FOR UPDATE;
  IF v_row.position_key = 'chairman' THEN
    RAISE EXCEPTION 'The Chairman''s position cannot be changed here' USING ERRCODE = '42501';
  END IF;
  RETURN v_row;
END;
$$;
REVOKE ALL ON FUNCTION private.org_begin_change(UUID) FROM PUBLIC, anon, authenticated;

-- Places a member, or with p_position_key NULL takes the position away.
CREATE OR REPLACE FUNCTION public.set_member_position(p_user_id UUID, p_position_key TEXT, p_branch TEXT DEFAULT NULL, p_interim BOOLEAN DEFAULT false)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.org_members;
  v_pos public.org_positions;
  v_title TEXT := 'Member';
  v_branch TEXT := p_branch;
  v_interim BOOLEAN := COALESCE(p_interim, false);
  v_leads BOOLEAN;
BEGIN
  v_row := private.org_begin_change(p_user_id);
  IF v_row.dismissed_at IS NOT NULL THEN
    RAISE EXCEPTION 'This member was dismissed. Bring them back first' USING ERRCODE = '22023';
  END IF;
  IF p_position_key IS NULL THEN
    v_branch := NULL;
    v_interim := false;
  ELSE
    SELECT * INTO v_pos FROM public.org_positions WHERE key = p_position_key;
    IF v_pos.key IS NULL THEN
      RAISE EXCEPTION 'No such position' USING ERRCODE = 'P0002';
    END IF;
    IF NOT private.conduct_signed(p_user_id) THEN
      RAISE EXCEPTION 'This member has not signed the Code of Conduct yet' USING ERRCODE = '22023';
    END IF;
    IF v_pos.level IN ('chairman', 'vice_chairman', 'director') THEN
      v_branch := NULL;
    ELSIF v_branch IS NULL OR v_branch NOT IN ('male', 'female') THEN
      RAISE EXCEPTION 'Choose the male or the female side' USING ERRCODE = '22023';
    END IF;
    IF v_interim AND v_pos.level <> 'ceo' THEN
      RAISE EXCEPTION 'Only a CEO can be interim' USING ERRCODE = '22023';
    END IF;
    v_title := CASE WHEN v_interim THEN 'Interim ' ELSE '' END || v_pos.title;
  END IF;
  v_leads := COALESCE(v_pos.level IN ('chairman', 'ceo'), false);

  BEGIN
    UPDATE public.org_members
    SET position_key = p_position_key, branch = v_branch, interim = v_interim, single_seat = COALESCE(v_pos.single_seat, false), updated_at = now()
    WHERE user_id = p_user_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Someone already holds this position. Remove them from it first' USING ERRCODE = '23505';
  END;
  UPDATE public.profiles
  SET position_title = v_title,
      department = COALESCE(v_pos.department, department),
      -- The Chairman and the CEOs run the workspace; those powers end with the position.
      role = CASE WHEN v_leads THEN 'admin' WHEN is_ceo THEN 'contributor' ELSE role END,
      is_ceo = v_leads
  WHERE id = p_user_id;
  INSERT INTO public.org_events (member_id, actor_id, action, detail)
  VALUES (p_user_id, auth.uid(), CASE WHEN p_position_key IS NULL THEN 'removed' ELSE 'placed' END, v_title || COALESCE(' (' || v_branch || ')', ''));
  PERFORM public.record_user_notifications(ARRAY[p_user_id], 'position',
    CASE WHEN p_position_key IS NULL THEN 'Your position has changed' ELSE 'You are now ' || v_title END,
    CASE WHEN p_position_key IS NULL THEN 'You have no position at the moment.' ELSE 'Your unit is waiting for you in Chat.' END,
    '/#chat', NULL, 0);
  RETURN jsonb_build_object('user_id', p_user_id, 'title', v_title);
END;
$$;
REVOKE ALL ON FUNCTION public.set_member_position(UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_member_position(UUID, TEXT, TEXT, BOOLEAN) TO authenticated;

-- Dismissal: no position, no powers, no session, no API key, no sign-in. Nothing they made is deleted.
CREATE OR REPLACE FUNCTION public.dismiss_member(p_user_id UUID, p_reason TEXT)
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
END;
$$;
REVOKE ALL ON FUNCTION public.dismiss_member(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dismiss_member(UUID, TEXT) TO authenticated;

-- Lets a dismissed member sign in again, without a position; API keys stay off.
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
  UPDATE public.org_members SET dismissed_at = NULL, updated_at = now() WHERE user_id = p_user_id;
  UPDATE auth.users SET banned_until = NULL, updated_at = now() WHERE id = p_user_id;
  INSERT INTO public.org_events (member_id, actor_id, action) VALUES (p_user_id, auth.uid(), 'reinstated');
END;
$$;
REVOKE ALL ON FUNCTION public.reinstate_member(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reinstate_member(UUID) TO authenticated;

-- A new specific position in a department.
CREATE OR REPLACE FUNCTION public.add_org_position(p_department TEXT, p_title TEXT, p_team TEXT DEFAULT NULL)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_title TEXT := regexp_replace(trim(COALESCE(p_title, '')), '\s+', ' ', 'g');
  v_key TEXT;
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can add positions' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_title) NOT BETWEEN 3 AND 80 THEN
    RAISE EXCEPTION 'A position title has 3 to 80 characters' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.org_positions p WHERE lower(p.title) = lower(v_title) AND (p.department = p_department OR p.level <> 'staff'))
     OR lower(v_title) IN ('chief executive officer', 'interim ceo') THEN
    RAISE EXCEPTION 'This position already exists' USING ERRCODE = '23505';
  END IF;
  v_key := 'custom_' || replace(gen_random_uuid()::TEXT, '-', '');
  INSERT INTO public.org_positions (key, title, level, department, team)
  VALUES (v_key, v_title, 'staff', p_department, NULLIF(trim(COALESCE(p_team, '')), ''));
  RETURN v_key;
END;
$$;
REVOKE ALL ON FUNCTION public.add_org_position(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_org_position(TEXT, TEXT, TEXT) TO authenticated;

-- A dismissed member leaves the department list.
CREATE OR REPLACE FUNCTION public.get_department_members(target_department TEXT DEFAULT NULL)
RETURNS TABLE(id UUID, full_name TEXT, email TEXT, avatar_url TEXT, role TEXT, department TEXT, position_title TEXT, is_ceo BOOLEAN, reports_to UUID, created_at TIMESTAMPTZ)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_is_ceo BOOLEAN := (SELECT private.is_current_user_ceo());
  v_is_admin BOOLEAN := (SELECT private.is_current_user_admin());
  v_assigned_dept TEXT := (SELECT private.current_user_department());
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
  SELECT p.id, p.full_name, CASE WHEN v_is_ceo OR v_is_admin OR p.id = v_uid THEN p.email ELSE NULL END,
         p.avatar_url, p.role, p.department, p.position_title, p.is_ceo, p.reports_to, p.created_at
  FROM public.profiles p
  WHERE p.department = v_effective_dept
    AND NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = p.id AND m.dismissed_at IS NOT NULL)
  ORDER BY p.is_ceo DESC, (p.role = 'admin') DESC, p.created_at ASC;
END;
$$;
