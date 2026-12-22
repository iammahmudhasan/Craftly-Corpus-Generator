-- Bug reports and ideas (docs/decisions/0031): the row holds the name, the report and its
-- screenshots are in R2 under feedback/<id>/. Marking a report as fixed deletes both. Every change
-- goes through corpus-upload (feedback_* actions). Safe to run twice.
SET lock_timeout = '3s';

ALTER TABLE public.workspace_feedback ADD COLUMN IF NOT EXISTS area TEXT NOT NULL DEFAULT '';
ALTER TABLE public.workspace_feedback ADD COLUMN IF NOT EXISTS shots SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE public.workspace_feedback ADD COLUMN IF NOT EXISTS in_r2 BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.workspace_feedback DROP CONSTRAINT IF EXISTS workspace_feedback_report_check;
ALTER TABLE public.workspace_feedback ADD CONSTRAINT workspace_feedback_report_check
  CHECK (char_length(area) <= 60 AND shots BETWEEN 0 AND 4);

-- Reports can show private data: the sender and the people who run the workspace read them.
DROP POLICY IF EXISTS "Authenticated workspace users read feedback" ON public.workspace_feedback;
DROP POLICY IF EXISTS "Senders read own feedback, CEO and admins all" ON public.workspace_feedback;
CREATE POLICY "Senders read own feedback, CEO and admins all" ON public.workspace_feedback FOR SELECT TO authenticated
  USING (submitted_by = (SELECT auth.uid()) OR (SELECT private.is_current_user_ceo()) OR (SELECT private.is_current_user_admin()));
DROP POLICY IF EXISTS "Users insert own open feedback" ON public.workspace_feedback;
DROP POLICY IF EXISTS "CEO or admins triage feedback" ON public.workspace_feedback;
DROP POLICY IF EXISTS "Submitters delete own open feedback or CEO/admins delete any" ON public.workspace_feedback;

-- Reports whose files still have to leave R2. corpus-upload deletes them at once and, if that
-- failed, on its next scheduled run.
CREATE TABLE IF NOT EXISTS public.feedback_trash (
  id UUID PRIMARY KEY,
  queued_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.feedback_trash ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.feedback_trash FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.feedback_trash TO service_role;

-- However a report ends (website, CLI, a deleted account), its content goes with it.
CREATE OR REPLACE FUNCTION private.discard_feedback_content()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.in_r2 THEN
    INSERT INTO public.feedback_trash (id) VALUES (OLD.id) ON CONFLICT DO NOTHING;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  NEW.description := '';
  NEW.shots := 0;
  NEW.in_r2 := false;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER trg_workspace_feedback_fixed BEFORE UPDATE ON public.workspace_feedback
  FOR EACH ROW WHEN (NEW.status = 'resolved') EXECUTE FUNCTION private.discard_feedback_content();
CREATE OR REPLACE TRIGGER trg_workspace_feedback_gone BEFORE DELETE ON public.workspace_feedback
  FOR EACH ROW EXECUTE FUNCTION private.discard_feedback_content();

-- The sender hears about every decision.
CREATE OR REPLACE FUNCTION private.notify_feedback_decision()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_bug BOOLEAN := NEW.kind = 'bug_report';
  v_title TEXT := CASE NEW.status
    WHEN 'in_progress' THEN CASE WHEN v_bug THEN 'Your bug report is being fixed' ELSE 'Your idea is being built' END
    WHEN 'resolved' THEN CASE WHEN v_bug THEN 'The bug you reported is fixed' ELSE 'Your idea is in the workspace now' END
    WHEN 'closed' THEN CASE WHEN v_bug THEN 'Your bug report was closed' ELSE 'Your idea will not be built for now' END
  END;
BEGIN
  IF v_title IS NOT NULL AND NEW.reviewed_by IS DISTINCT FROM NEW.submitted_by THEN
    PERFORM public.record_user_notifications(ARRAY[NEW.submitted_by], 'feedback', v_title,
      NEW.title || COALESCE(E'\n' || NULLIF(NEW.admin_note, ''), ''), '/#feedback', NULL, 0);
  END IF;
  RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER trg_workspace_feedback_decided AFTER UPDATE OF status ON public.workspace_feedback
  FOR EACH ROW WHEN (NEW.status IS DISTINCT FROM OLD.status) EXECUTE FUNCTION private.notify_feedback_decision();

-- Called once the report is stored completely.
CREATE OR REPLACE FUNCTION public.announce_feedback(p_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.workspace_feedback%ROWTYPE;
  v_to UUID[];
BEGIN
  SELECT * INTO v_row FROM public.workspace_feedback f WHERE f.id = p_id;
  SELECT array_agg(p.id) INTO v_to FROM public.profiles p
  WHERE p.is_ceo AND p.id <> v_row.submitted_by
    AND EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = p.id AND f.status::TEXT = 'verified');
  -- NULL would mean everybody.
  IF cardinality(v_to) > 0 THEN
    PERFORM public.record_user_notifications(v_to, 'feedback',
      v_row.submitter_name || CASE WHEN v_row.kind = 'bug_report' THEN ' reported a bug' ELSE ' has an idea' END,
      v_row.title, '/#feedback', NULL, 0);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.announce_feedback(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.announce_feedback(UUID) TO service_role;
