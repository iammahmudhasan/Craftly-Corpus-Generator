-- Requests to join a department go to its chief and head, and they give the position (docs/decisions/0044).
-- Until now only the CEOs could answer. They still can, for every department, and they are told when a
-- department has no chief on that side. Safe to run twice.
SET lock_timeout = '3s';

-- The side (male or female) decides whose request it is; somebody without a position says it when asking.
-- A team inside the department can be asked for: the Specialized Security Team of Operations.
ALTER TABLE public.department_shift_requests ADD COLUMN IF NOT EXISTS branch TEXT CHECK (branch IN ('male', 'female'));
ALTER TABLE public.department_shift_requests ADD COLUMN IF NOT EXISTS team TEXT CHECK (team IN ('security'));
-- The old rule refused every request inside the own department, also an internship there.
ALTER TABLE public.department_shift_requests DROP CONSTRAINT IF EXISTS department_shift_requests_check;
ALTER TABLE public.department_shift_requests ADD CONSTRAINT department_shift_requests_check
  CHECK (to_department IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations')
    AND (to_department <> from_department OR as_intern OR team IS NOT NULL));
UPDATE public.department_shift_requests r SET branch = m.branch
FROM public.org_members m WHERE m.user_id = r.requester_id AND r.status = 'pending' AND r.branch IS NULL AND m.branch IS NOT NULL;

-- Who decides on a request besides the CEOs: the chief and the head of that department and side who can act
-- (second sign-in step, signed Code of Conduct). A request without a side is for both sides. Moving a chief, a
-- head, a team lead or somebody of the Intelligence team stays with the CEOs; an internship moves nobody.
CREATE OR REPLACE FUNCTION private.join_request_leads(p_requester UUID, p_department TEXT, p_branch TEXT, p_as_intern BOOLEAN)
RETURNS UUID[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(array_agg(c.user_id ORDER BY c.level, c.user_id), '{}')
  FROM private.org_seats c
  WHERE c.unit = p_department AND c.level IN ('chief', 'head') AND NOT c.side
    AND (p_branch IS NULL OR c.branch = p_branch)
    AND c.user_id <> p_requester
    AND private.conduct_signed(c.user_id)
    AND EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = c.user_id AND f.status::TEXT = 'verified')
    AND (p_as_intern OR NOT EXISTS (
      SELECT 1 FROM private.org_seats o JOIN public.org_positions p ON p.key = o.position_key
      WHERE o.user_id = p_requester AND NOT o.side AND (o.level NOT IN ('staff', 'member') OR p.single_seat OR o.special = 'intelligence')));
$$;
REVOKE ALL ON FUNCTION private.join_request_leads(UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;

-- The side the Head of Security Team looks after: they see who asks for their team, the chief and the head decide.
CREATE OR REPLACE FUNCTION private.my_security_side()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT s.branch FROM private.org_seats s
  WHERE s.user_id = (SELECT auth.uid()) AND s.position_key = 'operations_security_team_lead'
    AND COALESCE((SELECT auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    AND (SELECT private.conduct_signed((SELECT auth.uid())));
$$;
REVOKE ALL ON FUNCTION private.my_security_side() FROM PUBLIC, anon, authenticated;

-- Names and positions, as shown to the one who asked and to the CEOs.
CREATE OR REPLACE FUNCTION private.names_of(p_people UUID[])
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('name', COALESCE(NULLIF(trim(pr.full_name), ''), 'Member'), 'title', pr.position_title)
    ORDER BY array_position(p_people, pr.id)), '[]'::JSONB)
  FROM public.profiles pr WHERE pr.id = ANY (p_people);
$$;
REVOKE ALL ON FUNCTION private.names_of(UUID[]) FROM PUBLIC, anon, authenticated;

-- Giving a position, once it is clear that the caller may. p_row is the member, locked.
CREATE OR REPLACE FUNCTION private.place_member(p_row public.org_members, p_position_key TEXT, p_branch TEXT, p_interim BOOLEAN, p_intern BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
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
    CASE WHEN p_position_key IS NULL THEN 'Your position has changed' WHEN p_row.intern AND NOT v_intern AND p_row.position_key = p_position_key THEN 'You are no longer an intern. You are now ' || v_title
         WHEN v_intern THEN 'You are now an ' || v_title WHEN v_pos.level = 'member' OR v_pos.key LIKE '%\_member' THEN 'You are now a ' || v_title ELSE 'You are now ' || v_title END,
    CASE WHEN p_position_key IS NULL THEN 'You have no position at the moment.' ELSE 'Your unit is waiting for you in Chat.' END,
    '/#chat', NULL, 0);
  RETURN jsonb_build_object('user_id', p_row.user_id, 'title', v_title);
END;
$$;
REVOKE ALL ON FUNCTION private.place_member(public.org_members, TEXT, TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.set_member_position(p_user_id UUID, p_position_key TEXT, p_branch TEXT DEFAULT NULL, p_interim BOOLEAN DEFAULT false, p_intern BOOLEAN DEFAULT false)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN private.place_member(private.org_begin_change(p_user_id), p_position_key, p_branch, p_interim, p_intern);
END;
$$;
REVOKE ALL ON FUNCTION public.set_member_position(UUID, TEXT, TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_member_position(UUID, TEXT, TEXT, BOOLEAN, BOOLEAN) TO authenticated, service_role;

-- The same for an internship next to the own position.
CREATE OR REPLACE FUNCTION private.place_intern(p_row public.org_members, p_position_key TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_own public.org_positions;
  v_pos public.org_positions;
BEGIN
  IF p_row.side_position_key IS NOT DISTINCT FROM p_position_key THEN
    RETURN;
  END IF;
  IF p_position_key IS NULL THEN
    PERFORM private.end_internship(p_row.user_id);
    PERFORM private.write_position_title(p_row.user_id);
    PERFORM public.record_user_notifications(ARRAY[p_row.user_id], 'position', 'Your internship has ended', 'Your own position stays as it is.', '/#department', NULL, 0);
    RETURN;
  END IF;
  SELECT * INTO v_own FROM public.org_positions WHERE key = p_row.position_key;
  SELECT * INTO v_pos FROM public.org_positions WHERE key = p_position_key;
  IF p_row.dismissed_at IS NOT NULL OR p_row.intern OR v_own.key IS NULL OR v_own.level NOT IN ('chief', 'head', 'staff') THEN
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
  PERFORM private.end_internship(p_row.user_id);
  UPDATE public.org_members SET side_position_key = p_position_key, updated_at = now() WHERE user_id = p_row.user_id;
  PERFORM private.write_position_title(p_row.user_id);
  INSERT INTO public.org_events (member_id, actor_id, action, detail) VALUES (p_row.user_id, auth.uid(), 'intern_started', 'Intern ' || v_pos.title);
  PERFORM public.record_user_notifications(ARRAY[p_row.user_id], 'position', 'You are now also an Intern ' || v_pos.title,
    'You keep your own position. The department is open for you in Chat.', '/#chat', NULL, 0);
END;
$$;
REVOKE ALL ON FUNCTION private.place_intern(public.org_members, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.set_member_internship(p_user_id UUID, p_position_key TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.place_intern(private.org_begin_change(p_user_id), p_position_key);
END;
$$;
REVOKE ALL ON FUNCTION public.set_member_internship(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_member_internship(UUID, TEXT) TO authenticated, service_role;

-- The working position a chief or head chose, or an error: never a chief, a head or another department.
CREATE OR REPLACE FUNCTION private.led_position(p_position_key TEXT, p_unit TEXT)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_unit IS NULL THEN
    RAISE EXCEPTION 'Only the chief and the head of a department give positions in it' USING ERRCODE = '42501';
  ELSIF NOT EXISTS (SELECT 1 FROM public.org_positions p WHERE p.key = p_position_key AND p.department = p_unit AND p.level = 'staff') THEN
    RAISE EXCEPTION 'Choose a working position of your department' USING ERRCODE = '42501';
  END IF;
  RETURN p_position_key;
END;
$$;
REVOKE ALL ON FUNCTION private.led_position(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- A chief or head answers a request with a position in their department.
CREATE OR REPLACE FUNCTION public.place_applicant(p_request UUID, p_position_key TEXT, p_branch TEXT DEFAULT NULL, p_intern BOOLEAN DEFAULT false)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_unit TEXT := (SELECT private.my_led_unit());
  v_key TEXT := private.led_position(p_position_key, v_unit);
  v_ask public.department_shift_requests;
  v_row public.org_members;
  v_from TEXT;
  v_old UUID[];
BEGIN
  SELECT * INTO v_ask FROM public.department_shift_requests r WHERE r.id = p_request AND r.to_department = v_unit;
  IF v_ask.id IS NULL THEN
    RAISE EXCEPTION 'This request is not for your department' USING ERRCODE = '42501';
  END IF;
  -- The member first and then the request, as when a CEO places somebody, so two answers never wait for each other.
  INSERT INTO public.org_members (user_id) VALUES (v_ask.requester_id) ON CONFLICT (user_id) DO NOTHING;
  SELECT * INTO v_row FROM public.org_members WHERE user_id = v_ask.requester_id FOR UPDATE;
  SELECT * INTO v_ask FROM public.department_shift_requests r WHERE r.id = p_request FOR UPDATE;
  IF v_ask.status <> 'pending' THEN
    RAISE EXCEPTION 'This request was already decided' USING ERRCODE = '22023';
  ELSIF NOT (SELECT auth.uid()) = ANY (private.join_request_leads(v_ask.requester_id, v_ask.to_department, v_ask.branch, v_ask.as_intern)) THEN
    RAISE EXCEPTION 'A CEO decides on this request' USING ERRCODE = '42501';
  END IF;
  IF v_ask.as_intern THEN
    PERFORM private.place_intern(v_row, v_key);
    RETURN;
  END IF;
  SELECT p.department INTO v_from FROM public.org_positions p WHERE p.key = v_row.position_key;
  PERFORM private.place_member(v_row, v_key, COALESCE(v_row.branch, v_ask.branch, p_branch), false, p_intern);
  -- The department they leave hears of it.
  IF v_from <> v_unit THEN
    v_old := private.join_request_leads(v_ask.requester_id, v_from, v_row.branch, true);
    IF cardinality(v_old) > 0 THEN
      PERFORM public.record_user_notifications(v_old, 'position', v_ask.requester_name || ' moved to ' || (SELECT d.name FROM public.departments d WHERE d.id = v_unit),
        'They asked to move, and got a position there.', '/#department', NULL, 0);
    END IF;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.place_applicant(UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.place_applicant(UUID, TEXT, TEXT, BOOLEAN) TO authenticated, service_role;

-- A chief or head gives one of their own staff another working position in the department, or makes an intern
-- permanent. Taking a position off, moving elsewhere and removing somebody stay with the CEOs.
CREATE OR REPLACE FUNCTION public.change_staff_position(p_user_id UUID, p_position_key TEXT, p_intern BOOLEAN DEFAULT false)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_unit TEXT := (SELECT private.my_led_unit());
  v_key TEXT := private.led_position(p_position_key, v_unit);
  v_row public.org_members;
BEGIN
  SELECT * INTO v_row FROM public.org_members WHERE user_id = p_user_id FOR UPDATE;
  IF NOT p_user_id = ANY (private.led_member_ids()) OR NOT EXISTS (
    SELECT 1 FROM public.org_positions p WHERE p.key = v_row.position_key AND p.level = 'staff' AND p.department = v_unit) THEN
    RAISE EXCEPTION 'You change the positions of your own staff only' USING ERRCODE = '42501';
  END IF;
  IF v_row.position_key = v_key AND v_row.intern = COALESCE(p_intern, false) THEN
    RETURN;
  END IF;
  PERFORM private.place_member(v_row, v_key, v_row.branch, false, p_intern);
END;
$$;
REVOKE ALL ON FUNCTION public.change_staff_position(UUID, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_staff_position(UUID, TEXT, BOOLEAN) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.decline_department_request(p_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_member UUID;
  v_label TEXT;
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) AND NOT EXISTS (
    SELECT 1 FROM public.department_shift_requests r WHERE r.id = p_id AND r.to_department = (SELECT private.my_led_unit())
      AND (SELECT auth.uid()) = ANY (private.join_request_leads(r.requester_id, r.to_department, r.branch, r.as_intern))) THEN
    RAISE EXCEPTION 'The chief and the head of the department decide this, or a CEO' USING ERRCODE = '42501';
  END IF;
  UPDATE public.department_shift_requests r SET status = 'declined', reviewed_by = auth.uid(), reviewed_at = now()
  WHERE r.id = p_id AND r.status = 'pending'
  RETURNING r.requester_id, (SELECT d.name FROM public.departments d WHERE d.id = r.to_department) INTO v_member, v_label;
  IF v_member IS NULL THEN
    RAISE EXCEPTION 'This request was already decided' USING ERRCODE = '22023';
  END IF;
  PERFORM public.record_user_notifications(ARRAY[v_member], 'position', 'Your request to join ' || v_label || ' was declined', 'You can ask for another department.', '/#department', NULL, 0);
END;
$$;
REVOKE ALL ON FUNCTION public.decline_department_request(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decline_department_request(UUID) TO authenticated, service_role;

-- One function only: a second one with fewer arguments would leave open which is meant.
DROP FUNCTION IF EXISTS public.request_department(TEXT, TEXT, BOOLEAN);
CREATE OR REPLACE FUNCTION public.request_department(p_department TEXT, p_reason TEXT, p_as_intern BOOLEAN DEFAULT false, p_branch TEXT DEFAULT NULL, p_team TEXT DEFAULT NULL)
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
  v_branch TEXT;
  v_leads UUID[];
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
  IF p_team IS NOT NULL AND NOT (p_team = 'security' AND p_department = 'operations') THEN
    RAISE EXCEPTION 'No such team' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_own FROM private.org_seats s WHERE s.user_id = v_uid AND NOT s.side;
  v_branch := COALESCE(v_own.branch, CASE WHEN p_branch IN ('male', 'female') THEN p_branch END);
  IF v_intern THEN
    IF v_own.user_id IS NULL OR v_own.intern OR v_own.level NOT IN ('chief', 'head', 'staff') THEN
      RAISE EXCEPTION 'Only somebody with a permanent position can be an intern next to it' USING ERRCODE = '22023';
    ELSIF v_own.level = 'chief' AND v_from = p_department THEN
      RAISE EXCEPTION 'You lead this department' USING ERRCODE = '22023';
    ELSIF EXISTS (SELECT 1 FROM private.org_seats s WHERE s.user_id = v_uid AND s.side) THEN
      RAISE EXCEPTION 'You already have an internship' USING ERRCODE = '22023';
    END IF;
  ELSIF v_from = p_department AND (p_team IS NULL OR v_own.special = p_team) THEN
    RAISE EXCEPTION 'You are already in %', v_label USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.org_members m JOIN public.org_positions p ON p.key = m.position_key
             WHERE m.user_id = v_uid AND p.level IN ('chairman', 'vice_chairman', 'director', 'ceo')) THEN
    RAISE EXCEPTION 'The board and the CEOs belong to no department' USING ERRCODE = '22023';
  END IF;
  BEGIN
    INSERT INTO public.department_shift_requests (requester_id, requester_name, from_department, to_department, reason, as_intern, branch, team)
    VALUES (v_uid, v_name, NULLIF(v_from, 'intelligence'), p_department, left(trim(COALESCE(p_reason, '')), 1000), v_intern, v_branch, p_team);
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'You already have a request waiting' USING ERRCODE = '23505';
  END;
  -- The chief and the head hear of it, the CEOs while there is no chief, and the Head of Security Team of a request for the team.
  v_leads := private.join_request_leads(v_uid, p_department, v_branch, v_intern);
  SELECT array_agg(DISTINCT x) INTO v_to FROM (
    SELECT unnest(v_leads) AS x
    UNION ALL
    SELECT p.id FROM public.profiles p
    WHERE p.is_ceo AND EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = p.id AND f.status::TEXT = 'verified')
      AND NOT EXISTS (SELECT 1 FROM private.org_seats s WHERE s.user_id = ANY (v_leads) AND s.level = 'chief' AND NOT s.side)
    UNION ALL
    SELECT s.user_id FROM private.org_seats s
    WHERE p_team = 'security' AND s.position_key = 'operations_security_team_lead' AND s.user_id <> v_uid AND (v_branch IS NULL OR s.branch = v_branch)
  ) told;
  -- NULL would mean everybody.
  IF cardinality(v_to) > 0 THEN
    PERFORM public.record_user_notifications(v_to, 'position', v_name || CASE WHEN v_intern THEN ' wants to be an intern in ' ELSE ' wants to join ' END || CASE WHEN p_team = 'security' THEN 'the Security Team' ELSE v_label END, left(trim(COALESCE(p_reason, '')), 200), '/#department', NULL, 0);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.request_department(TEXT, TEXT, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_department(TEXT, TEXT, BOOLEAN, TEXT, TEXT) TO authenticated, service_role;

-- A position answers the request. A change inside the department somebody wants to leave does not.
CREATE OR REPLACE FUNCTION private.settle_department_request()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_own public.org_positions;
  v_side public.org_positions;
  v_own_new BOOLEAN := TG_OP = 'INSERT' OR NEW.position_key IS DISTINCT FROM OLD.position_key;
BEGIN
  SELECT * INTO v_own FROM public.org_positions p WHERE p.key = NEW.position_key;
  SELECT * INTO v_side FROM public.org_positions p WHERE p.key = NEW.side_position_key;
  UPDATE public.department_shift_requests r
  SET status = CASE WHEN NEW.dismissed_at IS NULL
        AND r.to_department = CASE WHEN r.as_intern AND v_side.key IS NOT NULL THEN v_side.department ELSE v_own.department END
        -- From Operations into the Security Team: only that team is a yes.
        AND (r.team IS NULL OR r.from_department IS DISTINCT FROM r.to_department OR r.team IN (v_own.unit, v_side.unit)) THEN 'approved' ELSE 'declined' END,
      reviewed_by = auth.uid(), reviewed_at = now()
  WHERE r.requester_id = NEW.user_id AND r.status = 'pending'
    AND (NEW.dismissed_at IS NOT NULL
      -- Asked for an internship: answered by one, or by moving there for good.
      OR (r.as_intern AND (v_side.key IS NOT NULL OR (v_own_new AND r.to_department = v_own.department)) AND NOT (r.from_department = r.to_department AND v_side.key IS NULL))
      -- Asked to move: a plain Member position without a department answers nothing.
      OR (NOT r.as_intern AND v_own_new AND NEW.position_key IS NOT NULL AND NEW.position_key <> 'member'
        AND NOT COALESCE(r.from_department = v_own.department AND r.to_department <> v_own.department, false)));
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.settle_department_request() FROM PUBLIC, anon, authenticated;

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
        FROM (SELECT d.id AS key, d.sort_order AS sort FROM public.departments d UNION ALL SELECT 'intelligence', 1000) u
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
REVOKE ALL ON FUNCTION public.department_overview(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.department_overview(TEXT) TO authenticated, service_role;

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
  v_staff_ids UUID[] := (SELECT private.led_member_ids());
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
          'unit', g.unit, 'branch', g.branch,
          -- What a chief or head can change: the working position of their own staff.
          'place', CASE WHEN g.id = ANY (v_staff_ids) THEN (SELECT jsonb_build_object('key', s.position_key, 'intern', s.intern) FROM private.org_seats s WHERE s.user_id = g.id AND NOT s.side AND s.level = 'staff' AND s.unit = p_unit) END,
          'activity', CASE WHEN g.seen THEN (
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
REVOKE ALL ON FUNCTION public.department_people(TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.department_people(TEXT, TEXT, TEXT, INTEGER) TO authenticated, service_role;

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
  v_uid UUID := auth.uid();
  v_unit TEXT;
  v_asked BIGINT := 0;
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    v_led := (SELECT private.led_people_ids());
    v_unit := (SELECT private.my_led_unit());
    IF v_unit IS NOT NULL THEN
      v_asked := (SELECT count(*) FROM public.department_shift_requests r WHERE r.status = 'pending' AND r.to_department = v_unit
        AND v_uid = ANY (private.join_request_leads(r.requester_id, r.to_department, r.branch, r.as_intern)));
    END IF;
    -- A chief without people yet still has requests to answer.
    IF cardinality(v_led) = 0 AND v_asked = 0 THEN
      RETURN jsonb_build_object('scope', NULL);
    END IF;
    RETURN jsonb_build_object('scope', 'unit', 'people', cardinality(v_led), 'join_requests', v_asked,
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
      -- What waits for a CEO: a department without a chief or head on that side, or no answer for three days.
      'join_requests', (SELECT count(*) FROM public.department_shift_requests r WHERE r.status = 'pending'
        AND (r.created_at < now() - interval '3 days' OR cardinality(private.join_request_leads(r.requester_id, r.to_department, r.branch, r.as_intern)) = 0)),
      'feedback', (SELECT count(*) FROM ideas),
      'feedback_title', (SELECT i.title FROM ideas i ORDER BY i.created_at DESC LIMIT 1)
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.workspace_today(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_today(TEXT) TO authenticated, service_role;
