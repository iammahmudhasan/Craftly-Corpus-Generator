-- A chief approves the work and the leave of their own unit: the head and staff of the same
-- department and side (docs/decisions/0025). A chief's own requests go to the CEO. The reviewer
-- changes the status only; names, departments and reviewers come from the database. Safe to run twice.
SET lock_timeout = '3s';

-- True when the caller is the chief of this member's unit. Uses today's positions, not the
-- department written on a request.
CREATE OR REPLACE FUNCTION private.leads_member(p_member TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((SELECT auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    AND EXISTS (
      SELECT 1
      FROM public.org_members c
      JOIN public.org_positions cp ON cp.key = c.position_key AND cp.level = 'chief'
      JOIN public.org_members m ON m.branch = c.branch AND m.user_id::TEXT = lower(p_member)
      JOIN public.org_positions mp ON mp.key = m.position_key AND mp.department = cp.department AND mp.level IN ('head', 'staff')
      WHERE c.user_id = (SELECT auth.uid())
    )
    AND private.conduct_signed((SELECT auth.uid()));
$$;
REVOKE ALL ON FUNCTION private.leads_member(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.leads_member(TEXT) TO authenticated, service_role;

DROP POLICY IF EXISTS "Users read own work tasks or CEO/dept admins read scoped" ON public.work_tasks;
DROP POLICY IF EXISTS "Members read own work tasks, chiefs their unit, CEO all" ON public.work_tasks;
CREATE POLICY "Members read own work tasks, chiefs their unit, CEO all" ON public.work_tasks FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = submitted_by OR (SELECT private.is_current_user_ceo()) OR private.leads_member(submitted_by::TEXT));
DROP POLICY IF EXISTS "CEO or dept admins review work tasks" ON public.work_tasks;
DROP POLICY IF EXISTS "Chiefs review their unit's work tasks, CEO all" ON public.work_tasks;
CREATE POLICY "Chiefs review their unit's work tasks, CEO all" ON public.work_tasks FOR UPDATE TO authenticated
  USING ((SELECT private.is_current_user_ceo()) OR private.leads_member(submitted_by::TEXT))
  WITH CHECK ((SELECT private.is_current_user_ceo()) OR private.leads_member(submitted_by::TEXT));

DROP POLICY IF EXISTS "Users read own leave requests or CEO/dept admins read scoped" ON public.work_leave_requests;
DROP POLICY IF EXISTS "Members read own leave, chiefs their unit, CEO all" ON public.work_leave_requests;
CREATE POLICY "Members read own leave, chiefs their unit, CEO all" ON public.work_leave_requests FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = requester_id OR (SELECT private.is_current_user_ceo()) OR private.leads_member(requester_id::TEXT));
DROP POLICY IF EXISTS "CEO/dept admins review leave requests or requester cancels" ON public.work_leave_requests;
DROP POLICY IF EXISTS "Chiefs decide their unit's leave, CEO all, requester cancels" ON public.work_leave_requests;
CREATE POLICY "Chiefs decide their unit's leave, CEO all, requester cancels" ON public.work_leave_requests FOR UPDATE TO authenticated
  USING (
    (SELECT private.is_current_user_ceo())
    OR (status = 'pending' AND ((SELECT auth.uid()) = requester_id OR private.leads_member(requester_id::TEXT)))
  )
  WITH CHECK (
    (SELECT private.is_current_user_ceo())
    OR ((SELECT auth.uid()) = requester_id AND status = 'cancelled')
    OR (status IN ('approved', 'declined') AND private.leads_member(requester_id::TEXT))
  );

DROP POLICY IF EXISTS "Chiefs read their unit's work attachments" ON storage.objects;
CREATE POLICY "Chiefs read their unit's work attachments" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'work-attachments' AND private.leads_member((storage.foldername(name))[1]));

-- Name and department of a new request; and on a review, only the status is taken from the browser.
CREATE OR REPLACE FUNCTION private.stamp_work_request()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_status TEXT := NEW.status;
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
    ELSE
      NEW.requester_name := COALESCE(v_name, 'Member');
    END IF;
    NEW.created_at := now();
    RETURN NEW;
  END IF;
  NEW := OLD;
  NEW.status := v_status;
  IF v_status <> 'cancelled' THEN
    NEW.reviewed_by := auth.uid();
    NEW.reviewed_at := now();
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER trg_work_tasks_stamp BEFORE INSERT OR UPDATE ON public.work_tasks
  FOR EACH ROW EXECUTE FUNCTION private.stamp_work_request();
CREATE OR REPLACE TRIGGER trg_work_leave_requests_stamp BEFORE INSERT OR UPDATE ON public.work_leave_requests
  FOR EACH ROW EXECUTE FUNCTION private.stamp_work_request();

-- Who decides for this member: the chief of the unit, or the side's CEO for a chief or an empty chief's seat.
CREATE OR REPLACE FUNCTION private.org_approver(p_user UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT a.user_id
  FROM public.org_members m
  JOIN public.org_positions mp ON mp.key = m.position_key AND mp.level IN ('chief', 'head', 'staff')
  JOIN public.org_members a ON a.branch = m.branch AND a.user_id <> m.user_id
  JOIN public.org_positions ap ON ap.key = a.position_key
    AND (ap.level = 'ceo' OR (ap.level = 'chief' AND mp.level <> 'chief' AND ap.department = mp.department))
  WHERE m.user_id = p_user
  ORDER BY (ap.level = 'chief') DESC, a.interim
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION private.org_approver(UUID) FROM PUBLIC, anon, authenticated;

-- Tells the approver about a new request, and the member about the decision.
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
  v_approver UUID;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_approver := private.org_approver(v_member);
    IF v_approver IS NOT NULL THEN
      PERFORM public.record_user_notifications(ARRAY[v_approver], 'work',
        v_name || CASE WHEN v_task THEN ' submitted work' ELSE ' asked for leave' END,
        CASE WHEN v_task THEN left(v_row ->> 'notes', 200) ELSE (v_row ->> 'start_date') || ' to ' || (v_row ->> 'end_date') END, '/#work', NULL, 0);
    END IF;
  ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('approved', 'declined', 'accepted', 'needs_revision')
        AND NEW.reviewed_by IS DISTINCT FROM v_member THEN
    PERFORM public.record_user_notifications(ARRAY[v_member], 'work',
      CASE NEW.status WHEN 'approved' THEN 'Your leave is approved' WHEN 'declined' THEN 'Your leave is declined'
                      WHEN 'accepted' THEN 'Your work is accepted' ELSE 'Your work needs changes' END, '', '/#work', NULL, 0);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.notify_work_request() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER trg_work_tasks_notify AFTER INSERT OR UPDATE OF status ON public.work_tasks
  FOR EACH ROW EXECUTE FUNCTION private.notify_work_request();
CREATE OR REPLACE TRIGGER trg_work_leave_requests_notify AFTER INSERT OR UPDATE OF status ON public.work_leave_requests
  FOR EACH ROW EXECUTE FUNCTION private.notify_work_request();
