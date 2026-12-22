-- The Department page (docs/decisions/0030): who is in a department comes from the positions, not
-- from profiles.department, which says 'operations' for everyone without a place. A member asks to
-- join or move, a CEO places them, and that answers the request. Safe to run twice.
SET lock_timeout = '3s';

-- 1. The caller's own unit, and the unit they lead. Called once per statement, never per row.
CREATE OR REPLACE FUNCTION private.my_unit()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE WHEN p.unit = 'intelligence' THEN 'intelligence' ELSE p.department END
  FROM public.org_members m JOIN public.org_positions p ON p.key = m.position_key
  WHERE m.user_id = (SELECT auth.uid()) AND m.dismissed_at IS NULL;
$$;
CREATE OR REPLACE FUNCTION private.my_led_unit()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.department
  FROM public.org_members m JOIN public.org_positions p ON p.key = m.position_key AND p.level = 'chief'
  WHERE m.user_id = (SELECT auth.uid()) AND m.dismissed_at IS NULL
    AND COALESCE((SELECT auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    AND (SELECT private.conduct_signed((SELECT auth.uid())));
$$;
REVOKE ALL ON FUNCTION private.my_unit() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.my_led_unit() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.my_unit() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.my_led_unit() TO authenticated, service_role;

CREATE INDEX IF NOT EXISTS idx_work_tasks_waiting ON public.work_tasks (submitted_by) WHERE status IN ('submitted', 'in_review');
CREATE INDEX IF NOT EXISTS idx_work_leave_waiting ON public.work_leave_requests (requester_id) WHERE status = 'pending';

-- 2. Projects and blockers. Everyone in the department reads them and can report a blocker; the
-- chief and the CEOs change them.
ALTER TABLE public.department_resources DROP CONSTRAINT IF EXISTS department_resources_text_length;
ALTER TABLE public.department_resources ADD CONSTRAINT department_resources_text_length
  CHECK (char_length(title) BETWEEN 1 AND 160 AND char_length(summary) <= 2000 AND char_length(COALESCE(owner_name, '')) <= 120);

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT policyname, tablename FROM pg_policies
           WHERE schemaname = 'public' AND tablename IN ('department_resources', 'department_playbooks')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END $$;
CREATE POLICY "Department reads its items, CEO all" ON public.department_resources FOR SELECT TO authenticated
  USING ((SELECT private.is_current_user_ceo()) OR department_id = (SELECT private.my_unit()));
CREATE POLICY "Chief and CEO add items, members report blockers" ON public.department_resources FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_current_user_ceo()) OR department_id = (SELECT private.my_led_unit())
    OR (department_id = (SELECT private.my_unit()) AND resource_type = 'blockers' AND status = 'open'));
CREATE POLICY "Chief and CEO change items" ON public.department_resources FOR UPDATE TO authenticated
  USING ((SELECT private.is_current_user_ceo()) OR department_id = (SELECT private.my_led_unit()))
  WITH CHECK ((SELECT private.is_current_user_ceo()) OR department_id = (SELECT private.my_led_unit()));
CREATE POLICY "Chief and CEO remove items" ON public.department_resources FOR DELETE TO authenticated
  USING ((SELECT private.is_current_user_ceo()) OR department_id = (SELECT private.my_led_unit()));

CREATE POLICY "Department reads its handbook, CEO all" ON public.department_playbooks FOR SELECT TO authenticated
  USING ((SELECT private.is_current_user_ceo()) OR department_id = (SELECT private.my_unit()));
CREATE POLICY "Chief and CEO add the handbook" ON public.department_playbooks FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_current_user_ceo()) OR department_id = (SELECT private.my_led_unit()));
CREATE POLICY "Chief and CEO replace the handbook" ON public.department_playbooks FOR UPDATE TO authenticated
  USING ((SELECT private.is_current_user_ceo()) OR department_id = (SELECT private.my_led_unit()))
  WITH CHECK ((SELECT private.is_current_user_ceo()) OR department_id = (SELECT private.my_led_unit()));

DROP POLICY IF EXISTS "CEO reads all playbook PDFs or member reads assigned department" ON storage.objects;
DROP POLICY IF EXISTS "CEO or department admins upload playbook PDFs" ON storage.objects;
DROP POLICY IF EXISTS "CEO or department admins update playbook PDFs" ON storage.objects;
DROP POLICY IF EXISTS "CEO or department admins delete playbook PDFs" ON storage.objects;
DROP POLICY IF EXISTS "Department reads its handbook PDF, CEO all" ON storage.objects;
DROP POLICY IF EXISTS "Chief and CEO upload the handbook PDF" ON storage.objects;
DROP POLICY IF EXISTS "Chief and CEO replace the handbook PDF" ON storage.objects;
CREATE POLICY "Department reads its handbook PDF, CEO all" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'department-playbooks' AND ((SELECT private.is_current_user_ceo())
    OR (storage.foldername(name))[1] = (SELECT private.my_unit())));
CREATE POLICY "Chief and CEO upload the handbook PDF" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'department-playbooks' AND name !~ '(^|/)\.\.(/|$)' AND name ~* '\.pdf$'
    AND ((SELECT private.is_current_user_ceo()) OR (storage.foldername(name))[1] = (SELECT private.my_led_unit())));
CREATE POLICY "Chief and CEO replace the handbook PDF" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'department-playbooks' AND ((SELECT private.is_current_user_ceo())
    OR (storage.foldername(name))[1] = (SELECT private.my_led_unit())))
  WITH CHECK (bucket_id = 'department-playbooks' AND name !~ '(^|/)\.\.(/|$)' AND name ~* '\.pdf$'
    AND ((SELECT private.is_current_user_ceo()) OR (storage.foldername(name))[1] = (SELECT private.my_led_unit())));

-- Who wrote an item comes from the database; a blocker carries the name of its reporter.
CREATE OR REPLACE FUNCTION private.stamp_department_item()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  NEW.updated_at := now();
  IF TG_OP = 'UPDATE' THEN
    NEW.department_id := OLD.department_id;
    NEW.resource_type := OLD.resource_type;
    NEW.owner_id := OLD.owner_id;
    NEW.created_at := OLD.created_at;
    RETURN NEW;
  END IF;
  NEW.owner_id := (SELECT auth.uid());
  NEW.created_at := now();
  IF NEW.resource_type = 'blockers' THEN
    SELECT COALESCE(NULLIF(trim(p.full_name), ''), 'Member') INTO NEW.owner_name FROM public.profiles p
    WHERE p.id = NEW.owner_id;
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER trg_department_resources_stamp BEFORE INSERT OR UPDATE ON public.department_resources
  FOR EACH ROW EXECUTE FUNCTION private.stamp_department_item();

CREATE OR REPLACE FUNCTION private.notify_department_blocker()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_to UUID[] := private.org_approvers(NEW.owner_id);
BEGIN
  IF cardinality(v_to) > 0 THEN
    PERFORM public.record_user_notifications(v_to, 'work', COALESCE(NEW.owner_name, 'A member') || ' reported a blocker', left(NEW.title, 200), '/#department', NULL, 0);
  END IF;
  RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER trg_department_resources_blocker AFTER INSERT ON public.department_resources
  FOR EACH ROW WHEN (NEW.resource_type = 'blockers' AND NEW.owner_id IS NOT NULL) EXECUTE FUNCTION private.notify_department_blocker();

-- 3. Asking to join or move. from_department is empty for someone without a place. Everything goes
-- through the functions below; approving is placing the member.
ALTER TABLE public.department_shift_requests ALTER COLUMN from_department DROP NOT NULL;
DROP POLICY IF EXISTS "Users submit own pending shift request" ON public.department_shift_requests;
DROP POLICY IF EXISTS "CEO reviews shift requests or requester cancels pending" ON public.department_shift_requests;
CREATE UNIQUE INDEX IF NOT EXISTS one_waiting_department_request ON public.department_shift_requests (requester_id) WHERE status = 'pending';

CREATE OR REPLACE FUNCTION public.request_department(p_department TEXT, p_reason TEXT)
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
  IF v_from = p_department THEN
    RAISE EXCEPTION 'You are already in %', v_label USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.org_members m JOIN public.org_positions p ON p.key = m.position_key
             WHERE m.user_id = v_uid AND p.level IN ('chairman', 'vice_chairman', 'director', 'ceo')) THEN
    RAISE EXCEPTION 'The board and the CEOs belong to no department' USING ERRCODE = '22023';
  END IF;
  BEGIN
    INSERT INTO public.department_shift_requests (requester_id, requester_name, from_department, to_department, reason)
    VALUES (v_uid, v_name, NULLIF(v_from, 'intelligence'), p_department, left(trim(COALESCE(p_reason, '')), 1000));
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'You already have a request waiting' USING ERRCODE = '23505';
  END;
  SELECT array_agg(p.id) INTO v_to FROM public.profiles p
  WHERE p.is_ceo AND EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = p.id AND f.status::TEXT = 'verified');
  -- NULL would mean everybody.
  IF cardinality(v_to) > 0 THEN
    PERFORM public.record_user_notifications(v_to, 'position', v_name || ' wants to join ' || v_label, left(trim(COALESCE(p_reason, '')), 200), '/#department', NULL, 0);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_department_request()
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.department_shift_requests SET status = 'cancelled' WHERE requester_id = (SELECT auth.uid()) AND status = 'pending';
$$;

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
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO decides this' USING ERRCODE = '42501';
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

-- Placing a member answers their request, from this page or from People.
CREATE OR REPLACE FUNCTION private.settle_department_request()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_department TEXT;
BEGIN
  SELECT p.department INTO v_department FROM public.org_positions p WHERE p.key = NEW.position_key;
  IF NEW.dismissed_at IS NULL AND v_department IS NULL AND NEW.position_key IS NOT DISTINCT FROM 'member' THEN
    RETURN NULL;
  END IF;
  IF NEW.dismissed_at IS NOT NULL OR NEW.position_key IS NOT NULL THEN
    UPDATE public.department_shift_requests r
    SET status = CASE WHEN r.to_department = v_department THEN 'approved' ELSE 'declined' END, reviewed_by = auth.uid(), reviewed_at = now()
    WHERE r.requester_id = NEW.user_id AND r.status = 'pending';
  END IF;
  RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER trg_org_members_settle AFTER INSERT OR UPDATE OF position_key, dismissed_at ON public.org_members
  FOR EACH ROW EXECUTE FUNCTION private.settle_department_request();

-- 4. All departments at a glance. Numbers only for the CEOs, and for a chief about their own side.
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
  v_led_ids UUID[] := (SELECT private.led_member_ids());
  v_today DATE := (now() AT TIME ZONE p_tz)::DATE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles me WHERE me.id = v_uid)
     OR EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = v_uid AND m.dismissed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Members only' USING ERRCODE = '42501';
  END IF;
  RETURN (
    WITH people AS (
      SELECT m.user_id, m.branch, p.key, p.title, p.level, CASE WHEN p.unit = 'intelligence' THEN 'intelligence' ELSE p.department END AS unit,
             (v_ceo OR m.user_id = ANY (v_led_ids)) AS seen
      FROM public.org_members m JOIN public.org_positions p ON p.key = m.position_key
      WHERE p.department IS NOT NULL OR p.unit = 'intelligence'
    ), counts AS (
      SELECT unit, count(*) AS members,
             count(*) FILTER (WHERE seen AND EXISTS (SELECT 1 FROM public.work_attendance a WHERE a.user_id = people.user_id AND a.attendance_date = v_today)) AS present,
             count(*) FILTER (WHERE seen) AS seen
      FROM people GROUP BY unit
    ), waiting AS (
      SELECT unit, sum(n) AS n FROM (
        SELECT p.unit, count(*) AS n FROM public.work_tasks t JOIN people p ON p.user_id = t.submitted_by AND p.seen WHERE t.status IN ('submitted', 'in_review') GROUP BY 1
        UNION ALL
        SELECT p.unit, count(*) FROM public.work_leave_requests l JOIN people p ON p.user_id = l.requester_id AND p.seen WHERE l.status = 'pending' GROUP BY 1
      ) w GROUP BY unit
    )
    SELECT jsonb_build_object(
      'can_manage', v_ceo,
      'my_unit', (SELECT private.my_unit()),
      'led_unit', v_led,
      'my_request', (SELECT jsonb_build_object('to_department', r.to_department, 'reason', r.reason, 'created_at', r.created_at)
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
          SELECT r.id, r.requester_id, COALESCE(NULLIF(trim(pr.full_name), ''), 'Member') AS name, pr.avatar_url, r.from_department, r.to_department, r.reason, r.created_at,
                 private.conduct_signed(r.requester_id) AS signed
          FROM public.department_shift_requests r JOIN public.profiles pr ON pr.id = r.requester_id
          WHERE r.status = 'pending' ORDER BY r.created_at LIMIT 200) q) ELSE '[]'::JSONB END,
      'unplaced', CASE WHEN v_ceo THEN (SELECT count(*) FROM public.profiles pr LEFT JOIN public.org_members m ON m.user_id = pr.id
                    WHERE m.dismissed_at IS NULL AND m.position_key IS NULL) END
    )
  );
END;
$$;

-- 5. The people of one unit, 50 at a time: the lead first, then by position.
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
  v_led_ids UUID[] := (SELECT private.led_member_ids());
  v_today DATE := (now() AT TIME ZONE p_tz)::DATE;
  v_like TEXT := '%' || replace(replace(replace(left(trim(COALESCE(p_search, '')), 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
BEGIN
  IF NOT v_ceo AND (SELECT private.my_unit()) IS DISTINCT FROM p_unit THEN
    RAISE EXCEPTION 'This is not your department' USING ERRCODE = '42501';
  END IF;
  RETURN (
    WITH found AS (
      SELECT m.user_id AS id, COALESCE(NULLIF(trim(pr.full_name), ''), 'Member') AS name, pr.avatar_url, p.title, p.level, p.unit, m.branch,
             (v_ceo OR m.user_id = v_uid OR m.user_id = ANY (v_led_ids)) AS seen,
             row_number() OVER (ORDER BY array_position(ARRAY['chief', 'head', 'staff', 'member'], p.level), p.sort, pr.full_name, m.user_id) AS place
      FROM public.org_members m
      JOIN public.org_positions p ON p.key = m.position_key AND (CASE WHEN p.unit = 'intelligence' THEN 'intelligence' ELSE p.department END) = p_unit
      JOIN public.profiles pr ON pr.id = m.user_id
      WHERE pr.full_name ILIKE v_like OR p.title ILIKE v_like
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

-- 6. One row of the people database, to open a member's record from another page.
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
      'interim', COALESCE(m.interim, false),
      'status', CASE WHEN m.dismissed_at IS NOT NULL THEN 'dismissed' WHEN m.position_key = 'member' THEN 'member' WHEN m.position_key IS NOT NULL THEN 'placed' ELSE 'waiting' END,
      'signed_version', s.version, 'signed_at', s.signed_at, 'legal_name', s.legal_name)
    FROM public.profiles pr
    LEFT JOIN public.org_members m ON m.user_id = pr.id
    LEFT JOIN LATERAL (SELECT c.version, c.signed_at, c.legal_name FROM public.conduct_signatures c WHERE c.user_id = pr.id ORDER BY c.version DESC LIMIT 1) s ON true
    WHERE pr.id = p_user_id
  );
END;
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['request_department(TEXT, TEXT)', 'cancel_department_request()', 'decline_department_request(UUID)',
                           'department_overview(TEXT)', 'department_people(TEXT, TEXT, TEXT, INTEGER)', 'org_person(UUID)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', f);
  END LOOP;
END $$;
