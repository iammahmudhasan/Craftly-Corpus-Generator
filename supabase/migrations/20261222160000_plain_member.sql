-- A plain "Member" position (docs/decisions/0025): for someone whose place is not known yet. It has a
-- side but no department, so the side's CEO leads them. Each department also gets a member position
-- without a specific job; that department's chief leads those. Safe to run twice.
SET lock_timeout = '3s';

ALTER TABLE public.org_positions DROP CONSTRAINT IF EXISTS org_positions_level_check;
ALTER TABLE public.org_positions ADD CONSTRAINT org_positions_level_check
  CHECK (level IN ('chairman', 'vice_chairman', 'director', 'ceo', 'chief', 'head', 'staff', 'member'));

INSERT INTO public.org_positions (key, title, level, department, sort) VALUES
  ('member', 'Member', 'member', NULL, 45),
  ('operations_member', 'Operations Member', 'staff', 'operations', 65),
  ('marketing_member', 'Marketing Member', 'staff', 'marketing', 305),
  ('human_resources_member', 'Human Resources Member', 'staff', 'human_resources', 405),
  ('finance_member', 'Finance Member', 'staff', 'finance', 485),
  ('public_relations_member', 'Public Relations Member', 'staff', 'public_relations', 555)
ON CONFLICT (key) DO NOTHING;

-- New room org:members:<side>: the side's members without a department, with their CEO.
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
    (CASE WHEN p.level IN ('ceo', 'member') THEN 'org:members:' || m.branch END),
    (CASE WHEN m.old_room AND (m.position_key IS NULL OR pr.is_ceo) THEN 'unit:executive_operations' END)
  ) AS u(unit_key)
  WHERE m.user_id = p_user AND m.dismissed_at IS NULL AND u.unit_key IS NOT NULL;
$$;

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
    ORDER BY CASE WHEN unit_key = 'org:board' THEN 1 WHEN unit_key LIKE 'org:ceo:%' THEN 2 WHEN unit_key LIKE 'org:dept:%' THEN 3 WHEN unit_key LIKE 'org:members:%' THEN 4 ELSE 5 END), '[]'::JSONB)
  FROM units;
$$;

-- A member without a department has a status of their own, so the CEO finds them again.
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
             CASE WHEN m.dismissed_at IS NOT NULL THEN 'dismissed' WHEN m.position_key = 'member' THEN 'member' WHEN m.position_key IS NOT NULL THEN 'placed' ELSE 'waiting' END AS status,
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
      'counts', (SELECT jsonb_build_object('waiting', count(*) FILTER (WHERE status = 'waiting'), 'member', count(*) FILTER (WHERE status = 'member'), 'placed', count(*) FILTER (WHERE status = 'placed'),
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

-- Whoever is in no department goes back to the default one in the profile.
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
      department = CASE WHEN v_pos.key IS NULL OR v_pos.level = 'member' THEN 'operations' ELSE COALESCE(v_pos.department, department) END,
      -- The Chairman and the CEOs run the workspace; those powers end with the position.
      role = CASE WHEN v_leads THEN 'admin' WHEN is_ceo THEN 'contributor' ELSE role END,
      is_ceo = v_leads
  WHERE id = p_user_id;
  INSERT INTO public.org_events (member_id, actor_id, action, detail)
  VALUES (p_user_id, auth.uid(), CASE WHEN p_position_key IS NULL THEN 'removed' ELSE 'placed' END, v_title || COALESCE(' (' || v_branch || ')', ''));
  PERFORM public.record_user_notifications(ARRAY[p_user_id], 'position',
    CASE WHEN p_position_key IS NULL THEN 'Your position has changed' WHEN v_pos.level = 'member' OR v_pos.key LIKE '%\_member' THEN 'You are now a ' || v_title ELSE 'You are now ' || v_title END,
    CASE WHEN p_position_key IS NULL THEN 'You have no position at the moment.' ELSE 'Your unit is waiting for you in Chat.' END,
    '/#chat', NULL, 0);
  RETURN jsonb_build_object('user_id', p_user_id, 'title', v_title);
END;
$$;

-- The side's CEO decides for a member without a department.
CREATE OR REPLACE FUNCTION private.org_approver(p_user UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT a.user_id
  FROM public.org_members m
  JOIN public.org_positions mp ON mp.key = m.position_key AND mp.level IN ('chief', 'head', 'staff', 'member')
  JOIN public.org_members a ON a.branch = m.branch AND a.user_id <> m.user_id
  JOIN public.org_positions ap ON ap.key = a.position_key
    AND (ap.level = 'ceo' OR (ap.level = 'chief' AND mp.level <> 'chief' AND ap.department = mp.department))
  WHERE m.user_id = p_user
  ORDER BY (ap.level = 'chief') DESC, a.interim
  LIMIT 1;
$$;

-- They are on no department's list either.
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
    AND NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = p.id AND (m.dismissed_at IS NOT NULL OR (m.position_key = 'member' AND p.id <> v_uid)))
  ORDER BY p.is_ceo DESC, (p.role = 'admin') DESC, p.created_at ASC;
END;
$$;

-- The caller's own position; NULL while they wait for one.
CREATE OR REPLACE FUNCTION public.my_position()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object('key', p.key, 'title', p.title, 'level', p.level, 'department', p.department, 'branch', m.branch)
  FROM public.org_members m JOIN public.org_positions p ON p.key = m.position_key
  WHERE m.user_id = (SELECT auth.uid());
$$;
REVOKE ALL ON FUNCTION public.my_position() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_position() TO authenticated;
