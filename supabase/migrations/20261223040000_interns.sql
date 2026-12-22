-- Interns (docs/decisions/0034). A position can be held as an intern, and somebody with a permanent
-- position can be an intern in one more next to it: org_members.side_position_key. The work they do as
-- that intern goes to the chief of that department. Safe to run twice.
SET lock_timeout = '3s';

ALTER TABLE public.org_members
  ADD COLUMN IF NOT EXISTS intern BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS side_position_key TEXT REFERENCES public.org_positions(key);
ALTER TABLE public.work_tasks ADD COLUMN IF NOT EXISTS as_intern BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.department_shift_requests ADD COLUMN IF NOT EXISTS as_intern BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_org_members_side ON public.org_members (side_position_key, branch) WHERE side_position_key IS NOT NULL;
ALTER TABLE public.org_events DROP CONSTRAINT IF EXISTS org_events_action_check;
ALTER TABLE public.org_events ADD CONSTRAINT org_events_action_check
  CHECK (action IN ('placed', 'removed', 'dismissed', 'reinstated', 'email_open', 'email_blocked', 'intern_started', 'intern_ended'));

-- Every seat somebody sits on: the own position, and the internship next to it (side).
CREATE OR REPLACE VIEW private.org_seats AS
  SELECT s.*, p.level, p.unit AS special, CASE WHEN p.unit = 'intelligence' THEN 'intelligence' ELSE p.department END AS unit
  FROM (
    SELECT m.user_id, m.position_key, m.branch, m.interim, m.intern, false AS side
    FROM public.org_members m WHERE m.dismissed_at IS NULL AND m.position_key IS NOT NULL
    UNION ALL
    SELECT m.user_id, m.side_position_key, m.branch, false, true, true
    FROM public.org_members m WHERE m.dismissed_at IS NULL AND m.side_position_key IS NOT NULL
  ) s JOIN public.org_positions p ON p.key = s.position_key;
REVOKE ALL ON private.org_seats FROM PUBLIC, anon, authenticated;

-- 1. Rooms: the internship opens the room of its department too.
CREATE OR REPLACE VIEW private.org_unit_members AS
  SELECT m.user_id, u.unit_key, p.level, m.interim
  FROM public.org_members m
  LEFT JOIN public.org_positions p ON p.key = m.position_key
  JOIN public.profiles pr ON pr.id = m.user_id
  CROSS JOIN LATERAL (VALUES
    (CASE WHEN p.level IN ('chairman', 'vice_chairman', 'director', 'ceo') THEN 'org:board' END),
    (CASE WHEN p.level IN ('ceo', 'chief') THEN 'org:ceo:' || m.branch END),
    (CASE WHEN p.level IN ('chief', 'head', 'staff') THEN 'org:dept:' || p.department || ':' || m.branch END),
    (CASE WHEN p.level = 'ceo' OR (p.level = 'member' AND p.unit IS NULL) THEN 'org:members:' || m.branch END),
    (CASE WHEN p.unit = 'security' OR p.key = 'operations_chief' THEN 'org:unit:security:' || m.branch END),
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
  WHERE s.side AND u.unit_key IS NOT NULL;
REVOKE ALL ON private.org_unit_members FROM PUBLIC, anon, authenticated;

-- 2. Who leads whom. led_member_ids stays as it is: the own people, with their leave.
CREATE OR REPLACE FUNCTION private.led_intern_ids()
RETURNS UUID[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(array_agg(s.user_id), '{}')
  FROM private.org_seats c JOIN private.org_seats s ON s.side AND s.unit = c.unit AND s.branch = c.branch AND s.user_id <> c.user_id
  WHERE c.user_id = (SELECT auth.uid()) AND c.level = 'chief'
    AND COALESCE((SELECT auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    AND (SELECT private.conduct_signed((SELECT auth.uid())));
$$;
REVOKE ALL ON FUNCTION private.led_intern_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.led_intern_ids() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.led_people_ids()
RETURNS UUID[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(array_agg(DISTINCT x), '{}') FROM unnest(private.led_member_ids() || private.led_intern_ids()) x;
$$;
REVOKE ALL ON FUNCTION private.led_people_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.led_people_ids() TO authenticated, service_role;

-- The work of these interns, for their files.
CREATE OR REPLACE FUNCTION private.led_intern_task_ids()
RETURNS TEXT[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(array_agg(t.id::TEXT), '{}') FROM public.work_tasks t
  WHERE t.as_intern AND t.submitted_by = ANY ((SELECT private.led_intern_ids())::UUID[]);
$$;
REVOKE ALL ON FUNCTION private.led_intern_task_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.led_intern_task_ids() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.my_units()
RETURNS TEXT[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(array_agg(DISTINCT s.unit), '{}') FROM private.org_seats s WHERE s.user_id = (SELECT auth.uid()) AND s.unit IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION private.my_units() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.my_units() TO authenticated, service_role;

ALTER POLICY "Members read own work tasks, chiefs their unit, CEO all" ON public.work_tasks
  USING ((SELECT auth.uid()) = submitted_by OR (SELECT private.is_current_user_ceo()) OR (NOT as_intern AND submitted_by = ANY ((SELECT private.led_member_ids())::UUID[])) OR (as_intern AND submitted_by = ANY ((SELECT private.led_intern_ids())::UUID[])));
ALTER POLICY "Chiefs review their unit's work tasks, CEO all" ON public.work_tasks
  USING ((SELECT private.is_current_user_ceo()) OR (NOT as_intern AND submitted_by = ANY ((SELECT private.led_member_ids())::UUID[])) OR (as_intern AND submitted_by = ANY ((SELECT private.led_intern_ids())::UUID[])))
  WITH CHECK ((SELECT private.is_current_user_ceo()) OR (NOT as_intern AND submitted_by = ANY ((SELECT private.led_member_ids())::UUID[])) OR (as_intern AND submitted_by = ANY ((SELECT private.led_intern_ids())::UUID[])));
DROP POLICY IF EXISTS "Chiefs read the work files of their interns" ON storage.objects;
CREATE POLICY "Chiefs read the work files of their interns" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'work-attachments' AND (storage.foldername(name))[2] = ANY ((SELECT private.led_intern_task_ids())::TEXT[]));
ALTER POLICY "Department reads its items, CEO all" ON public.department_resources
  USING ((SELECT private.is_current_user_ceo()) OR department_id = ANY ((SELECT private.my_units())::TEXT[]));
ALTER POLICY "Chief and CEO add items, members report blockers" ON public.department_resources
  WITH CHECK ((SELECT private.is_current_user_ceo()) OR department_id = (SELECT private.my_led_unit())
    OR (department_id = ANY ((SELECT private.my_units())::TEXT[]) AND resource_type = 'blockers' AND status = 'open'));
ALTER POLICY "Department reads its handbook, CEO all" ON public.department_playbooks
  USING ((SELECT private.is_current_user_ceo()) OR department_id = ANY ((SELECT private.my_units())::TEXT[]));
ALTER POLICY "Department reads its handbook PDF, CEO all" ON storage.objects
  USING (bucket_id = 'department-playbooks' AND ((SELECT private.is_current_user_ceo())
    OR (storage.foldername(name))[1] = ANY ((SELECT private.my_units())::TEXT[])));

-- 3. Work sent in as an intern: marked by the database, and told to the chief of that department.
CREATE OR REPLACE FUNCTION private.my_internship_department()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT s.unit FROM private.org_seats s WHERE s.user_id = (SELECT auth.uid()) AND s.side;
$$;
REVOKE ALL ON FUNCTION private.my_internship_department() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.my_internship_department() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.stamp_work_request()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_status TEXT := NEW.status;
  v_note TEXT := to_jsonb(NEW) ->> 'review_note';
  v_name TEXT;
  v_department TEXT;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT COALESCE(NULLIF(trim(p.full_name), ''), 'Member'), p.department INTO v_name, v_department
    FROM public.profiles p
    WHERE p.id = (SELECT auth.uid());
    NEW.department_id := COALESCE(v_department, 'operations');
    IF TG_TABLE_NAME = 'work_tasks' THEN
      NEW.submitter_name := COALESCE(v_name, 'Member');
      NEW.review_note := '';
      NEW.as_intern := COALESCE(NEW.as_intern, false) AND (SELECT private.my_internship_department()) IS NOT NULL;
      IF NEW.as_intern THEN
        NEW.department_id := (SELECT private.my_internship_department());
      END IF;
    ELSE
      NEW.requester_name := COALESCE(v_name, 'Member');
    END IF;
    NEW.created_at := now();
    RETURN NEW;
  END IF;
  NEW := OLD;
  NEW.status := v_status;
  IF TG_TABLE_NAME = 'work_tasks' THEN
    NEW.review_note := trim(COALESCE(v_note, ''));
  END IF;
  IF v_status <> 'cancelled' THEN
    NEW.reviewed_by := auth.uid();
    NEW.reviewed_at := now();
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP FUNCTION IF EXISTS private.org_approvers(UUID);
CREATE OR REPLACE FUNCTION private.org_approvers(p_user UUID, p_as_intern BOOLEAN DEFAULT false)
RETURNS UUID[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH able AS (
    SELECT DISTINCT f.user_id FROM auth.mfa_factors f WHERE f.status::TEXT = 'verified' AND f.user_id <> p_user
  ), chief AS (
    SELECT c.user_id
    FROM private.org_seats m
    JOIN private.org_seats c ON c.level = 'chief' AND c.branch = m.branch AND c.unit = m.unit
    JOIN able a ON a.user_id = c.user_id
    WHERE m.user_id = p_user AND m.side = p_as_intern AND m.level IN ('head', 'staff')
  )
  SELECT COALESCE(
    (SELECT array_agg(user_id) FROM chief),
    (SELECT array_agg(p.id) FROM public.profiles p JOIN able a ON a.user_id = p.id WHERE p.is_ceo),
    '{}'::UUID[]);
$$;
REVOKE ALL ON FUNCTION private.org_approvers(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.notify_work_request()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row JSONB := to_jsonb(NEW);
  v_task BOOLEAN := TG_TABLE_NAME = 'work_tasks';
  v_member UUID := COALESCE(v_row ->> 'submitted_by', v_row ->> 'requester_id')::UUID;
  v_name TEXT := COALESCE(v_row ->> 'submitter_name', v_row ->> 'requester_name');
  v_approvers UUID[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_approvers := private.org_approvers(v_member, COALESCE((v_row ->> 'as_intern')::BOOLEAN, false));
    -- An empty list must not reach record_user_notifications as NULL: that means everybody.
    IF cardinality(v_approvers) > 0 THEN
      PERFORM public.record_user_notifications(v_approvers, 'work',
        v_name || CASE WHEN v_task THEN ' submitted work' || CASE WHEN COALESCE((v_row ->> 'as_intern')::BOOLEAN, false) THEN ' as an intern' ELSE '' END ELSE ' asked for leave' END,
        CASE WHEN v_task THEN left(v_row ->> 'notes', 200) ELSE (v_row ->> 'start_date') || ' to ' || (v_row ->> 'end_date') END, '/#work', NULL, 0);
    END IF;
  ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('approved', 'declined', 'accepted', 'needs_revision')
        AND NEW.reviewed_by IS DISTINCT FROM v_member THEN
    PERFORM public.record_user_notifications(ARRAY[v_member], 'work',
      CASE NEW.status WHEN 'approved' THEN 'Your leave is approved' WHEN 'declined' THEN 'Your leave is declined'
                      WHEN 'accepted' THEN 'Your work is accepted' ELSE 'Your work needs changes' END,
      left(COALESCE(v_row ->> 'review_note', ''), 200), '/#work', NULL, 0);
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION private.notify_department_blocker()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_to UUID[] := private.org_approvers(NEW.owner_id, EXISTS (
    SELECT 1 FROM private.org_seats s WHERE s.user_id = NEW.owner_id AND s.side AND s.unit = NEW.department_id));
BEGIN
  IF cardinality(v_to) > 0 THEN
    PERFORM public.record_user_notifications(v_to, 'work', COALESCE(NEW.owner_name, 'A member') || ' reported a blocker', left(NEW.title, 200), '/#department', NULL, 0);
  END IF;
  RETURN NULL;
END;
$$;

-- 4. Placing. One title for both positions, so every page and room shows them.
CREATE OR REPLACE FUNCTION private.write_position_title(p_user UUID)
RETURNS TEXT
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.profiles pr SET position_title = COALESCE(
    (SELECT string_agg(CASE WHEN s.interim THEN 'Interim ' WHEN s.intern THEN 'Intern ' ELSE '' END || p.title, ' + ' ORDER BY s.side)
     FROM private.org_seats s JOIN public.org_positions p ON p.key = s.position_key WHERE s.user_id = p_user), 'Member')
  WHERE pr.id = p_user
  RETURNING pr.position_title;
$$;
REVOKE ALL ON FUNCTION private.write_position_title(UUID) FROM PUBLIC, anon, authenticated;

-- Ends the internship next to a position. Work still waiting goes to the own chief.
CREATE OR REPLACE FUNCTION private.end_internship(p_user UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_title TEXT;
BEGIN
  SELECT p.title INTO v_title FROM public.org_members m JOIN public.org_positions p ON p.key = m.side_position_key WHERE m.user_id = p_user;
  IF v_title IS NULL THEN
    RETURN;
  END IF;
  UPDATE public.org_members SET side_position_key = NULL, updated_at = now() WHERE user_id = p_user;
  UPDATE public.work_tasks SET as_intern = false WHERE submitted_by = p_user AND as_intern AND status <> 'accepted';
  INSERT INTO public.org_events (member_id, actor_id, action, detail) VALUES (p_user, auth.uid(), 'intern_ended', 'Intern ' || v_title);
END;
$$;
REVOKE ALL ON FUNCTION private.end_internship(UUID) FROM PUBLIC, anon, authenticated;

DROP FUNCTION IF EXISTS public.set_member_position(UUID, TEXT, TEXT, BOOLEAN);
CREATE OR REPLACE FUNCTION public.set_member_position(p_user_id UUID, p_position_key TEXT, p_branch TEXT DEFAULT NULL, p_interim BOOLEAN DEFAULT false, p_intern BOOLEAN DEFAULT false)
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
  v_intern BOOLEAN := COALESCE(p_intern, false);
  v_leads BOOLEAN;
BEGIN
  v_row := private.org_begin_change(p_user_id);
  IF v_row.dismissed_at IS NOT NULL THEN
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
    IF v_intern AND (v_pos.level <> 'staff' OR v_pos.single_seat) THEN
      RAISE EXCEPTION 'This position cannot be held as an intern' USING ERRCODE = '22023';
    END IF;
    v_title := CASE WHEN v_interim THEN 'Interim ' WHEN v_intern THEN 'Intern ' ELSE '' END || v_pos.title;
  END IF;
  v_leads := COALESCE(v_pos.level IN ('chairman', 'ceo'), false);

  -- An internship runs next to a permanent position; it ends when that is gone or becomes the same one.
  IF v_row.side_position_key IS NOT NULL AND (v_intern OR v_pos.key IS NULL OR v_pos.level NOT IN ('chief', 'head', 'staff')
     OR v_pos.key = v_row.side_position_key
     OR (v_pos.level = 'chief' AND v_pos.department = (SELECT p.department FROM public.org_positions p WHERE p.key = v_row.side_position_key))) THEN
    PERFORM private.end_internship(p_user_id);
  END IF;

  BEGIN
    UPDATE public.org_members
    SET position_key = p_position_key, branch = v_branch, interim = v_interim, intern = v_intern, single_seat = COALESCE(v_pos.single_seat, false), updated_at = now()
    WHERE user_id = p_user_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Someone already holds this position. Remove them from it first' USING ERRCODE = '23505';
  END;
  UPDATE public.profiles
  SET department = CASE WHEN v_pos.key IS NULL OR v_pos.level = 'member' THEN 'operations' ELSE COALESCE(v_pos.department, department) END,
      -- The Chairman and the CEOs run the workspace; those powers end with the position.
      role = CASE WHEN v_leads THEN 'admin' WHEN is_ceo THEN 'contributor' ELSE role END,
      is_ceo = v_leads
  WHERE id = p_user_id;
  PERFORM private.write_position_title(p_user_id);
  INSERT INTO public.org_events (member_id, actor_id, action, detail)
  VALUES (p_user_id, auth.uid(), CASE WHEN p_position_key IS NULL THEN 'removed' ELSE 'placed' END, v_title || COALESCE(' (' || v_branch || ')', ''));
  PERFORM public.record_user_notifications(ARRAY[p_user_id], 'position',
    CASE WHEN p_position_key IS NULL THEN 'Your position has changed' WHEN v_row.intern AND NOT v_intern AND v_row.position_key = p_position_key THEN 'You are no longer an intern. You are now ' || v_title
         WHEN v_intern THEN 'You are now an ' || v_title WHEN v_pos.level = 'member' OR v_pos.key LIKE '%\_member' THEN 'You are now a ' || v_title ELSE 'You are now ' || v_title END,
    CASE WHEN p_position_key IS NULL THEN 'You have no position at the moment.' ELSE 'Your unit is waiting for you in Chat.' END,
    '/#chat', NULL, 0);
  RETURN jsonb_build_object('user_id', p_user_id, 'title', v_title);
END;
$$;
REVOKE ALL ON FUNCTION public.set_member_position(UUID, TEXT, TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_member_position(UUID, TEXT, TEXT, BOOLEAN, BOOLEAN) TO authenticated;

-- An internship next to a permanent position; no key ends it.
CREATE OR REPLACE FUNCTION public.set_member_internship(p_user_id UUID, p_position_key TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.org_members;
  v_own public.org_positions;
  v_pos public.org_positions;
BEGIN
  v_row := private.org_begin_change(p_user_id);
  IF v_row.side_position_key IS NOT DISTINCT FROM p_position_key THEN
    RETURN;
  END IF;
  IF p_position_key IS NULL THEN
    PERFORM private.end_internship(p_user_id);
    PERFORM private.write_position_title(p_user_id);
    PERFORM public.record_user_notifications(ARRAY[p_user_id], 'position', 'Your internship has ended', 'Your own position stays as it is.', '/#department', NULL, 0);
    RETURN;
  END IF;
  SELECT * INTO v_own FROM public.org_positions WHERE key = v_row.position_key;
  SELECT * INTO v_pos FROM public.org_positions WHERE key = p_position_key;
  IF v_row.dismissed_at IS NOT NULL OR v_row.intern OR v_own.key IS NULL OR v_own.level NOT IN ('chief', 'head', 'staff') THEN
    RAISE EXCEPTION 'Only somebody with a permanent position in a department can be an intern next to it' USING ERRCODE = '22023';
  END IF;
  IF v_pos.key IS NULL THEN
    RAISE EXCEPTION 'No such position' USING ERRCODE = 'P0002';
  END IF;
  IF v_pos.level <> 'staff' OR v_pos.single_seat THEN
    RAISE EXCEPTION 'This position cannot be held as an intern' USING ERRCODE = '22023';
  END IF;
  IF v_pos.key = v_own.key THEN
    RAISE EXCEPTION 'They already hold this position' USING ERRCODE = '22023';
  END IF;
  IF v_own.level = 'chief' AND v_own.department = v_pos.department THEN
    RAISE EXCEPTION 'A chief cannot be an intern in the department they lead' USING ERRCODE = '22023';
  END IF;
  PERFORM private.end_internship(p_user_id);
  UPDATE public.org_members SET side_position_key = p_position_key, updated_at = now() WHERE user_id = p_user_id;
  PERFORM private.write_position_title(p_user_id);
  INSERT INTO public.org_events (member_id, actor_id, action, detail) VALUES (p_user_id, auth.uid(), 'intern_started', 'Intern ' || v_pos.title);
  PERFORM public.record_user_notifications(ARRAY[p_user_id], 'position', 'You are now also an Intern ' || v_pos.title,
    'You keep your own position. The department is open for you in Chat.', '/#chat', NULL, 0);
END;
$$;
REVOKE ALL ON FUNCTION public.set_member_internship(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_member_internship(UUID, TEXT) TO authenticated;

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
  PERFORM private.end_internship(p_user_id);
  UPDATE public.org_members
  SET position_key = NULL, branch = NULL, interim = false, intern = false, single_seat = false, dismissed_at = now(), updated_at = now()
  WHERE user_id = p_user_id;
  UPDATE public.profiles SET position_title = 'Member', role = 'contributor', is_ceo = false WHERE id = p_user_id;
  UPDATE public.cli_api_keys SET is_active = false WHERE created_by = p_user_id AND is_active;
  UPDATE auth.users SET banned_until = TIMESTAMPTZ '2999-01-01 00:00:00+00', updated_at = now() WHERE id = p_user_id;
  DELETE FROM auth.sessions WHERE user_id = p_user_id;
  INSERT INTO public.org_events (member_id, actor_id, action, detail) VALUES (p_user_id, auth.uid(), 'dismissed', left(trim(p_reason), 500));
  PERFORM private.set_reapply(p_user_id, COALESCE(p_may_reapply, false));
END;
$$;

-- 5. What the pages read.
CREATE OR REPLACE FUNCTION public.org_chart()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles me WHERE me.id = auth.uid())
     OR EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = auth.uid() AND m.dismissed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Members only' USING ERRCODE = '42501';
  END IF;
  RETURN (WITH held AS (
    SELECT m.user_id, COALESCE(NULLIF(trim(pr.full_name), ''), 'Member') AS name, pr.avatar_url, m.position_key, m.branch, m.interim, m.intern,
           row_number() OVER (PARTITION BY m.position_key, m.branch ORDER BY m.interim, m.intern, pr.full_name, m.user_id) AS place,
           count(*) OVER (PARTITION BY m.position_key, m.branch) AS total
    FROM private.org_seats m JOIN public.profiles pr ON pr.id = m.user_id
  ) SELECT jsonb_build_object(
    'can_manage', (SELECT private.is_current_user_ceo()),
    'positions', (SELECT jsonb_agg(jsonb_build_object('key', p.key, 'title', p.title, 'level', p.level,
        'department', p.department, 'team', p.team, 'unit', p.unit, 'single_seat', p.single_seat) ORDER BY p.sort, p.title)
      FROM public.org_positions p),
    'people', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', h.user_id, 'name', h.name, 'avatar_url', h.avatar_url,
        'position_key', h.position_key, 'branch', h.branch, 'interim', h.interim, 'intern', h.intern) ORDER BY h.interim, h.intern, h.name), '[]'::JSONB)
      FROM held h WHERE h.place <= 30),
    'more', (SELECT COALESCE(jsonb_agg(jsonb_build_object('position_key', h.position_key, 'branch', h.branch, 'count', h.total - 30)), '[]'::JSONB)
      FROM held h WHERE h.place = 31)
  ));
END;
$function$;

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
             pr.position_title AS title, pr.created_at AS joined_at, m.position_key, m.branch, COALESCE(m.interim, false) AS interim, COALESCE(m.intern, false) AS intern, m.side_position_key, m.dismissed_at,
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

CREATE OR REPLACE FUNCTION public.conduct_people(
  p_search TEXT DEFAULT '', p_filter TEXT DEFAULT 'signed', p_limit INTEGER DEFAULT 50, p_offset INTEGER DEFAULT 0)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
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
             pr.position_title AS title, pr.created_at AS joined_at, m.position_key, m.branch, COALESCE(m.interim, false) AS interim, COALESCE(m.intern, false) AS intern, m.side_position_key,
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

CREATE OR REPLACE FUNCTION public.workspace_today(p_tz TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today DATE := (now() AT TIME ZONE p_tz)::DATE;
  v_led UUID[];
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    v_led := (SELECT private.led_people_ids());
    IF cardinality(v_led) = 0 THEN
      RETURN jsonb_build_object('scope', NULL);
    END IF;
    RETURN jsonb_build_object('scope', 'unit', 'people', cardinality(v_led),
      'present', (SELECT count(*) FROM public.work_attendance a WHERE a.attendance_date = v_today AND a.user_id = ANY (v_led)));
  END IF;
  RETURN (
    WITH people AS (
      SELECT pr.id, m.position_key, a.user_id IS NOT NULL AS present
      FROM public.profiles pr
      LEFT JOIN public.org_members m ON m.user_id = pr.id
      LEFT JOIN public.work_attendance a ON a.user_id = pr.id AND a.attendance_date = v_today
      WHERE m.dismissed_at IS NULL
    ), days AS (
      SELECT v_today - n AS day FROM generate_series(0, 8) n
    ), uploads AS (
      SELECT (u.created_at AT TIME ZONE p_tz)::DATE AS day, count(*) AS n
      FROM public.corpus_uploads u
      WHERE u.is_trashed = false AND u.status <> 'failed' AND u.created_at >= ((v_today - 8)::TIMESTAMP AT TIME ZONE p_tz)
      GROUP BY 1
    ), ideas AS (
      SELECT f.title, f.created_at FROM public.workspace_feedback f WHERE f.status IN ('open', 'in_review')
    )
    SELECT jsonb_build_object(
      'scope', 'all',
      'people', (SELECT count(*) FROM people),
      'present', (SELECT count(*) FROM people WHERE present),
      'units', (SELECT COALESCE(jsonb_agg(jsonb_build_object('key', g.unit, 'members', g.members, 'present', g.present) ORDER BY g.members DESC, g.unit), '[]'::JSONB)
                FROM (SELECT s.unit, count(DISTINCT s.user_id) AS members, count(DISTINCT s.user_id) FILTER (WHERE e.present) AS present
                      FROM private.org_seats s JOIN people e ON e.id = s.user_id WHERE s.unit IS NOT NULL GROUP BY s.unit) g),
      'uploads', (SELECT jsonb_agg(jsonb_build_object('day', d.day, 'count', COALESCE(u.n, 0)) ORDER BY d.day) FROM days d LEFT JOIN uploads u ON u.day = d.day),
      'unplaced', (SELECT count(*) FROM people WHERE position_key IS NULL),
      'join_requests', (SELECT count(*) FROM public.department_shift_requests r WHERE r.status = 'pending'),
      'feedback', (SELECT count(*) FROM ideas),
      'feedback_title', (SELECT i.title FROM ideas i ORDER BY i.created_at DESC LIMIT 1)
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.department_overview(p_tz TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_ceo BOOLEAN := (SELECT private.is_current_user_ceo());
  v_led TEXT := (SELECT private.my_led_unit());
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
      'my_request', (SELECT jsonb_build_object('to_department', r.to_department, 'reason', r.reason, 'created_at', r.created_at, 'as_intern', r.as_intern)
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
        FROM (SELECT d.id AS key, d.sort_order AS sort FROM public.departments d UNION ALL SELECT 'intelligence', 1000) u
        LEFT JOIN counts c ON c.unit = u.key LEFT JOIN waiting w ON w.unit = u.key),
      'requests', CASE WHEN v_ceo THEN (SELECT COALESCE(jsonb_agg(to_jsonb(q) ORDER BY q.created_at), '[]'::JSONB) FROM (
          SELECT r.id, r.requester_id, COALESCE(NULLIF(trim(pr.full_name), ''), 'Member') AS name, pr.avatar_url, r.from_department, r.to_department, r.reason, r.created_at, r.as_intern,
                 private.conduct_signed(r.requester_id) AS signed
          FROM public.department_shift_requests r JOIN public.profiles pr ON pr.id = r.requester_id
          WHERE r.status = 'pending' ORDER BY r.created_at LIMIT 200) q) ELSE '[]'::JSONB END,
      'unplaced', CASE WHEN v_ceo THEN (SELECT count(*) FROM public.profiles pr LEFT JOIN public.org_members m ON m.user_id = pr.id
                    WHERE m.dismissed_at IS NULL AND m.position_key IS NULL) END
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.department_people(p_unit TEXT, p_search TEXT, p_tz TEXT, p_offset INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_ceo BOOLEAN := (SELECT private.is_current_user_ceo());
  v_led_ids UUID[] := (SELECT private.led_people_ids());
  v_today DATE := (now() AT TIME ZONE p_tz)::DATE;
  v_like TEXT := '%' || replace(replace(replace(left(trim(COALESCE(p_search, '')), 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
BEGIN
  IF NOT v_ceo AND NOT COALESCE(p_unit = ANY ((SELECT private.my_units())::TEXT[]), false) THEN
    RAISE EXCEPTION 'This is not your department' USING ERRCODE = '42501';
  END IF;
  RETURN (
    WITH seats AS (
      -- One row per person, also with two positions in the same department.
      SELECT s.user_id AS id, COALESCE(NULLIF(trim(pr.full_name), ''), 'Member') AS name, pr.avatar_url,
             string_agg(CASE WHEN s.intern THEN 'Intern ' ELSE '' END || p.title, ' + ' ORDER BY s.side) AS title,
             (array_agg(s.level ORDER BY s.side))[1] AS level, (array_agg(s.special ORDER BY s.side))[1] AS unit, max(s.branch) AS branch,
             bool_and(s.intern) AS intern, (array_agg(p.sort ORDER BY s.side))[1] AS sort
      FROM private.org_seats s JOIN public.org_positions p ON p.key = s.position_key JOIN public.profiles pr ON pr.id = s.user_id
      WHERE s.unit = p_unit
      GROUP BY s.user_id, pr.full_name, pr.avatar_url
    ), found AS (
      SELECT e.*, (v_ceo OR e.id = v_uid OR e.id = ANY (v_led_ids)) AS seen,
             row_number() OVER (ORDER BY array_position(ARRAY['chief', 'head', 'staff', 'member'], e.level), e.intern, e.sort, e.name, e.id) AS place
      FROM seats e
      WHERE e.name ILIKE v_like OR e.title ILIKE v_like
    ), page AS (
      SELECT * FROM found ORDER BY place LIMIT 50 OFFSET GREATEST(COALESCE(p_offset, 0), 0)
    )
    SELECT jsonb_build_object(
      'total', (SELECT count(*) FROM found),
      'rows', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'avatar_url', g.avatar_url, 'title', g.title, 'level', g.level,
          'unit', g.unit, 'branch', g.branch, 'activity', CASE WHEN g.seen THEN (
            WITH ups AS (
              SELECT (u.created_at AT TIME ZONE p_tz)::DATE AS day, count(*) AS n FROM public.corpus_uploads u
              WHERE u.uploaded_by = g.id AND u.is_trashed = false AND u.status <> 'failed' AND u.created_at > now() - interval '31 days' GROUP BY 1
            ), att AS (
              SELECT a.attendance_date AS day, a.status FROM public.work_attendance a WHERE a.user_id = g.id AND a.attendance_date > v_today - 30
            )
            SELECT jsonb_build_object(
              'today', (SELECT a.status FROM att a WHERE a.day = v_today),
              'active_days', (SELECT count(*) FROM (SELECT day FROM ups WHERE day > v_today - 30 UNION SELECT day FROM att) d),
              'uploads', (SELECT COALESCE(sum(n), 0) FROM ups WHERE day > v_today - 30),
              'accepted', (SELECT count(*) FROM public.work_tasks t WHERE t.submitted_by = g.id AND t.status = 'accepted' AND t.created_at > now() - interval '30 days'),
              'waiting', (SELECT count(*) FROM public.work_tasks t WHERE t.submitted_by = g.id AND t.status IN ('submitted', 'in_review')))
          ) END) ORDER BY g.place), '[]'::JSONB) FROM page g)
    )
  );
END;
$$;

-- 6. Asking for an internship, next to asking to move.
DROP FUNCTION IF EXISTS public.request_department(TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.request_department(p_department TEXT, p_reason TEXT, p_as_intern BOOLEAN DEFAULT false)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_from TEXT := (SELECT private.my_unit());
  v_name TEXT;
  v_label TEXT;
  v_to UUID[];
  v_intern BOOLEAN := COALESCE(p_as_intern, false);
  v_own private.org_seats;
BEGIN
  SELECT COALESCE(NULLIF(trim(p.full_name), ''), 'Member') INTO v_name FROM public.profiles p
  WHERE p.id = v_uid AND NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = v_uid AND m.dismissed_at IS NOT NULL);
  IF v_name IS NULL THEN
    RAISE EXCEPTION 'Members only' USING ERRCODE = '42501';
  END IF;
  SELECT d.name INTO v_label FROM public.departments d WHERE d.id = p_department;
  IF v_label IS NULL THEN
    RAISE EXCEPTION 'No such department' USING ERRCODE = '22023';
  END IF;
  IF v_intern THEN
    SELECT * INTO v_own FROM private.org_seats s WHERE s.user_id = v_uid AND NOT s.side;
    IF v_own.user_id IS NULL OR v_own.intern OR v_own.level NOT IN ('chief', 'head', 'staff') THEN
      RAISE EXCEPTION 'Only somebody with a permanent position can be an intern next to it' USING ERRCODE = '22023';
    ELSIF v_own.level = 'chief' AND v_from = p_department THEN
      RAISE EXCEPTION 'You lead this department' USING ERRCODE = '22023';
    ELSIF EXISTS (SELECT 1 FROM private.org_seats s WHERE s.user_id = v_uid AND s.side) THEN
      RAISE EXCEPTION 'You already have an internship' USING ERRCODE = '22023';
    END IF;
  ELSIF v_from = p_department THEN
    RAISE EXCEPTION 'You are already in %', v_label USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.org_members m JOIN public.org_positions p ON p.key = m.position_key
             WHERE m.user_id = v_uid AND p.level IN ('chairman', 'vice_chairman', 'director', 'ceo')) THEN
    RAISE EXCEPTION 'The board and the CEOs belong to no department' USING ERRCODE = '22023';
  END IF;
  BEGIN
    INSERT INTO public.department_shift_requests (requester_id, requester_name, from_department, to_department, reason, as_intern)
    VALUES (v_uid, v_name, NULLIF(v_from, 'intelligence'), p_department, left(trim(COALESCE(p_reason, '')), 1000), v_intern);
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'You already have a request waiting' USING ERRCODE = '23505';
  END;
  SELECT array_agg(p.id) INTO v_to FROM public.profiles p
  WHERE p.is_ceo AND EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = p.id AND f.status::TEXT = 'verified');
  -- NULL would mean everybody.
  IF cardinality(v_to) > 0 THEN
    PERFORM public.record_user_notifications(v_to, 'position', v_name || CASE WHEN v_intern THEN ' wants to be an intern in ' ELSE ' wants to join ' END || v_label, left(trim(COALESCE(p_reason, '')), 200), '/#department', NULL, 0);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.request_department(TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_department(TEXT, TEXT, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION private.settle_department_request()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_own TEXT := (SELECT p.department FROM public.org_positions p WHERE p.key = NEW.position_key);
  v_side TEXT := (SELECT p.department FROM public.org_positions p WHERE p.key = NEW.side_position_key);
  v_own_new BOOLEAN := TG_OP = 'INSERT' OR NEW.position_key IS DISTINCT FROM OLD.position_key;
BEGIN
  UPDATE public.department_shift_requests r
  SET status = CASE WHEN NEW.dismissed_at IS NULL AND r.to_department = CASE WHEN r.as_intern AND v_side IS NOT NULL THEN v_side ELSE v_own END THEN 'approved' ELSE 'declined' END,
      reviewed_by = auth.uid(), reviewed_at = now()
  WHERE r.requester_id = NEW.user_id AND r.status = 'pending'
    AND (NEW.dismissed_at IS NOT NULL
      -- Asked for an internship: answered by one, or by moving there for good.
      OR (r.as_intern AND (v_side IS NOT NULL OR (v_own_new AND r.to_department = v_own)) AND NOT (r.from_department = r.to_department AND v_side IS NULL))
      -- Asked to move: a plain Member position without a department answers nothing.
      OR (NOT r.as_intern AND v_own_new AND NEW.position_key IS NOT NULL AND NEW.position_key <> 'member'));
  RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER trg_org_members_settle AFTER INSERT OR UPDATE OF position_key, side_position_key, dismissed_at ON public.org_members
  FOR EACH ROW EXECUTE FUNCTION private.settle_department_request();
