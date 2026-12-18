-- Hidden-test custody for coding tasks (ADR 0014 section 4, phase 2).
--
-- Once a package is accepted, the edge function splits it in two:
--   * the environment bundle (task.json, repo/, tests/visible/, env/), stored at
--     tasks/<task_id>/env-<sha256>.zip; package_key then points at it;
--   * the grader bundle (tests/hidden/, solution/), stored under the private
--     prefix tasks-private/<task_id>/grader-<sha256>.zip, which no signed link
--     may serve.
-- The full upload is deleted after the split. package_sha256 keeps the hash of
-- the original upload (duplicate checks and review identity); env_sha256 and
-- grader_sha256 hash the two bundles. A package with neither hidden tests nor
-- a solution keeps its upload as the environment bundle and has no grader key.

ALTER TABLE public.coding_tasks
  ADD COLUMN IF NOT EXISTS env_sha256 TEXT CHECK (env_sha256 ~ '^[0-9a-f]{64}$'),
  ADD COLUMN IF NOT EXISTS grader_key TEXT UNIQUE
    CHECK (grader_key LIKE 'tasks-private/%' AND char_length(grader_key) <= 300),
  ADD COLUMN IF NOT EXISTS grader_sha256 TEXT CHECK (grader_sha256 ~ '^[0-9a-f]{64}$'),
  ADD COLUMN IF NOT EXISTS custody_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_coding_tasks_custody_due ON public.coding_tasks (validated_at)
  WHERE status = 'accepted' AND custody_at IS NULL;

-- Accepted packages that still hold their hidden part in the upload.
CREATE OR REPLACE FUNCTION public.coding_tasks_custody_due(p_limit INTEGER DEFAULT 10)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'task_id', d.task_id, 'package_key', d.package_key, 'package_sha256', d.package_sha256)
      ORDER BY d.validated_at, d.task_id), '[]'::JSONB)
  FROM (SELECT task_id, package_key, package_sha256, validated_at FROM public.coding_tasks
         WHERE status = 'accepted' AND custody_at IS NULL
         ORDER BY validated_at, task_id
         LIMIT LEAST(GREATEST(COALESCE(p_limit, 10), 1), 50)) d;
$$;

-- Commit a split. Refused unless the row is still accepted, not yet split and
-- holds the same upload the bundles were made from.
CREATE OR REPLACE FUNCTION public.record_coding_task_custody(
  p_task_id TEXT,
  p_package_sha256 TEXT,
  p_env_key TEXT,
  p_env_sha256 TEXT,
  p_grader_key TEXT,
  p_grader_sha256 TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.coding_tasks%ROWTYPE;
BEGIN
  IF (p_grader_key IS NULL) <> (p_grader_sha256 IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_grader');
  END IF;
  IF p_env_key IS NULL OR p_env_key NOT LIKE 'tasks/%' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_env_key');
  END IF;
  SELECT * INTO v_row FROM public.coding_tasks WHERE task_id = p_task_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found');
  END IF;
  IF v_row.package_sha256 <> p_package_sha256 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'stale_package');
  END IF;
  IF v_row.status <> 'accepted' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_accepted');
  END IF;
  IF v_row.custody_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'already_split');
  END IF;
  UPDATE public.coding_tasks SET
    package_key = p_env_key, env_sha256 = p_env_sha256, grader_key = p_grader_key,
    grader_sha256 = p_grader_sha256, custody_at = now(), updated_at = now()
  WHERE task_id = p_task_id;
  RETURN jsonb_build_object('ok', true, 'task_id', p_task_id, 'previous_package_key', v_row.package_key);
END;
$$;

-- A replaced package also clears its custody; the caller deletes the old grader bundle.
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
      validated_at = NULL, env_sha256 = NULL, grader_key = NULL, grader_sha256 = NULL,
      custody_at = NULL, updated_at = now()
    WHERE task_id = p_task_id;
    RETURN jsonb_build_object('ok', true, 'code', 'replaced', 'task_id', p_task_id, 'status', 'pending',
      'previous_package_key', v_row.package_key, 'previous_grader_key', v_row.grader_key);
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

-- The review viewer also needs the grader bundle.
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
    'review_status', t.review_status, 'env_sha256', t.env_sha256, 'grader_key', t.grader_key,
    'grader_sha256', t.grader_sha256, 'custody_at', t.custody_at,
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

REVOKE ALL ON FUNCTION public.coding_tasks_custody_due(INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_coding_task_custody(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.register_coding_task(TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_coding_task_admin_detail(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.coding_tasks_custody_due(INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_coding_task_custody(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.register_coding_task(TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_coding_task_admin_detail(TEXT) TO service_role;
