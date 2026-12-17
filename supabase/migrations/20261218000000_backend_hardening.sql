-- Backend hardening: findings from the Supabase security and performance
-- advisors. No data changes; every statement is idempotent.

-- 1. Trigger functions are not RPCs. Postgres checks EXECUTE only when a
--    trigger is created, not when it fires, so revoking it from client roles
--    changes nothing for the triggers and closes /rest/v1/rpc access.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS fn
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.prorettype = 'trigger'::regtype
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.fn);
  END LOOP;
END;
$$;

-- 2. Evaluate auth.uid() once per statement instead of once per row.
DROP POLICY IF EXISTS push_subscriptions_select_own ON public.push_subscriptions;
CREATE POLICY push_subscriptions_select_own ON public.push_subscriptions
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS push_subscriptions_delete_own ON public.push_subscriptions;
CREATE POLICY push_subscriptions_delete_own ON public.push_subscriptions
  FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));

-- 3. The FOR ALL "manage" policies also applied to SELECT, so two permissive
--    policies ran on every read. Writers already pass the read policy, so
--    splitting "manage" into INSERT/UPDATE/DELETE keeps access identical.
DROP POLICY IF EXISTS "CEO or department admins manage playbooks" ON public.department_playbooks;
DROP POLICY IF EXISTS "CEO or department admins insert playbooks" ON public.department_playbooks;
DROP POLICY IF EXISTS "CEO or department admins update playbooks" ON public.department_playbooks;
DROP POLICY IF EXISTS "CEO or department admins delete playbooks" ON public.department_playbooks;
CREATE POLICY "CEO or department admins insert playbooks" ON public.department_playbooks
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_current_user_ceo()) OR ((SELECT private.is_current_user_admin()) AND department_id = (SELECT private.current_user_department())));
CREATE POLICY "CEO or department admins update playbooks" ON public.department_playbooks
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_current_user_ceo()) OR ((SELECT private.is_current_user_admin()) AND department_id = (SELECT private.current_user_department())))
  WITH CHECK ((SELECT private.is_current_user_ceo()) OR ((SELECT private.is_current_user_admin()) AND department_id = (SELECT private.current_user_department())));
CREATE POLICY "CEO or department admins delete playbooks" ON public.department_playbooks
  FOR DELETE TO authenticated
  USING ((SELECT private.is_current_user_ceo()) OR ((SELECT private.is_current_user_admin()) AND department_id = (SELECT private.current_user_department())));

DROP POLICY IF EXISTS "CEO or department admins manage department resources" ON public.department_resources;
DROP POLICY IF EXISTS "CEO or department admins insert department resources" ON public.department_resources;
DROP POLICY IF EXISTS "CEO or department admins update department resources" ON public.department_resources;
DROP POLICY IF EXISTS "CEO or department admins delete department resources" ON public.department_resources;
CREATE POLICY "CEO or department admins insert department resources" ON public.department_resources
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_current_user_ceo()) OR ((SELECT private.is_current_user_admin()) AND department_id = (SELECT private.current_user_department())));
CREATE POLICY "CEO or department admins update department resources" ON public.department_resources
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_current_user_ceo()) OR ((SELECT private.is_current_user_admin()) AND department_id = (SELECT private.current_user_department())))
  WITH CHECK ((SELECT private.is_current_user_ceo()) OR ((SELECT private.is_current_user_admin()) AND department_id = (SELECT private.current_user_department())));
CREATE POLICY "CEO or department admins delete department resources" ON public.department_resources
  FOR DELETE TO authenticated
  USING ((SELECT private.is_current_user_ceo()) OR ((SELECT private.is_current_user_admin()) AND department_id = (SELECT private.current_user_department())));

-- 4. Covering indexes for foreign keys, so a delete of a referenced row (for
--    example a profile) does not scan the referencing table.
CREATE INDEX IF NOT EXISTS idx_case_adjudications_adjudicator_id ON public.case_adjudications (adjudicator_id);
CREATE INDEX IF NOT EXISTS idx_case_exemplars_created_by ON public.case_exemplars (created_by);
CREATE INDEX IF NOT EXISTS idx_case_reviews_reviewer_id ON public.case_reviews (reviewer_id);
CREATE INDEX IF NOT EXISTS idx_department_playbooks_updated_by ON public.department_playbooks (updated_by);
CREATE INDEX IF NOT EXISTS idx_department_resources_owner_id ON public.department_resources (owner_id);
CREATE INDEX IF NOT EXISTS idx_department_shift_requests_reviewed_by ON public.department_shift_requests (reviewed_by);
CREATE INDEX IF NOT EXISTS idx_profiles_reports_to ON public.profiles (reports_to);
CREATE INDEX IF NOT EXISTS idx_review_assignments_exclude_reviewer_id ON public.review_assignments (exclude_reviewer_id);
CREATE INDEX IF NOT EXISTS idx_review_assignments_gold_id ON public.review_assignments (gold_id);
CREATE INDEX IF NOT EXISTS idx_review_gold_cases_created_by ON public.review_gold_cases (created_by);
CREATE INDEX IF NOT EXISTS idx_review_gold_cases_source_review_id ON public.review_gold_cases (source_review_id);
CREATE INDEX IF NOT EXISTS idx_review_gold_cases_source_reviewer_id ON public.review_gold_cases (source_reviewer_id);
CREATE INDEX IF NOT EXISTS idx_review_skips_upload_id ON public.review_skips (upload_id);
CREATE INDEX IF NOT EXISTS idx_staged_upload_recoveries_owner_id ON public.staged_upload_recoveries (owner_id);
CREATE INDEX IF NOT EXISTS idx_staged_upload_recoveries_upload_id ON public.staged_upload_recoveries (upload_id);
CREATE INDEX IF NOT EXISTS idx_training_export_items_upload_id ON public.training_export_items (upload_id);
CREATE INDEX IF NOT EXISTS idx_training_exports_created_by ON public.training_exports (created_by);
CREATE INDEX IF NOT EXISTS idx_unit_chat_messages_reply_to_id ON public.unit_chat_messages (reply_to_id);
CREATE INDEX IF NOT EXISTS idx_unit_chat_messages_sender_id ON public.unit_chat_messages (sender_id);
CREATE INDEX IF NOT EXISTS idx_work_leave_requests_reviewed_by ON public.work_leave_requests (reviewed_by);
CREATE INDEX IF NOT EXISTS idx_work_tasks_reviewed_by ON public.work_tasks (reviewed_by);
CREATE INDEX IF NOT EXISTS idx_workspace_feedback_reviewed_by ON public.workspace_feedback (reviewed_by);
