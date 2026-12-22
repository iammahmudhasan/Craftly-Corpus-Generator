-- The Work section (docs/decisions/0029): a request reaches somebody who can decide it, a reviewer
-- can say what to change, attendance is stamped by the database, and a member's days are counted
-- from all of their own uploads. Safe to run twice.
SET lock_timeout = '3s';

-- 1. What the reviewer wants changed.
ALTER TABLE public.work_tasks ADD COLUMN IF NOT EXISTS review_note TEXT NOT NULL DEFAULT '';
ALTER TABLE public.work_tasks DROP CONSTRAINT IF EXISTS work_tasks_review_note_length;
ALTER TABLE public.work_tasks ADD CONSTRAINT work_tasks_review_note_length CHECK (char_length(review_note) <= 1000);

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

-- 2. Who is told about a request: the chief of the unit, or else the CEOs and the chairman. Only
-- people with a working authenticator, because nobody else can decide anything yet.
CREATE OR REPLACE FUNCTION private.org_approvers(p_user UUID)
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
    FROM public.org_members m
    JOIN public.org_positions mp ON mp.key = m.position_key AND mp.level IN ('head', 'staff')
    JOIN public.org_members c ON c.branch = m.branch
    JOIN public.org_positions cp ON cp.key = c.position_key AND cp.level = 'chief' AND cp.department = mp.department
    JOIN able a ON a.user_id = c.user_id
    WHERE m.user_id = p_user
  )
  SELECT COALESCE(
    (SELECT array_agg(user_id) FROM chief),
    (SELECT array_agg(p.id) FROM public.profiles p JOIN able a ON a.user_id = p.id WHERE p.is_ceo),
    '{}'::UUID[]);
$$;
REVOKE ALL ON FUNCTION private.org_approvers(UUID) FROM PUBLIC, anon, authenticated;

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
    v_approvers := private.org_approvers(v_member);
    -- An empty list must not reach record_user_notifications as NULL: that means everybody.
    IF cardinality(v_approvers) > 0 THEN
      PERFORM public.record_user_notifications(v_approvers, 'work',
        v_name || CASE WHEN v_task THEN ' submitted work' ELSE ' asked for leave' END,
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

-- 3. Attendance: the name, the department and the time come from the database, and a day can only be
-- marked while it is today somewhere on earth. The CEO may still correct an older day's status.
CREATE OR REPLACE FUNCTION private.stamp_work_attendance()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_status TEXT := NEW.status;
  v_note TEXT := NEW.note;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    NEW := OLD;
    NEW.status := v_status;
    NEW.note := trim(v_note);
    IF NEW.user_id IS DISTINCT FROM (SELECT auth.uid()) THEN
      RETURN NEW;
    END IF;
  ELSE
    SELECT COALESCE(NULLIF(trim(p.full_name), ''), 'Member'), COALESCE(p.department, 'operations')
    INTO NEW.user_name, NEW.department_id
    FROM public.profiles p
    WHERE p.id = NEW.user_id;
    NEW.note := trim(v_note);
    NEW.marked_at := now();
  END IF;
  IF NEW.attendance_date NOT BETWEEN ((now() - interval '12 hours') AT TIME ZONE 'UTC')::DATE
                                 AND ((now() + interval '14 hours') AT TIME ZONE 'UTC')::DATE THEN
    RAISE EXCEPTION 'Attendance can only be marked for today.' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER trg_work_attendance_stamp BEFORE INSERT OR UPDATE ON public.work_attendance
  FOR EACH ROW EXECUTE FUNCTION private.stamp_work_attendance();

-- 4. The caller's own upload days, in their own time zone. The page only holds the newest 150
-- uploads, and for a CEO those are everybody's.
CREATE OR REPLACE FUNCTION public.my_upload_days(p_tz TEXT)
RETURNS TABLE (day DATE, uploads INTEGER, finished INTEGER)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT (u.created_at AT TIME ZONE p_tz)::DATE,
         count(*)::INTEGER,
         (count(*) FILTER (WHERE u.status = 'completed' OR u.training_status = 'completed' OR u.quality_status = 'quality_passed'))::INTEGER
  FROM public.corpus_uploads u
  WHERE u.uploaded_by = (SELECT auth.uid()) AND u.is_trashed = false AND u.status <> 'failed'
  GROUP BY 1
  ORDER BY 1 DESC
  LIMIT 400;
$$;
REVOKE ALL ON FUNCTION public.my_upload_days(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_upload_days(TEXT) TO authenticated, service_role;
