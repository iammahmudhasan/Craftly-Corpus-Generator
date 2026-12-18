-- Human review of validated coding tasks (ADR 0014, phase 2).
--
-- The validator proves a task runs; an admin judges whether it is worth
-- training on: a fair statement, a non-trivial defect, hidden tests that do
-- not leak the fix. Only accepted tasks are reviewed. A review belongs to one
-- package version: a new package under the same task_id resets the review.
-- Verdicts: approved (usable), needs_fix (the author may upload a new package
-- under the same task_id) and rejected (kept out of training).
-- Nobody reviews their own upload, except tasks converted from R12 archives
-- (source_ref 'r12:...'), whose author is the archive's contributor.
-- Everything stays service-role only; corpus-upload checks the admin role.

ALTER TABLE public.coding_tasks
  ADD COLUMN IF NOT EXISTS review_status TEXT NOT NULL DEFAULT 'unreviewed',
  ADD COLUMN IF NOT EXISTS review_note TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_by UUID,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'coding_tasks_review_status_check') THEN
    ALTER TABLE public.coding_tasks ADD CONSTRAINT coding_tasks_review_status_check
      CHECK (review_status IN ('unreviewed', 'approved', 'needs_fix', 'rejected'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'coding_tasks_review_note_check') THEN
    ALTER TABLE public.coding_tasks ADD CONSTRAINT coding_tasks_review_note_check
      CHECK (char_length(review_note) <= 2000);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_coding_tasks_review_queue ON public.coding_tasks (created_at)
  WHERE status = 'accepted' AND review_status = 'unreviewed';

CREATE TABLE IF NOT EXISTS public.coding_task_reviews (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES public.coding_tasks (task_id) ON DELETE CASCADE,
  package_sha256 TEXT NOT NULL CHECK (package_sha256 ~ '^[0-9a-f]{64}$'),
  reviewer_id UUID NOT NULL,
  verdict TEXT NOT NULL CHECK (verdict IN ('approved', 'needs_fix', 'rejected')),
  checklist JSONB NOT NULL DEFAULT '{}'::JSONB CHECK (jsonb_typeof(checklist) = 'object' AND pg_column_size(checklist) <= 2048),
  note TEXT CHECK (char_length(note) <= 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_coding_task_reviews_task ON public.coding_task_reviews (task_id, created_at DESC);
ALTER TABLE public.coding_task_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.coding_task_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.coding_task_reviews TO service_role;

-- A new package version clears the previous review.
CREATE OR REPLACE FUNCTION public.reset_coding_task_review()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.package_sha256 IS DISTINCT FROM OLD.package_sha256 THEN
    NEW.review_status := 'unreviewed';
    NEW.reviewed_by := NULL;
    NEW.reviewed_at := NULL;
    NEW.review_note := NULL;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_coding_tasks_reset_review ON public.coding_tasks;
CREATE TRIGGER trg_coding_tasks_reset_review
  BEFORE UPDATE OF package_sha256 ON public.coding_tasks
  FOR EACH ROW EXECUTE FUNCTION public.reset_coding_task_review();

-- Register an uploaded package. A rejected task, or one a reviewer sent back
-- (needs_fix), may be replaced by a new package under the same task_id.
CREATE OR REPLACE FUNCTION public.register_coding_task(
  p_task_id TEXT,
  p_package_key TEXT,
  p_sha256 TEXT,
  p_bytes INTEGER,
  p_kind TEXT,
  p_runtime_python TEXT,
  p_statement_language TEXT,
  p_origin TEXT,
  p_source_ref TEXT,
  p_uploaded_by UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.coding_tasks%ROWTYPE;
  v_other TEXT;
BEGIN
  SELECT task_id INTO v_other FROM public.coding_tasks
   WHERE package_sha256 = p_sha256 AND task_id <> p_task_id;
  IF v_other IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'duplicate_package', 'task_id', v_other);
  END IF;

  SELECT * INTO v_row FROM public.coding_tasks WHERE task_id = p_task_id FOR UPDATE;
  IF FOUND THEN
    IF v_row.package_sha256 = p_sha256 THEN
      RETURN jsonb_build_object('ok', true, 'code', 'exists', 'task_id', p_task_id, 'status', v_row.status);
    END IF;
    IF v_row.status <> 'rejected' AND v_row.review_status <> 'needs_fix' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'task_id_taken', 'task_id', p_task_id, 'status', v_row.status);
    END IF;
    UPDATE public.coding_tasks SET
      status = 'pending', tier = NULL, kind = p_kind, runtime_python = p_runtime_python,
      statement_language = p_statement_language, origin = p_origin, source_ref = p_source_ref,
      uploaded_by = p_uploaded_by, package_key = p_package_key, package_sha256 = p_sha256,
      package_bytes = p_bytes, fingerprint = NULL, f2p_count = NULL, p2p_count = NULL,
      hidden_count = NULL, source_files = NULL, source_lines = NULL, rejection_reason = NULL,
      duplicate_of = NULL, attempts = 0, claim_token = NULL, lease_until = NULL,
      validated_at = NULL, updated_at = now()
    WHERE task_id = p_task_id;
    RETURN jsonb_build_object('ok', true, 'code', 'replaced', 'task_id', p_task_id, 'status', 'pending',
      'previous_package_key', v_row.package_key);
  END IF;

  INSERT INTO public.coding_tasks (
    task_id, kind, runtime_python, statement_language, origin, source_ref, uploaded_by,
    package_key, package_sha256, package_bytes
  ) VALUES (
    p_task_id, p_kind, p_runtime_python, p_statement_language, p_origin, p_source_ref, p_uploaded_by,
    p_package_key, p_sha256, p_bytes
  );
  RETURN jsonb_build_object('ok', true, 'code', 'created', 'task_id', p_task_id, 'status', 'pending');
END;
$$;

CREATE OR REPLACE FUNCTION public.record_coding_task_review(
  p_task_id TEXT,
  p_reviewer UUID,
  p_verdict TEXT,
  p_checklist JSONB,
  p_note TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.coding_tasks%ROWTYPE;
  v_note TEXT := NULLIF(btrim(COALESCE(p_note, '')), '');
BEGIN
  IF p_verdict IS NULL OR p_verdict NOT IN ('approved', 'needs_fix', 'rejected') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_verdict');
  END IF;
  IF p_verdict <> 'approved' AND (v_note IS NULL OR char_length(v_note) < 10) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'note_required');
  END IF;
  IF char_length(v_note) > 2000 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'note_too_long');
  END IF;
  SELECT * INTO v_row FROM public.coding_tasks WHERE task_id = p_task_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found');
  END IF;
  IF v_row.status <> 'accepted' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_validated');
  END IF;
  IF v_row.uploaded_by = p_reviewer AND COALESCE(v_row.source_ref, '') NOT LIKE 'r12:%' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'own_task');
  END IF;
  INSERT INTO public.coding_task_reviews (task_id, package_sha256, reviewer_id, verdict, checklist, note)
  VALUES (p_task_id, v_row.package_sha256, p_reviewer, p_verdict, COALESCE(p_checklist, '{}'::JSONB), v_note);
  UPDATE public.coding_tasks SET
    review_status = p_verdict, review_note = v_note, reviewed_by = p_reviewer,
    reviewed_at = now(), updated_at = now()
  WHERE task_id = p_task_id;
  RETURN jsonb_build_object('ok', true, 'task_id', p_task_id, 'review_status', p_verdict);
END;
$$;

-- Admin overview: totals, per-contributor counts and a filtered task list.
-- p_status: any coding_tasks.status or NULL; p_review: any review_status or
-- NULL; 'queue' lists accepted, unreviewed tasks oldest first.
CREATE OR REPLACE FUNCTION public.get_coding_task_admin_list(
  p_status TEXT DEFAULT NULL,
  p_review TEXT DEFAULT NULL,
  p_search TEXT DEFAULT NULL,
  p_limit INTEGER DEFAULT 100
)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH f AS (
    SELECT t.* FROM public.coding_tasks t
     WHERE (p_status IS NULL OR t.status = p_status)
       AND (p_review IS NULL
            OR (p_review = 'queue' AND t.status = 'accepted' AND t.review_status = 'unreviewed')
            OR (p_review <> 'queue' AND t.review_status = p_review))
       AND (NULLIF(btrim(COALESCE(p_search, '')), '') IS NULL
            OR t.task_id ILIKE '%' || btrim(p_search) || '%'
            OR t.uploaded_by IN (SELECT id FROM public.profiles
                                  WHERE full_name ILIKE '%' || btrim(p_search) || '%'
                                     OR email ILIKE '%' || btrim(p_search) || '%'))
  )
  SELECT jsonb_build_object(
    'totals', jsonb_build_object(
      'all', (SELECT count(*) FROM public.coding_tasks),
      'pending', (SELECT count(*) FROM public.coding_tasks WHERE status IN ('pending', 'validating')),
      'accepted', (SELECT count(*) FROM public.coding_tasks WHERE status = 'accepted'),
      'rejected', (SELECT count(*) FROM public.coding_tasks WHERE status = 'rejected'),
      'review_queue', (SELECT count(*) FROM public.coding_tasks WHERE status = 'accepted' AND review_status = 'unreviewed'),
      'approved', (SELECT count(*) FROM public.coding_tasks WHERE review_status = 'approved'),
      'needs_fix', (SELECT count(*) FROM public.coding_tasks WHERE review_status = 'needs_fix'),
      'review_rejected', (SELECT count(*) FROM public.coding_tasks WHERE review_status = 'rejected'),
      'approved_tier_b', (SELECT count(*) FROM public.coding_tasks WHERE review_status = 'approved' AND tier IN ('B', 'C'))
    ),
    'contributors', COALESCE((SELECT jsonb_agg(row_to_json(c)::JSONB ORDER BY c.total DESC) FROM (
      SELECT t.uploaded_by AS user_id, COALESCE(p.full_name, p.email, 'Unknown') AS name,
             count(*) AS total,
             count(*) FILTER (WHERE t.status = 'accepted') AS accepted,
             count(*) FILTER (WHERE t.status = 'rejected') AS rejected,
             count(*) FILTER (WHERE t.status IN ('pending', 'validating')) AS pending,
             count(*) FILTER (WHERE t.review_status = 'approved') AS approved,
             count(*) FILTER (WHERE t.review_status = 'needs_fix') AS needs_fix,
             count(*) FILTER (WHERE t.tier IN ('B', 'C') AND t.status = 'accepted') AS tier_b,
             max(t.created_at) AS last_upload
        FROM public.coding_tasks t LEFT JOIN public.profiles p ON p.id = t.uploaded_by
       GROUP BY t.uploaded_by, p.full_name, p.email) c), '[]'::JSONB),
    'matched', (SELECT count(*) FROM f),
    'tasks', COALESCE((SELECT jsonb_agg(row_to_json(x)::JSONB) FROM (
      SELECT f.task_id, f.status, f.tier, f.kind, f.statement_language, f.origin, f.source_ref,
             f.f2p_count, f.p2p_count, f.hidden_count, f.source_files, f.source_lines,
             f.rejection_reason, f.duplicate_of, f.package_bytes, f.created_at, f.validated_at,
             f.review_status, f.review_note, f.reviewed_at, f.uploaded_by,
             COALESCE(p.full_name, p.email, 'Unknown') AS uploader_name,
             COALESCE(r.full_name, r.email) AS reviewer_name
        FROM f
        LEFT JOIN public.profiles p ON p.id = f.uploaded_by
        LEFT JOIN public.profiles r ON r.id = f.reviewed_by
       ORDER BY CASE WHEN p_review = 'queue' THEN f.created_at END ASC, f.created_at DESC
       LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500)) x), '[]'::JSONB)
  );
$$;

-- One task for the review viewer: its row, latest checks and review history.
CREATE OR REPLACE FUNCTION public.get_coding_task_admin_detail(p_task_id TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE WHEN t.task_id IS NULL THEN NULL ELSE jsonb_build_object(
    'task_id', t.task_id, 'status', t.status, 'tier', t.tier, 'package_key', t.package_key,
    'package_sha256', t.package_sha256, 'uploaded_by', t.uploaded_by, 'source_ref', t.source_ref,
    'review_status', t.review_status,
    'checks', COALESCE((SELECT v.report->'checks' FROM public.coding_task_validations v
                         WHERE v.task_id = t.task_id ORDER BY v.created_at DESC LIMIT 1), '[]'::JSONB),
    'reviews', COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'verdict', r.verdict, 'note', r.note, 'checklist', r.checklist, 'created_at', r.created_at,
          'current', r.package_sha256 = t.package_sha256,
          'reviewer_name', COALESCE(p.full_name, p.email)) ORDER BY r.created_at DESC)
        FROM public.coding_task_reviews r LEFT JOIN public.profiles p ON p.id = r.reviewer_id
       WHERE r.task_id = t.task_id), '[]'::JSONB)
  ) END
  FROM (SELECT NULL) d LEFT JOIN public.coding_tasks t ON t.task_id = p_task_id;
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
    'by_review', COALESCE((SELECT jsonb_object_agg(review_status, n) FROM (
        SELECT review_status, count(*) n FROM public.coding_tasks
         WHERE uploaded_by = p_user AND status = 'accepted' GROUP BY review_status) r), '{}'::JSONB),
    'tasks', COALESCE((SELECT jsonb_agg(row_to_json(x)::JSONB ORDER BY x.created_at DESC) FROM (
      SELECT t.task_id, t.status, t.tier, t.kind, t.statement_language, t.f2p_count, t.p2p_count,
             t.hidden_count, t.source_files, t.source_lines, t.rejection_reason, t.duplicate_of,
             t.created_at, t.validated_at, t.review_status, t.review_note, t.reviewed_at,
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

REVOKE ALL ON FUNCTION public.reset_coding_task_review() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_coding_task_review(TEXT, UUID, TEXT, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_coding_task_admin_list(TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_coding_task_admin_detail(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_coding_task_review(TEXT, UUID, TEXT, JSONB, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_coding_task_admin_list(TEXT, TEXT, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_coding_task_admin_detail(TEXT) TO service_role;
