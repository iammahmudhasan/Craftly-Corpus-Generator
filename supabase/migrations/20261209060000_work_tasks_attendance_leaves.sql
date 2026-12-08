-- ============================================================================
-- 16. Work Workspace: Tasks, Attendance Check-Ins, Leave Requests & Attachments
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.work_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submitted_by UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  submitter_name TEXT NOT NULL DEFAULT 'Member',
  department_id TEXT NOT NULL DEFAULT 'operations' CHECK (
    department_id IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations')
  ),
  notes TEXT NOT NULL DEFAULT '' CHECK (char_length(notes) <= 5000),
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (
    status IN ('submitted', 'in_review', 'accepted', 'needs_revision')
  ),
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_work_tasks_submitted_by_created
  ON public.work_tasks (submitted_by, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_work_tasks_dept_created
  ON public.work_tasks (department_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.touch_work_tasks_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_work_tasks_updated_at
  BEFORE UPDATE ON public.work_tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_work_tasks_updated_at();

ALTER TABLE public.work_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.work_tasks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.work_tasks TO authenticated;
GRANT ALL ON TABLE public.work_tasks TO service_role;

DROP POLICY IF EXISTS "Users read own work tasks or CEO/dept admins read scoped" ON public.work_tasks;
CREATE POLICY "Users read own work tasks or CEO/dept admins read scoped"
  ON public.work_tasks
  FOR SELECT
  TO authenticated
  USING (
    (select auth.uid()) = submitted_by
    OR (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND department_id = (select private.current_user_department())
    )
  );

DROP POLICY IF EXISTS "Users submit own work tasks" ON public.work_tasks;
CREATE POLICY "Users submit own work tasks"
  ON public.work_tasks
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (select auth.uid()) = submitted_by
    AND status = 'submitted'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
  );

DROP POLICY IF EXISTS "CEO or dept admins review work tasks" ON public.work_tasks;
CREATE POLICY "CEO or dept admins review work tasks"
  ON public.work_tasks
  FOR UPDATE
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

DROP POLICY IF EXISTS "Submitters delete own unreviewed tasks or CEO deletes any" ON public.work_tasks;
CREATE POLICY "Submitters delete own unreviewed tasks or CEO deletes any"
  ON public.work_tasks
  FOR DELETE
  TO authenticated
  USING (
    (
      (select auth.uid()) = submitted_by
      AND status = 'submitted'
    )
    OR (select private.is_current_user_ceo())
  );

-- Attendance Check-Ins
CREATE TABLE IF NOT EXISTS public.work_attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_name TEXT NOT NULL DEFAULT 'Member',
  department_id TEXT NOT NULL DEFAULT 'operations' CHECK (
    department_id IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations')
  ),
  attendance_date DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'UTC')::date),
  status TEXT NOT NULL DEFAULT 'present' CHECK (status IN ('present', 'remote', 'half_day')),
  note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  marked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, attendance_date)
);

CREATE INDEX IF NOT EXISTS idx_work_attendance_user_date
  ON public.work_attendance (user_id, attendance_date DESC);

ALTER TABLE public.work_attendance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.work_attendance FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.work_attendance TO authenticated;
GRANT ALL ON TABLE public.work_attendance TO service_role;

DROP POLICY IF EXISTS "Users read own attendance or CEO/dept admins read scoped" ON public.work_attendance;
CREATE POLICY "Users read own attendance or CEO/dept admins read scoped"
  ON public.work_attendance
  FOR SELECT
  TO authenticated
  USING (
    (select auth.uid()) = user_id
    OR (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND department_id = (select private.current_user_department())
    )
  );

DROP POLICY IF EXISTS "Users mark own attendance" ON public.work_attendance;
CREATE POLICY "Users mark own attendance"
  ON public.work_attendance
  FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users update own attendance or CEO updates" ON public.work_attendance;
CREATE POLICY "Users update own attendance or CEO updates"
  ON public.work_attendance
  FOR UPDATE
  TO authenticated
  USING (
    (select auth.uid()) = user_id
    OR (select private.is_current_user_ceo())
  )
  WITH CHECK (
    (select auth.uid()) = user_id
    OR (select private.is_current_user_ceo())
  );

-- Leave Requests
CREATE TABLE IF NOT EXISTS public.work_leave_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  requester_name TEXT NOT NULL DEFAULT 'Member',
  department_id TEXT NOT NULL DEFAULT 'operations' CHECK (
    department_id IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations')
  ),
  leave_type TEXT NOT NULL DEFAULT 'casual' CHECK (leave_type IN ('casual', 'sick', 'annual', 'unpaid')),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL CHECK (end_date >= start_date),
  reason TEXT NOT NULL DEFAULT '' CHECK (char_length(reason) <= 2000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined', 'cancelled')),
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_work_leave_requests_requester_created
  ON public.work_leave_requests (requester_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.touch_work_leave_requests_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_work_leave_requests_updated_at
  BEFORE UPDATE ON public.work_leave_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_work_leave_requests_updated_at();

ALTER TABLE public.work_leave_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.work_leave_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.work_leave_requests TO authenticated;
GRANT ALL ON TABLE public.work_leave_requests TO service_role;

DROP POLICY IF EXISTS "Users read own leave requests or CEO/dept admins read scoped" ON public.work_leave_requests;
CREATE POLICY "Users read own leave requests or CEO/dept admins read scoped"
  ON public.work_leave_requests
  FOR SELECT
  TO authenticated
  USING (
    (select auth.uid()) = requester_id
    OR (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND department_id = (select private.current_user_department())
    )
  );

DROP POLICY IF EXISTS "Users submit own pending leave request" ON public.work_leave_requests;
CREATE POLICY "Users submit own pending leave request"
  ON public.work_leave_requests
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (select auth.uid()) = requester_id
    AND status = 'pending'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
  );

DROP POLICY IF EXISTS "CEO/dept admins review leave requests or requester cancels" ON public.work_leave_requests;
CREATE POLICY "CEO/dept admins review leave requests or requester cancels"
  ON public.work_leave_requests
  FOR UPDATE
  TO authenticated
  USING (
    (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND department_id = (select private.current_user_department())
    )
    OR (
      (select auth.uid()) = requester_id
      AND status = 'pending'
    )
  )
  WITH CHECK (
    (select private.is_current_user_ceo())
    OR (
      (select private.is_current_user_admin())
      AND department_id = (select private.current_user_department())
    )
    OR (
      (select auth.uid()) = requester_id
      AND status = 'cancelled'
      AND reviewed_by IS NULL
      AND reviewed_at IS NULL
    )
  );

-- Private storage bucket for Work task attachments
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES (
  'work-attachments',
  'work-attachments',
  false,
  15728640
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = 15728640;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Users read own work attachments or CEO/admins read all'
  ) THEN
    CREATE POLICY "Users read own work attachments or CEO/admins read all"
      ON storage.objects
      FOR SELECT
      TO authenticated
      USING (
        bucket_id = 'work-attachments'
        AND (
          lower((storage.foldername(name))[1]) = lower((select auth.uid())::text)
          OR (select private.is_current_user_ceo())
          OR (select private.is_current_user_admin())
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Users upload own work attachments'
  ) THEN
    CREATE POLICY "Users upload own work attachments"
      ON storage.objects
      FOR INSERT
      TO authenticated
      WITH CHECK (
        bucket_id = 'work-attachments'
        AND name !~ '(^|/)\.\.(/|$)'
        AND lower((storage.foldername(name))[1]) = lower((select auth.uid())::text)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Users delete own work attachments or CEO deletes any'
  ) THEN
    CREATE POLICY "Users delete own work attachments or CEO deletes any"
      ON storage.objects
      FOR DELETE
      TO authenticated
      USING (
        bucket_id = 'work-attachments'
        AND (
          lower((storage.foldername(name))[1]) = lower((select auth.uid())::text)
          OR (select private.is_current_user_ceo())
        )
      );
  END IF;
END $$;

DO $$
DECLARE
  t TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['work_tasks', 'work_attendance', 'work_leave_requests'] LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = t
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      END IF;
    END LOOP;
  END IF;
END $$;
