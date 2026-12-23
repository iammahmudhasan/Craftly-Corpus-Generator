SET lock_timeout = '3s';

-- Who sees the special unit outside the departments (docs/decisions/0048): the Chairman, the CEOs and the unit itself.
-- For everybody else its people are plain Members and the unit is not on any list, also not in what the server answers.

-- Whether the caller may know of it.
CREATE OR REPLACE FUNCTION private.sees_special_unit()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((SELECT private.is_current_user_ceo()), false) OR COALESCE((SELECT private.my_unit()) = 'intelligence', false);
$$;
REVOKE ALL ON FUNCTION private.sees_special_unit() FROM PUBLIC, anon, authenticated;

-- The title on the profile is what chat, meetings, calls, the leaderboard and feedback show to everybody.
CREATE OR REPLACE FUNCTION private.write_position_title(p_user uuid)
 RETURNS text
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
  UPDATE public.profiles pr SET position_title = COALESCE(
    (SELECT string_agg(CASE WHEN s.interim THEN 'Interim ' WHEN s.intern THEN 'Intern ' ELSE '' END || CASE WHEN s.special = 'intelligence' THEN 'Member' ELSE p.title END, ' + ' ORDER BY s.side)
     FROM private.org_seats s JOIN public.org_positions p ON p.key = s.position_key WHERE s.user_id = p_user), 'Member')
  WHERE pr.id = p_user
  RETURNING pr.position_title;
$$;

-- The telephone shows this on a locked screen, so it does not name the position.
CREATE OR REPLACE FUNCTION private.place_member(p_row org_members, p_position_key text, p_branch text, p_interim boolean, p_intern boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
DECLARE
  v_pos public.org_positions;
  v_title TEXT := 'Member';
  v_branch TEXT := p_branch;
  v_interim BOOLEAN := COALESCE(p_interim, false);
  v_intern BOOLEAN := COALESCE(p_intern, false);
  v_leads BOOLEAN;
BEGIN
  IF p_row.dismissed_at IS NOT NULL THEN
    RAISE EXCEPTION 'This member was dismissed. Bring them back first' USING ERRCODE = '22023';
  END IF;
  IF p_position_key IS NULL THEN
    v_branch := NULL;
    v_interim := false;
    v_intern := false;
  ELSE
    SELECT * INTO v_pos FROM public.org_positions WHERE key = p_position_key;
    IF v_pos.key IS NULL THEN
      RAISE EXCEPTION 'No such position' USING ERRCODE = 'P0002';
    END IF;
    IF NOT private.conduct_signed(p_row.user_id) THEN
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
    IF v_intern AND (v_pos.level <> 'staff' OR v_pos.single_seat) THEN
      RAISE EXCEPTION 'This position cannot be held as an intern' USING ERRCODE = '22023';
    END IF;
    v_title := CASE WHEN v_interim THEN 'Interim ' WHEN v_intern THEN 'Intern ' ELSE '' END || v_pos.title;
  END IF;
  v_leads := COALESCE(v_pos.level IN ('chairman', 'ceo'), false);

  -- An internship runs next to a permanent position; it ends when that is gone or becomes the same one.
  IF p_row.side_position_key IS NOT NULL AND (v_intern OR v_pos.key IS NULL OR v_pos.level NOT IN ('chief', 'head', 'staff')
     OR v_pos.key = p_row.side_position_key
     OR (v_pos.level = 'chief' AND v_pos.department = (SELECT p.department FROM public.org_positions p WHERE p.key = p_row.side_position_key))) THEN
    PERFORM private.end_internship(p_row.user_id);
  END IF;

  BEGIN
    UPDATE public.org_members
    SET position_key = p_position_key, branch = v_branch, interim = v_interim, intern = v_intern, single_seat = COALESCE(v_pos.single_seat, false), updated_at = now()
    WHERE user_id = p_row.user_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Someone already holds this position. Remove them from it first' USING ERRCODE = '23505';
  END;
  UPDATE public.profiles
  SET department = CASE WHEN v_pos.key IS NULL OR v_pos.level = 'member' THEN 'operations' ELSE COALESCE(v_pos.department, department) END,
      -- The Chairman and the CEOs run the workspace; those powers end with the position.
      role = CASE WHEN v_leads THEN 'admin' WHEN is_ceo THEN 'contributor' ELSE role END,
      is_ceo = v_leads
  WHERE id = p_row.user_id;
  PERFORM private.write_position_title(p_row.user_id);
  INSERT INTO public.org_events (member_id, actor_id, action, detail)
  VALUES (p_row.user_id, auth.uid(), CASE WHEN p_position_key IS NULL THEN 'removed' ELSE 'placed' END, v_title || COALESCE(' (' || v_branch || ')', ''));
  PERFORM public.record_user_notifications(ARRAY[p_row.user_id], 'position',
    CASE WHEN p_position_key IS NULL OR v_pos.unit = 'intelligence' THEN 'Your position has changed' WHEN p_row.intern AND NOT v_intern AND p_row.position_key = p_position_key THEN 'You are no longer an intern. You are now ' || v_title
         WHEN v_intern THEN 'You are now an ' || v_title WHEN v_pos.level = 'member' OR v_pos.key LIKE '%\_member' THEN 'You are now a ' || v_title ELSE 'You are now ' || v_title END,
    CASE WHEN p_position_key IS NULL THEN 'You have no position at the moment.' WHEN v_pos.unit = 'intelligence' THEN 'Open Department to see it.' ELSE 'Your unit is waiting for you in Chat.' END,
    CASE WHEN v_pos.unit = 'intelligence' THEN '/#department' ELSE '/#chat' END, NULL, 0);
  RETURN jsonb_build_object('user_id', p_row.user_id, 'title', v_title);
END;
$$;

CREATE OR REPLACE FUNCTION public.org_chart()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
DECLARE
  v_sees BOOLEAN := (SELECT private.sees_special_unit());
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles me WHERE me.id = auth.uid())
     OR EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = auth.uid() AND m.dismissed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Members only' USING ERRCODE = '42501';
  END IF;
  RETURN (WITH seats AS (
    SELECT s.user_id, CASE WHEN s.special = 'intelligence' AND NOT v_sees THEN 'member' ELSE s.position_key END AS position_key, s.branch, s.interim, s.intern
    FROM private.org_seats s
  ), held AS (
    SELECT m.user_id, COALESCE(NULLIF(trim(pr.full_name), ''), 'Member') AS name, pr.avatar_url, m.position_key, m.branch, m.interim, m.intern,
           row_number() OVER (PARTITION BY m.position_key, m.branch ORDER BY m.interim, m.intern, pr.full_name, m.user_id) AS place,
           count(*) OVER (PARTITION BY m.position_key, m.branch) AS total
    FROM seats m JOIN public.profiles pr ON pr.id = m.user_id
  ) SELECT jsonb_build_object(
    'can_manage', (SELECT private.is_current_user_ceo()),
    'positions', (SELECT jsonb_agg(jsonb_build_object('key', p.key, 'title', p.title, 'level', p.level,
        'department', p.department, 'team', p.team, 'unit', p.unit, 'single_seat', p.single_seat) ORDER BY p.sort, p.title)
      FROM public.org_positions p WHERE v_sees OR p.unit IS DISTINCT FROM 'intelligence'),
    'people', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', h.user_id, 'name', h.name, 'avatar_url', h.avatar_url,
        'position_key', h.position_key, 'branch', h.branch, 'interim', h.interim, 'intern', h.intern) ORDER BY h.interim, h.intern, h.name), '[]'::JSONB)
      FROM held h WHERE h.place <= 30),
    'more', (SELECT COALESCE(jsonb_agg(jsonb_build_object('position_key', h.position_key, 'branch', h.branch, 'count', h.total - 30)), '[]'::JSONB)
      FROM held h WHERE h.place = 31)
  ));
END;
$$;

-- The CEOs read the real position, not the title on the profile.
CREATE OR REPLACE FUNCTION public.org_people(p_search text DEFAULT ''::text, p_filter text DEFAULT 'all'::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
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
             COALESCE((SELECT p.title FROM public.org_positions p WHERE p.key = m.position_key AND p.unit = 'intelligence'), pr.position_title) AS title, pr.created_at AS joined_at, m.position_key, m.branch, COALESCE(m.interim, false) AS interim, COALESCE(m.intern, false) AS intern, m.side_position_key, m.dismissed_at,
             CASE WHEN m.dismissed_at IS NOT NULL THEN 'dismissed' WHEN m.position_key = 'member' THEN 'member' WHEN m.position_key IS NOT NULL THEN 'placed' ELSE 'waiting' END AS status,
             s.version AS signed_version, s.signed_at, s.legal_name
      FROM public.profiles pr
      LEFT JOIN public.org_members m ON m.user_id = pr.id
      LEFT JOIN LATERAL (SELECT c.version, c.signed_at, c.legal_name FROM public.conduct_signatures c
                         WHERE c.user_id = pr.id ORDER BY c.version DESC LIMIT 1) s ON true
    ), found AS (
      SELECT * FROM everyone e
      WHERE (COALESCE(p_filter, 'all') = 'all' AND e.status <> 'dismissed' OR e.status = p_filter
             OR p_filter = 'intern' AND (e.intern OR e.side_position_key IS NOT NULL))
        AND (e.name ILIKE v_like OR e.email ILIKE v_like OR e.title ILIKE v_like OR e.legal_name ILIKE v_like)
    )
    SELECT jsonb_build_object(
      'total', (SELECT count(*) FROM found),
      'counts', (SELECT jsonb_build_object('waiting', count(*) FILTER (WHERE status = 'waiting'), 'member', count(*) FILTER (WHERE status = 'member'), 'placed', count(*) FILTER (WHERE status = 'placed'),
                   'intern', count(*) FILTER (WHERE intern OR side_position_key IS NOT NULL),
                   'dismissed', count(*) FILTER (WHERE status = 'dismissed'), 'all', count(*) FILTER (WHERE status <> 'dismissed')) FROM everyone),
      'conduct', (SELECT jsonb_build_object('version', v.version, 'title', v.title, 'body', v.body, 'published_at', v.published_at,
                   'signed', (SELECT count(*) FROM everyone e WHERE e.status <> 'dismissed' AND e.signed_version IS NOT NULL))
                 FROM public.conduct_versions v ORDER BY v.version DESC LIMIT 1),
      'rows', (SELECT COALESCE(jsonb_agg(to_jsonb(f) ORDER BY f.joined_at DESC, f.id), '[]'::JSONB)
               FROM (SELECT * FROM found ORDER BY joined_at DESC, id
                     LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200) OFFSET GREATEST(COALESCE(p_offset, 0), 0)) f)
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.org_person(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can open the people database' USING ERRCODE = '42501';
  END IF;
  RETURN (
    SELECT jsonb_build_object('id', pr.id, 'name', COALESCE(NULLIF(trim(pr.full_name), ''), split_part(COALESCE(pr.email, ''), '@', 1)), 'email', pr.email,
      'avatar_url', pr.avatar_url, 'title', COALESCE((SELECT p.title FROM public.org_positions p WHERE p.key = m.position_key AND p.unit = 'intelligence'), pr.position_title), 'joined_at', pr.created_at, 'position_key', m.position_key, 'branch', m.branch,
      'interim', COALESCE(m.interim, false), 'intern', COALESCE(m.intern, false), 'side_position_key', m.side_position_key,
      'status', CASE WHEN m.dismissed_at IS NOT NULL THEN 'dismissed' WHEN m.position_key = 'member' THEN 'member' WHEN m.position_key IS NOT NULL THEN 'placed' ELSE 'waiting' END,
      'may_reapply', COALESCE(m.may_reapply, false), 'signed_version', s.version, 'signed_at', s.signed_at, 'legal_name', s.legal_name)
    FROM public.profiles pr
    LEFT JOIN public.org_members m ON m.user_id = pr.id
    LEFT JOIN LATERAL (SELECT c.version, c.signed_at, c.legal_name FROM public.conduct_signatures c WHERE c.user_id = pr.id ORDER BY c.version DESC LIMIT 1) s ON true
    WHERE pr.id = p_user_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.conduct_people(p_search text DEFAULT ''::text, p_filter text DEFAULT 'signed'::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
DECLARE
  v_like TEXT := '%' || replace(replace(replace(left(trim(COALESCE(p_search, '')), 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_now INTEGER := (SELECT max(v.version) FROM public.conduct_versions v);
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can see who has signed' USING ERRCODE = '42501';
  END IF;
  RETURN (
    WITH seen AS (
      SELECT s.user_id, max(COALESCE(s.refreshed_at AT TIME ZONE 'UTC', s.created_at)) AS at FROM auth.sessions s GROUP BY s.user_id
    ), opened AS (
      SELECT l.member_id, max(l.opened_at) AS at FROM public.identity_access_log l GROUP BY l.member_id
    ), everyone AS (
      SELECT pr.id, COALESCE(NULLIF(trim(pr.full_name), ''), split_part(COALESCE(pr.email, ''), '@', 1)) AS name, pr.email, pr.avatar_url,
             COALESCE((SELECT p.title FROM public.org_positions p WHERE p.key = m.position_key AND p.unit = 'intelligence'), pr.position_title) AS title, pr.created_at AS joined_at, m.position_key, m.branch, COALESCE(m.interim, false) AS interim, COALESCE(m.intern, false) AS intern, m.side_position_key,
             CASE WHEN m.position_key = 'member' THEN 'member' WHEN m.position_key IS NOT NULL THEN 'placed' ELSE 'waiting' END AS status,
             c.version AS signed_version, c.signed_at, c.legal_name, c.id_kind,
             GREATEST(u.last_sign_in_at, seen.at) AS last_seen_at, opened.at AS opened_at,
             CASE WHEN c.version IS NOT NULL THEN 'signed' WHEN u.last_sign_in_at IS NOT NULL THEN 'unsigned' ELSE 'never' END AS signing
      FROM public.profiles pr
      JOIN auth.users u ON u.id = pr.id
      LEFT JOIN public.org_members m ON m.user_id = pr.id
      LEFT JOIN seen ON seen.user_id = pr.id
      LEFT JOIN opened ON opened.member_id = pr.id
      LEFT JOIN LATERAL (SELECT x.version, x.signed_at, x.legal_name, x.id_kind FROM public.conduct_signatures x
                         WHERE x.user_id = pr.id ORDER BY x.version DESC LIMIT 1) c ON true
      -- Applicants still held at the door are on the New tab.
      WHERE m.dismissed_at IS NULL AND (u.banned_until IS NULL OR u.banned_until < now())
    ), found AS (
      SELECT * FROM everyone e
      WHERE e.signing = p_filter AND (e.name ILIKE v_like OR e.email ILIKE v_like OR e.title ILIKE v_like OR e.legal_name ILIKE v_like)
    )
    SELECT jsonb_build_object(
      'version', v_now,
      'total', (SELECT count(*) FROM found),
      'counts', (SELECT jsonb_build_object('signed', count(*) FILTER (WHERE signing = 'signed'), 'unsigned', count(*) FILTER (WHERE signing = 'unsigned'),
                   'never', count(*) FILTER (WHERE signing = 'never')) FROM everyone),
      'rows', (SELECT COALESCE(jsonb_agg(to_jsonb(f) ORDER BY f.signed_at DESC NULLS LAST, f.last_seen_at DESC NULLS LAST, f.id), '[]'::JSONB)
               FROM (SELECT * FROM found ORDER BY signed_at DESC NULLS LAST, last_seen_at DESC NULLS LAST, id
                     LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200) OFFSET GREATEST(COALESCE(p_offset, 0), 0)) f)
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.department_overview(p_tz text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_ceo BOOLEAN := (SELECT private.is_current_user_ceo());
  v_led TEXT := (SELECT private.my_led_unit());
  v_security TEXT := (SELECT private.my_security_side());
  v_led_ids UUID[] := (SELECT private.led_people_ids());
  v_today DATE := (now() AT TIME ZONE p_tz)::DATE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles me WHERE me.id = v_uid)
     OR EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = v_uid AND m.dismissed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Members only' USING ERRCODE = '42501';
  END IF;
  RETURN (
    WITH people AS (
      SELECT m.user_id, m.branch, p.key, p.title, p.level, m.unit, m.side,
             (v_ceo OR m.user_id = ANY (v_led_ids)) AS seen
      FROM private.org_seats m JOIN public.org_positions p ON p.key = m.position_key
      WHERE m.unit IS NOT NULL
    ), counts AS (
      SELECT unit, count(DISTINCT user_id) AS members,
             count(DISTINCT user_id) FILTER (WHERE seen AND EXISTS (SELECT 1 FROM public.work_attendance a WHERE a.user_id = people.user_id AND a.attendance_date = v_today)) AS present,
             count(DISTINCT user_id) FILTER (WHERE seen) AS seen
      FROM people GROUP BY unit
    ), waiting AS (
      SELECT unit, sum(n) AS n FROM (
        SELECT p.unit, count(*) AS n FROM public.work_tasks t JOIN people p ON p.user_id = t.submitted_by AND p.side = t.as_intern AND p.seen WHERE t.status IN ('submitted', 'in_review') GROUP BY 1
        UNION ALL
        SELECT p.unit, count(*) FROM public.work_leave_requests l JOIN people p ON p.user_id = l.requester_id AND NOT p.side AND p.seen WHERE l.status = 'pending' GROUP BY 1
      ) w GROUP BY unit
    )
    SELECT jsonb_build_object(
      'can_manage', v_ceo,
      'my_unit', (SELECT private.my_unit()),
      'intern_unit', (SELECT s.unit FROM private.org_seats s WHERE s.user_id = v_uid AND s.side),
      'can_intern', EXISTS (SELECT 1 FROM private.org_seats s WHERE s.user_id = v_uid AND NOT s.side AND NOT s.intern AND s.level IN ('chief', 'head', 'staff'))
        AND NOT EXISTS (SELECT 1 FROM private.org_seats s WHERE s.user_id = v_uid AND s.side),
      'led_unit', v_led,
      'my_branch', (SELECT s.branch FROM private.org_seats s WHERE s.user_id = v_uid AND NOT s.side),
      'my_team', (SELECT s.special FROM private.org_seats s WHERE s.user_id = v_uid AND NOT s.side),
      'my_request', (SELECT jsonb_build_object('to_department', r.to_department, 'reason', r.reason, 'created_at', r.created_at, 'as_intern', r.as_intern, 'team', r.team,
                       'decided_by', private.names_of(private.join_request_leads(r.requester_id, r.to_department, r.branch, r.as_intern)))
                     FROM public.department_shift_requests r WHERE r.requester_id = v_uid AND r.status = 'pending'),
      'units', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'key', u.key,
          'members', COALESCE(c.members, 0),
          'leads', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.user_id, 'name', COALESCE(NULLIF(trim(pr.full_name), ''), 'Member'), 'avatar_url', pr.avatar_url, 'title', p.title)
                      ORDER BY p.level, p.branch DESC), '[]'::JSONB)
                    FROM people p JOIN public.profiles pr ON pr.id = p.user_id
                    WHERE p.unit = u.key AND (p.level IN ('chief', 'head') OR p.key = 'intelligence_team_lead')),
          'stats', CASE WHEN v_ceo OR u.key = v_led THEN jsonb_build_object('people', COALESCE(c.seen, 0), 'present', COALESCE(c.present, 0), 'waiting', COALESCE(w.n, 0),
                      'blockers', (SELECT count(*) FROM public.department_resources d WHERE d.department_id = u.key AND d.resource_type = 'blockers' AND d.status = 'open')) END
        ) ORDER BY u.sort), '[]'::JSONB)
        FROM (SELECT d.id AS key, d.sort_order AS sort FROM public.departments d UNION ALL SELECT 'intelligence', 1000 WHERE (SELECT private.sees_special_unit())) u
        LEFT JOIN counts c ON c.unit = u.key LEFT JOIN waiting w ON w.unit = u.key),
      -- For the CEOs all of them; for a chief and a head what they decide; for the Head of Security Team who asks for the team.
      'requests', CASE WHEN v_ceo OR v_led IS NOT NULL OR v_security IS NOT NULL THEN (SELECT COALESCE(jsonb_agg(to_jsonb(q) ORDER BY q.created_at), '[]'::JSONB) FROM (
          SELECT r.id, r.requester_id, COALESCE(NULLIF(trim(pr.full_name), ''), 'Member') AS name, pr.avatar_url, r.from_department, r.to_department, r.reason, r.created_at, r.as_intern,
                 r.branch, r.team, CASE WHEN r.from_department IS NOT NULL THEN pr.position_title END AS title,
                 private.conduct_signed(r.requester_id) AS signed, v_ceo OR v_uid = ANY (l.ids) AS can_decide, private.names_of(l.ids) AS decided_by
          FROM public.department_shift_requests r JOIN public.profiles pr ON pr.id = r.requester_id
          CROSS JOIN LATERAL (SELECT private.join_request_leads(r.requester_id, r.to_department, r.branch, r.as_intern) AS ids) l
          WHERE r.status = 'pending' AND (v_ceo OR (r.to_department = v_led AND v_uid = ANY (l.ids)) OR (r.team = 'security' AND r.requester_id <> v_uid AND (r.branch = v_security OR (r.branch IS NULL AND v_security IS NOT NULL))))
          ORDER BY r.created_at LIMIT 200) q) ELSE '[]'::JSONB END,
      'unplaced', CASE WHEN v_ceo THEN (SELECT count(*) FROM public.profiles pr LEFT JOIN public.org_members m ON m.user_id = pr.id
                    WHERE m.dismissed_at IS NULL AND m.position_key IS NULL) END
    )
  );
END;
$$;

-- A plain Member is not listed in Operations; neither is somebody who looks like one.
CREATE OR REPLACE FUNCTION public.get_department_members(target_department text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, full_name text, email text, avatar_url text, role text, department text, position_title text, is_ceo boolean, reports_to uuid, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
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
    AND NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = p.id AND (m.dismissed_at IS NOT NULL OR (p.id <> v_uid AND EXISTS (SELECT 1 FROM public.org_positions x WHERE x.key = m.position_key AND x.level = 'member'))))
  ORDER BY p.is_ceo DESC, (p.role = 'admin') DESC, p.created_at ASC;
END;
$$;

-- In the Members room too: a Member who is missing there would stand out.
CREATE OR REPLACE VIEW private.org_unit_members AS
  SELECT m.user_id, u.unit_key, p.level, m.interim
  FROM public.org_members m
  LEFT JOIN public.org_positions p ON p.key = m.position_key
  JOIN public.profiles pr ON pr.id = m.user_id
  CROSS JOIN LATERAL (VALUES
    (CASE WHEN p.level IN ('chairman', 'vice_chairman', 'director', 'ceo') THEN 'org:board' END),
    (CASE WHEN p.level IN ('ceo', 'chief') THEN 'org:ceo:' || m.branch END),
    (CASE WHEN p.level IN ('chief', 'head', 'staff') AND NOT m.intern THEN 'org:dept:' || p.department || ':' || m.branch END),
    (CASE WHEN p.level IN ('ceo', 'member') THEN 'org:members:' || m.branch END),
    (CASE WHEN (p.unit = 'security' AND NOT m.intern) OR p.key = 'operations_chief' THEN 'org:unit:security:' || m.branch END),
    (CASE WHEN p.unit = 'intelligence' OR p.level = 'ceo' THEN 'org:unit:intelligence:' || m.branch END),
    (CASE WHEN m.old_room AND (m.position_key IS NULL OR pr.is_ceo) THEN 'unit:executive_operations' END)
  ) AS u(unit_key)
  WHERE m.dismissed_at IS NULL AND u.unit_key IS NOT NULL
  UNION ALL
  SELECT s.user_id, u.unit_key, s.level, false
  FROM private.org_seats s
  JOIN private.org_seats o ON o.user_id = s.user_id AND NOT o.side
  JOIN public.profiles pr ON pr.id = s.user_id
  CROSS JOIN LATERAL (VALUES
    (CASE WHEN o.level NOT IN ('chief', 'head', 'staff') OR o.unit IS DISTINCT FROM s.unit THEN 'org:dept:' || s.unit || ':' || s.branch END),
    (CASE WHEN s.special = 'security' AND o.special IS DISTINCT FROM 'security' AND o.position_key <> 'operations_chief' THEN 'org:unit:security:' || s.branch END)
  ) AS u(unit_key)
  WHERE s.side AND u.unit_key IS NOT NULL
  UNION ALL
  SELECT s.user_id, 'org:interns:' || s.unit || ':' || s.branch, 'staff', false
  FROM private.org_seats s WHERE s.intern
  UNION ALL
  SELECT l.user_id, 'org:interns:' || r.unit || ':' || r.branch, l.level, l.interim
  FROM private.org_seats l
  JOIN (SELECT DISTINCT i.unit, i.branch FROM private.org_seats i WHERE i.intern) r ON r.branch = l.branch
  WHERE NOT l.side
    AND ((l.level IN ('chief', 'head') AND l.unit = r.unit)
      OR (l.level = 'ceo' AND NOT EXISTS (SELECT 1 FROM private.org_seats c WHERE c.level = 'chief' AND c.unit = r.unit AND c.branch = r.branch)))
    -- A head who is also an intern in the same department is listed once, as the intern.
    AND NOT EXISTS (SELECT 1 FROM private.org_seats x WHERE x.user_id = l.user_id AND x.intern AND x.unit = r.unit);
REVOKE ALL ON private.org_unit_members FROM PUBLIC, anon, authenticated;

-- Whoever signed is not asked again, so everybody hears that the text has changed.
CREATE OR REPLACE FUNCTION public.publish_conduct(p_title text, p_body text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
DECLARE
  v_version INTEGER;
  v_body TEXT := trim(COALESCE(p_body, ''));
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can publish the Code of Conduct' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_body) NOT BETWEEN 100 AND 60000 OR char_length(trim(COALESCE(p_title, ''))) NOT BETWEEN 3 AND 160 THEN
    RAISE EXCEPTION 'The text needs a title and 100 to 60,000 characters' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('publish_conduct'));
  IF v_body = (SELECT v.body FROM public.conduct_versions v ORDER BY v.version DESC LIMIT 1) THEN
    RAISE EXCEPTION 'This text is already published' USING ERRCODE = '22023';
  END IF;
  SELECT COALESCE(max(v.version), 0) + 1 INTO v_version FROM public.conduct_versions v;
  INSERT INTO public.conduct_versions (version, title, body, body_sha256, published_by)
  VALUES (v_version, trim(p_title), v_body, encode(sha256(convert_to(v_body, 'UTF8')), 'hex'), auth.uid());
  IF v_version > 1 THEN
    PERFORM public.record_user_notifications(NULL, 'general', 'The Code of Conduct has changed', 'Read the new text on your profile page. You do not need to sign again.', '/#profile', 'conduct-' || v_version, 0);
  END IF;
  RETURN v_version;
END;
$$;

-- Titles that were written before.
SELECT private.write_position_title(m.user_id) FROM public.org_members m JOIN public.org_positions p ON p.key = m.position_key WHERE p.unit = 'intelligence';
