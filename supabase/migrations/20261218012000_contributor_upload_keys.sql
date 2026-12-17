-- Contributor upload keys and coding-task feedback (ADR 0014 phase 2a).
--
-- cli_api_keys.scope: 'admin' keys keep every existing power (their creator
-- must still be an admin). 'upload' keys can only upload: R12 archives and
-- craftly-task/1 packages through corpus-upload. Any contributor may create
-- upload keys for themselves; corpus-api and corpus-cli refuse them. Every
-- existing key is an admin key.
--
-- coding_task_uploads_today: per-contributor daily cap on task uploads.
-- get_my_coding_tasks: a contributor's own tasks with the checks of their
-- latest validation, for the "My coding tasks" card.

ALTER TABLE public.cli_api_keys
  ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'admin';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cli_api_keys_scope_check') THEN
    ALTER TABLE public.cli_api_keys
      ADD CONSTRAINT cli_api_keys_scope_check CHECK (scope IN ('admin', 'upload'));
  END IF;
END $$;
GRANT SELECT (scope) ON public.cli_api_keys TO authenticated;

CREATE OR REPLACE FUNCTION public.coding_task_uploads_today(p_user UUID)
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT count(*)::INTEGER FROM public.coding_tasks
   WHERE uploaded_by = p_user AND created_at > now() - interval '24 hours';
$$;

CREATE OR REPLACE FUNCTION public.get_my_coding_tasks(p_user UUID, p_limit INTEGER DEFAULT 100)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'by_status', COALESCE((SELECT jsonb_object_agg(status, n) FROM (
        SELECT status, count(*) n FROM public.coding_tasks WHERE uploaded_by = p_user GROUP BY status) s), '{}'::JSONB),
    'tasks', COALESCE((SELECT jsonb_agg(row_to_json(x)::JSONB ORDER BY x.created_at DESC) FROM (
      SELECT t.task_id, t.status, t.tier, t.kind, t.statement_language, t.f2p_count, t.p2p_count,
             t.hidden_count, t.source_files, t.source_lines, t.rejection_reason, t.duplicate_of,
             t.created_at, t.validated_at,
             (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                        'id', c->>'id', 'name', c->>'name', 'status', c->>'status', 'detail', c->>'detail')), '[]'::JSONB)
                FROM jsonb_array_elements(COALESCE(v.report->'checks', '[]'::JSONB)) c) AS checks
        FROM public.coding_tasks t
        LEFT JOIN LATERAL (
          SELECT report FROM public.coding_task_validations
           WHERE task_id = t.task_id ORDER BY created_at DESC LIMIT 1) v ON true
       WHERE t.uploaded_by = p_user
       ORDER BY t.created_at DESC
       LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500)) x), '[]'::JSONB)
  );
$$;

REVOKE ALL ON FUNCTION public.coding_task_uploads_today(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_my_coding_tasks(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.coding_task_uploads_today(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_my_coding_tasks(UUID, INTEGER) TO service_role;
