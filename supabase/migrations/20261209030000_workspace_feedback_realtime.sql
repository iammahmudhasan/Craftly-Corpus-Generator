-- ============================================================================
-- 13. Live Workspace Bug Reports & Feature Requests (Realtime)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.workspace_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('bug_report', 'feature_request')),
  title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 3 AND 160),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'critical')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (
    status IN ('open', 'in_review', 'planned', 'in_progress', 'resolved', 'closed')
  ),
  admin_note TEXT,
  department_id TEXT NOT NULL DEFAULT 'operations' CHECK (
    department_id IN ('operations', 'marketing', 'human_resources', 'finance', 'public_relations')
  ),
  submitted_by UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  submitter_name TEXT NOT NULL DEFAULT 'Member',
  submitter_role_title TEXT NOT NULL DEFAULT 'Contributor',
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_workspace_feedback_kind_created
  ON public.workspace_feedback (kind, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_workspace_feedback_submitted_by
  ON public.workspace_feedback (submitted_by, created_at DESC);

CREATE OR REPLACE FUNCTION public.touch_workspace_feedback_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_workspace_feedback_updated_at
  BEFORE UPDATE ON public.workspace_feedback
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_workspace_feedback_updated_at();

ALTER TABLE public.workspace_feedback ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workspace_feedback FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workspace_feedback TO authenticated;
GRANT ALL ON TABLE public.workspace_feedback TO service_role;

DROP POLICY IF EXISTS "Authenticated workspace users read feedback" ON public.workspace_feedback;
CREATE POLICY "Authenticated workspace users read feedback"
  ON public.workspace_feedback
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) IS NOT NULL);

DROP POLICY IF EXISTS "Users insert own open feedback" ON public.workspace_feedback;
CREATE POLICY "Users insert own open feedback"
  ON public.workspace_feedback
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (select auth.uid()) = submitted_by
    AND status = 'open'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
  );

DROP POLICY IF EXISTS "CEO or admins triage feedback" ON public.workspace_feedback;
CREATE POLICY "CEO or admins triage feedback"
  ON public.workspace_feedback
  FOR UPDATE
  TO authenticated
  USING (
    (select private.is_current_user_ceo())
    OR (select private.is_current_user_admin())
  )
  WITH CHECK (
    (select private.is_current_user_ceo())
    OR (select private.is_current_user_admin())
  );

DROP POLICY IF EXISTS "Submitters delete own open feedback or CEO/admins delete any" ON public.workspace_feedback;
CREATE POLICY "Submitters delete own open feedback or CEO/admins delete any"
  ON public.workspace_feedback
  FOR DELETE
  TO authenticated
  USING (
    (
      (select auth.uid()) = submitted_by
      AND status = 'open'
    )
    OR (select private.is_current_user_ceo())
    OR (select private.is_current_user_admin())
  );

ALTER TABLE public.workspace_feedback REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'workspace_feedback'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.workspace_feedback;
  END IF;
END $$;
