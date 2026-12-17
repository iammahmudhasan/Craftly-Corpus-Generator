-- Verifiable coding-task packages, phase 1 (ADR 0014).
--
-- coding_tasks holds one row per craftly-task/1 package. The package ZIP lives
-- in R2 under tasks/<task_id>/<sha256>.zip; the row records where, its hash,
-- and the validation state. The task runner (GitHub Actions) claims pending
-- packages with a lease and a claim token, validates them in its sandbox and
-- reports back. Only reports carrying the current claim token count.
-- Exact duplicates: no two accepted tasks may share a content fingerprint.
-- Everything is service-role only; the corpus-upload edge function is the
-- only caller.

CREATE TABLE IF NOT EXISTS public.coding_tasks (
  task_id TEXT PRIMARY KEY CHECK (task_id ~ '^ct-[a-z0-9][a-z0-9-]{2,78}$'),
  format TEXT NOT NULL DEFAULT 'craftly-task/1' CHECK (format = 'craftly-task/1'),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'validating', 'accepted', 'rejected')),
  tier TEXT CHECK (tier IN ('A', 'B', 'C')),
  kind TEXT CHECK (char_length(kind) <= 32),
  runtime_python TEXT CHECK (char_length(runtime_python) <= 8),
  statement_language TEXT CHECK (char_length(statement_language) <= 8),
  origin TEXT CHECK (char_length(origin) <= 32),
  source_ref TEXT CHECK (char_length(source_ref) <= 300),
  uploaded_by UUID,
  package_key TEXT NOT NULL UNIQUE CHECK (char_length(package_key) <= 300),
  package_sha256 TEXT NOT NULL UNIQUE CHECK (package_sha256 ~ '^[0-9a-f]{64}$'),
  package_bytes INTEGER NOT NULL CHECK (package_bytes > 0),
  fingerprint TEXT CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  f2p_count INTEGER,
  p2p_count INTEGER,
  hidden_count INTEGER,
  source_files INTEGER,
  source_lines INTEGER,
  rejection_reason TEXT CHECK (char_length(rejection_reason) <= 600),
  duplicate_of TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  claim_token UUID,
  lease_until TIMESTAMPTZ,
  validated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_coding_tasks_queue ON public.coding_tasks (created_at)
  WHERE status IN ('pending', 'validating');
CREATE UNIQUE INDEX IF NOT EXISTS uq_coding_tasks_accepted_fingerprint
  ON public.coding_tasks (fingerprint) WHERE status = 'accepted';
ALTER TABLE public.coding_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.coding_tasks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.coding_tasks TO service_role;

CREATE TABLE IF NOT EXISTS public.coding_task_validations (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES public.coding_tasks (task_id) ON DELETE CASCADE,
  claim_token UUID NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('accepted', 'rejected', 'error')),
  report JSONB NOT NULL CHECK (pg_column_size(report) <= 65536),
  runner JSONB NOT NULL DEFAULT '{}'::JSONB CHECK (pg_column_size(runner) <= 4096),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_coding_task_validations_task
  ON public.coding_task_validations (task_id, created_at DESC);
ALTER TABLE public.coding_task_validations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.coding_task_validations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.coding_task_validations TO service_role;

-- Register an uploaded package. A rejected task may be replaced by a new
-- package under the same task_id; anything else keeps its id.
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
    IF v_row.status <> 'rejected' THEN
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

-- Claim up to p_limit packages for validation. Expired leases are reclaimed;
-- a package claimed 5 times without a report is rejected.
CREATE OR REPLACE FUNCTION public.claim_coding_task_validations(
  p_limit INTEGER DEFAULT 10,
  p_lease_seconds INTEGER DEFAULT 900
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_out JSONB;
BEGIN
  UPDATE public.coding_tasks SET
    status = 'rejected', rejection_reason = 'runner_gave_up: no report after 5 claims',
    claim_token = NULL, lease_until = NULL, updated_at = now()
  WHERE status = 'validating' AND lease_until < now() AND attempts >= 5;

  WITH picked AS (
    SELECT task_id FROM public.coding_tasks
     WHERE status = 'pending' OR (status = 'validating' AND lease_until < now())
     ORDER BY created_at, task_id
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 10), 1), 100)
     FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE public.coding_tasks t SET
      status = 'validating',
      claim_token = gen_random_uuid(),
      lease_until = now() + make_interval(secs => LEAST(GREATEST(COALESCE(p_lease_seconds, 900), 60), 7200)),
      attempts = t.attempts + 1,
      updated_at = now()
    FROM picked WHERE t.task_id = picked.task_id
    RETURNING t.task_id, t.package_key, t.package_sha256, t.claim_token, t.attempts, t.created_at
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'task_id', task_id, 'package_key', package_key, 'package_sha256', package_sha256,
    'claim_token', claim_token, 'attempts', attempts) ORDER BY created_at, task_id), '[]'::JSONB)
  INTO v_out FROM claimed;
  RETURN v_out;
END;
$$;

-- Record a validation report for a claimed package.
CREATE OR REPLACE FUNCTION public.record_coding_task_validation(
  p_task_id TEXT,
  p_claim_token UUID,
  p_report JSONB,
  p_runner JSONB DEFAULT '{}'::JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.coding_tasks%ROWTYPE;
  v_outcome TEXT := p_report->>'outcome';
  v_reason TEXT;
  v_dup TEXT;
  v_fp TEXT := p_report->>'fingerprint';
  v_tier TEXT := p_report->>'tier';
BEGIN
  SELECT * INTO v_row FROM public.coding_tasks WHERE task_id = p_task_id FOR UPDATE;
  IF NOT FOUND OR v_row.status <> 'validating' OR v_row.claim_token IS DISTINCT FROM p_claim_token THEN
    RETURN jsonb_build_object('ok', false, 'code', 'stale_claim');
  END IF;
  IF v_outcome IS NULL OR v_outcome NOT IN ('accepted', 'rejected', 'error') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'bad_report');
  END IF;
  IF v_outcome = 'accepted' AND (
       p_report->>'task_id' IS DISTINCT FROM p_task_id
       OR v_fp IS NULL OR v_fp !~ '^[0-9a-f]{64}$'
       OR v_tier IS NULL OR v_tier NOT IN ('A', 'B', 'C')
       OR jsonb_typeof(p_report->'checks') <> 'array'
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_report->'checks') c WHERE c->>'status' = 'fail')
     ) THEN
    v_outcome := 'rejected';
    v_reason := 'report_inconsistent: accepted report failed server checks';
  END IF;

  INSERT INTO public.coding_task_validations (task_id, claim_token, outcome, report, runner)
  VALUES (p_task_id, p_claim_token, v_outcome, p_report, COALESCE(p_runner, '{}'::JSONB));

  IF v_outcome = 'error' THEN
    UPDATE public.coding_tasks SET status = 'pending', claim_token = NULL, lease_until = NULL, updated_at = now()
    WHERE task_id = p_task_id;
    RETURN jsonb_build_object('ok', true, 'status', 'pending');
  END IF;

  IF v_outcome = 'accepted' THEN
    SELECT task_id INTO v_dup FROM public.coding_tasks
     WHERE status = 'accepted' AND fingerprint = v_fp AND task_id <> p_task_id;
    IF v_dup IS NOT NULL THEN
      v_outcome := 'rejected';
      v_reason := 'V11 exact duplicate of ' || v_dup;
    END IF;
  END IF;

  IF v_outcome = 'rejected' AND v_reason IS NULL THEN
    SELECT string_agg(c->>'id' || ' ' || COALESCE(c->>'name', '') ||
             CASE WHEN COALESCE(c->>'detail', '') <> '' THEN ' (' || (c->>'detail') || ')' ELSE '' END, '; ')
      INTO v_reason
      FROM jsonb_array_elements(COALESCE(p_report->'checks', '[]'::JSONB)) c
     WHERE c->>'status' = 'fail';
    v_reason := COALESCE(v_reason, 'rejected');
  END IF;

  UPDATE public.coding_tasks SET
    status = v_outcome,
    tier = CASE WHEN v_tier IN ('A', 'B', 'C') THEN v_tier END,
    fingerprint = CASE WHEN v_fp ~ '^[0-9a-f]{64}$' THEN v_fp END,
    f2p_count = (p_report->>'f2p_count')::INTEGER,
    p2p_count = (p_report->>'p2p_count')::INTEGER,
    hidden_count = (p_report->>'hidden_count')::INTEGER,
    source_files = (p_report->>'source_files')::INTEGER,
    source_lines = (p_report->>'source_lines')::INTEGER,
    rejection_reason = left(v_reason, 600),
    duplicate_of = v_dup,
    claim_token = NULL,
    lease_until = NULL,
    validated_at = now(),
    updated_at = now()
  WHERE task_id = p_task_id;
  RETURN jsonb_build_object('ok', true, 'status', v_outcome, 'reason', v_reason);
END;
$$;

-- Admin overview: counts by status and tier, and the latest rejections.
CREATE OR REPLACE FUNCTION public.get_coding_task_summary()
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'by_status', COALESCE((SELECT jsonb_object_agg(status, n) FROM (
      SELECT status, count(*) n FROM public.coding_tasks GROUP BY status) s), '{}'::JSONB),
    'accepted_by_tier', COALESCE((SELECT jsonb_object_agg(tier, n) FROM (
      SELECT tier, count(*) n FROM public.coding_tasks WHERE status = 'accepted' GROUP BY tier) s), '{}'::JSONB),
    'oldest_pending_at', (SELECT min(created_at) FROM public.coding_tasks WHERE status IN ('pending', 'validating')),
    'recent_rejections', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'task_id', task_id, 'reason', rejection_reason, 'at', validated_at) ORDER BY validated_at DESC)
      FROM (SELECT task_id, rejection_reason, validated_at FROM public.coding_tasks
             WHERE status = 'rejected' ORDER BY validated_at DESC NULLS LAST LIMIT 20) r), '[]'::JSONB)
  );
$$;

REVOKE ALL ON FUNCTION public.register_coding_task(TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_coding_task_validations(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_coding_task_validation(TEXT, UUID, JSONB, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_coding_task_summary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_coding_task(TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_coding_task_validations(INTEGER, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_coding_task_validation(TEXT, UUID, JSONB, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_coding_task_summary() TO service_role;
