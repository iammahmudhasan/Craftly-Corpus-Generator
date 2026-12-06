-- 1M-Scale Engineering Migration:
-- 1) pg_trgm search indexes + composite/partial indexes for Active, Quality Check, Training, Trash tabs
-- 2) Trigger-maintained O(1) corpus_oversight_counters table (instant unfiltered tab & status counts)
-- 3) SECURITY INVOKER paginated query, summary counts, and IDs RPCs respecting RLS
-- 4) Server-side SQL storage & index audit RPC so Edge Functions never scan 1M rows in JS memory

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

-- Search indexes (trigram & prefix)
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_filename_trgm
  ON public.corpus_uploads USING gin (original_filename extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_quality_notes_trgm
  ON public.corpus_uploads USING gin (quality_notes extensions.gin_trgm_ops)
  WHERE quality_notes IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_sha256_prefix
  ON public.corpus_uploads (lower(sha256) text_pattern_ops)
  WHERE sha256 IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_batch_id_text_trgm
  ON public.corpus_uploads USING gin ((batch_id::text) extensions.gin_trgm_ops);

-- Composite & partial tab/filter/sort indexes
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_active_tab_created_at
  ON public.corpus_uploads (created_at DESC, id DESC)
  WHERE is_trashed = false AND in_quality_queue = false AND training_status <> 'in_training';

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_active_tab_uploader_created_at
  ON public.corpus_uploads (uploaded_by, created_at DESC, id DESC)
  WHERE is_trashed = false AND in_quality_queue = false AND training_status <> 'in_training';

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_active_tab_status_created_at
  ON public.corpus_uploads (status, training_status, quality_status, created_at DESC, id DESC)
  WHERE is_trashed = false AND in_quality_queue = false AND training_status <> 'in_training';

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_qc_tab_sort
  ON public.corpus_uploads (quality_queued_at DESC NULLS LAST, created_at DESC, id DESC)
  WHERE is_trashed = false AND in_quality_queue = true;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_qc_tab_status_sort
  ON public.corpus_uploads (quality_status, quality_queued_at DESC NULLS LAST, created_at DESC, id DESC)
  WHERE is_trashed = false AND in_quality_queue = true;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_qc_tab_uploader_sort
  ON public.corpus_uploads (uploaded_by, quality_queued_at DESC NULLS LAST, created_at DESC, id DESC)
  WHERE is_trashed = false AND in_quality_queue = true;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_training_tab_sort
  ON public.corpus_uploads (training_queued_at DESC NULLS LAST, created_at DESC, id DESC)
  WHERE is_trashed = false AND in_quality_queue = false AND training_status = 'in_training';

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_training_tab_uploader_sort
  ON public.corpus_uploads (uploaded_by, training_queued_at DESC NULLS LAST, created_at DESC, id DESC)
  WHERE is_trashed = false AND in_quality_queue = false AND training_status = 'in_training';

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_trash_tab_sort
  ON public.corpus_uploads (trashed_at DESC NULLS LAST, created_at DESC, id DESC)
  WHERE is_trashed = true;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_trash_tab_uploader_sort
  ON public.corpus_uploads (uploaded_by, trashed_at DESC NULLS LAST, created_at DESC, id DESC)
  WHERE is_trashed = true;

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_dataset_active_sort
  ON public.corpus_uploads (dataset_name, is_trashed, created_at DESC, id DESC);

-- O(1) Global Oversight Counters Table (Admin-only via RLS)
CREATE TABLE IF NOT EXISTS public.corpus_oversight_counters (
  id TEXT PRIMARY KEY DEFAULT 'global',
  total_count BIGINT NOT NULL DEFAULT 0,
  active_count BIGINT NOT NULL DEFAULT 0,
  quality_check_count BIGINT NOT NULL DEFAULT 0,
  training_count BIGINT NOT NULL DEFAULT 0,
  trashed_count BIGINT NOT NULL DEFAULT 0,
  active_queued_count BIGINT NOT NULL DEFAULT 0,
  active_completed_count BIGINT NOT NULL DEFAULT 0,
  active_failed_count BIGINT NOT NULL DEFAULT 0,
  active_qc_passed_count BIGINT NOT NULL DEFAULT 0,
  active_needs_fix_count BIGINT NOT NULL DEFAULT 0,
  qc_review_count BIGINT NOT NULL DEFAULT 0,
  qc_needs_fix_count BIGINT NOT NULL DEFAULT 0,
  qc_passed_count BIGINT NOT NULL DEFAULT 0,
  trash_queued_count BIGINT NOT NULL DEFAULT 0,
  trash_in_training_count BIGINT NOT NULL DEFAULT 0,
  trash_completed_count BIGINT NOT NULL DEFAULT 0,
  trash_failed_count BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

REVOKE ALL ON public.corpus_oversight_counters FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.corpus_oversight_counters TO authenticated;
GRANT ALL ON public.corpus_oversight_counters TO service_role;

ALTER TABLE public.corpus_oversight_counters ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'corpus_oversight_counters'
      AND policyname = 'Admins can read corpus oversight counters'
  ) THEN
    CREATE POLICY "Admins can read corpus oversight counters"
      ON public.corpus_oversight_counters
      FOR SELECT
      TO authenticated
      USING ((select private.is_current_user_admin()));
  END IF;
END
$$;

-- Backfill global counters atomically
INSERT INTO public.corpus_oversight_counters (
  id,
  total_count,
  active_count,
  quality_check_count,
  training_count,
  trashed_count,
  active_queued_count,
  active_completed_count,
  active_failed_count,
  active_qc_passed_count,
  active_needs_fix_count,
  qc_review_count,
  qc_needs_fix_count,
  qc_passed_count,
  trash_queued_count,
  trash_in_training_count,
  trash_completed_count,
  trash_failed_count,
  updated_at
)
SELECT
  'global',
  COUNT(*)::BIGINT,
  COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training')::BIGINT,
  COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue)::BIGINT,
  COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status = 'in_training')::BIGINT,
  COUNT(*) FILTER (WHERE is_trashed)::BIGINT,
  COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'queued')::BIGINT,
  COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND (training_status = 'completed' OR status = 'completed'))::BIGINT,
  COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'failed')::BIGINT,
  COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND quality_status = 'quality_passed')::BIGINT,
  COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND quality_status = 'needs_fix')::BIGINT,
  COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'in_quality_check')::BIGINT,
  COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'needs_fix')::BIGINT,
  COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'quality_passed')::BIGINT,
  COUNT(*) FILTER (WHERE is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'queued')::BIGINT,
  COUNT(*) FILTER (WHERE is_trashed AND NOT in_quality_queue AND (training_status = 'in_training' OR status = 'processing'))::BIGINT,
  COUNT(*) FILTER (WHERE is_trashed AND (training_status = 'completed' OR status = 'completed'))::BIGINT,
  COUNT(*) FILTER (WHERE is_trashed AND status = 'failed')::BIGINT,
  now()
FROM public.corpus_uploads
ON CONFLICT (id) DO UPDATE SET
  total_count = EXCLUDED.total_count,
  active_count = EXCLUDED.active_count,
  quality_check_count = EXCLUDED.quality_check_count,
  training_count = EXCLUDED.training_count,
  trashed_count = EXCLUDED.trashed_count,
  active_queued_count = EXCLUDED.active_queued_count,
  active_completed_count = EXCLUDED.active_completed_count,
  active_failed_count = EXCLUDED.active_failed_count,
  active_qc_passed_count = EXCLUDED.active_qc_passed_count,
  active_needs_fix_count = EXCLUDED.active_needs_fix_count,
  qc_review_count = EXCLUDED.qc_review_count,
  qc_needs_fix_count = EXCLUDED.qc_needs_fix_count,
  qc_passed_count = EXCLUDED.qc_passed_count,
  trash_queued_count = EXCLUDED.trash_queued_count,
  trash_in_training_count = EXCLUDED.trash_in_training_count,
  trash_completed_count = EXCLUDED.trash_completed_count,
  trash_failed_count = EXCLUDED.trash_failed_count,
  updated_at = now();

-- Statement-level transition-table triggers for zero-contention O(1) counter deltas
CREATE OR REPLACE FUNCTION public.sync_corpus_oversight_counters_ins()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.corpus_oversight_counters c
  SET
    total_count = c.total_count + d.total_d,
    active_count = c.active_count + d.active_d,
    quality_check_count = c.quality_check_count + d.qc_d,
    training_count = c.training_count + d.train_d,
    trashed_count = c.trashed_count + d.trash_d,
    active_queued_count = c.active_queued_count + d.a_queued_d,
    active_completed_count = c.active_completed_count + d.a_comp_d,
    active_failed_count = c.active_failed_count + d.a_fail_d,
    active_qc_passed_count = c.active_qc_passed_count + d.a_qcp_d,
    active_needs_fix_count = c.active_needs_fix_count + d.a_qcf_d,
    qc_review_count = c.qc_review_count + d.q_rev_d,
    qc_needs_fix_count = c.qc_needs_fix_count + d.q_fix_d,
    qc_passed_count = c.qc_passed_count + d.q_pas_d,
    trash_queued_count = c.trash_queued_count + d.t_queued_d,
    trash_in_training_count = c.trash_in_training_count + d.t_train_d,
    trash_completed_count = c.trash_completed_count + d.t_comp_d,
    trash_failed_count = c.trash_failed_count + d.t_fail_d,
    updated_at = now()
  FROM (
    SELECT
      COUNT(*)::BIGINT AS total_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training')::BIGINT AS active_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue)::BIGINT AS qc_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status = 'in_training')::BIGINT AS train_d,
      COUNT(*) FILTER (WHERE is_trashed)::BIGINT AS trash_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'queued')::BIGINT AS a_queued_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND (training_status = 'completed' OR status = 'completed'))::BIGINT AS a_comp_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'failed')::BIGINT AS a_fail_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND quality_status = 'quality_passed')::BIGINT AS a_qcp_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND quality_status = 'needs_fix')::BIGINT AS a_qcf_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'in_quality_check')::BIGINT AS q_rev_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'needs_fix')::BIGINT AS q_fix_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'quality_passed')::BIGINT AS q_pas_d,
      COUNT(*) FILTER (WHERE is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'queued')::BIGINT AS t_queued_d,
      COUNT(*) FILTER (WHERE is_trashed AND NOT in_quality_queue AND (training_status = 'in_training' OR status = 'processing'))::BIGINT AS t_train_d,
      COUNT(*) FILTER (WHERE is_trashed AND (training_status = 'completed' OR status = 'completed'))::BIGINT AS t_comp_d,
      COUNT(*) FILTER (WHERE is_trashed AND status = 'failed')::BIGINT AS t_fail_d
    FROM new_rows
  ) d
  WHERE c.id = 'global' AND d.total_d <> 0;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_corpus_oversight_counters_del()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.corpus_oversight_counters c
  SET
    total_count = GREATEST(0, c.total_count - d.total_d),
    active_count = GREATEST(0, c.active_count - d.active_d),
    quality_check_count = GREATEST(0, c.quality_check_count - d.qc_d),
    training_count = GREATEST(0, c.training_count - d.train_d),
    trashed_count = GREATEST(0, c.trashed_count - d.trash_d),
    active_queued_count = GREATEST(0, c.active_queued_count - d.a_queued_d),
    active_completed_count = GREATEST(0, c.active_completed_count - d.a_comp_d),
    active_failed_count = GREATEST(0, c.active_failed_count - d.a_fail_d),
    active_qc_passed_count = GREATEST(0, c.active_qc_passed_count - d.a_qcp_d),
    active_needs_fix_count = GREATEST(0, c.active_needs_fix_count - d.a_qcf_d),
    qc_review_count = GREATEST(0, c.qc_review_count - d.q_rev_d),
    qc_needs_fix_count = GREATEST(0, c.qc_needs_fix_count - d.q_fix_d),
    qc_passed_count = GREATEST(0, c.qc_passed_count - d.q_pas_d),
    trash_queued_count = GREATEST(0, c.trash_queued_count - d.t_queued_d),
    trash_in_training_count = GREATEST(0, c.trash_in_training_count - d.t_train_d),
    trash_completed_count = GREATEST(0, c.trash_completed_count - d.t_comp_d),
    trash_failed_count = GREATEST(0, c.trash_failed_count - d.t_fail_d),
    updated_at = now()
  FROM (
    SELECT
      COUNT(*)::BIGINT AS total_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training')::BIGINT AS active_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue)::BIGINT AS qc_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status = 'in_training')::BIGINT AS train_d,
      COUNT(*) FILTER (WHERE is_trashed)::BIGINT AS trash_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'queued')::BIGINT AS a_queued_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND (training_status = 'completed' OR status = 'completed'))::BIGINT AS a_comp_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'failed')::BIGINT AS a_fail_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND quality_status = 'quality_passed')::BIGINT AS a_qcp_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND quality_status = 'needs_fix')::BIGINT AS a_qcf_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'in_quality_check')::BIGINT AS q_rev_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'needs_fix')::BIGINT AS q_fix_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'quality_passed')::BIGINT AS q_pas_d,
      COUNT(*) FILTER (WHERE is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'queued')::BIGINT AS t_queued_d,
      COUNT(*) FILTER (WHERE is_trashed AND NOT in_quality_queue AND (training_status = 'in_training' OR status = 'processing'))::BIGINT AS t_train_d,
      COUNT(*) FILTER (WHERE is_trashed AND (training_status = 'completed' OR status = 'completed'))::BIGINT AS t_comp_d,
      COUNT(*) FILTER (WHERE is_trashed AND status = 'failed')::BIGINT AS t_fail_d
    FROM old_rows
  ) d
  WHERE c.id = 'global' AND d.total_d <> 0;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_corpus_oversight_counters_upd()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.corpus_oversight_counters c
  SET
    active_count = GREATEST(0, c.active_count + n.active_d - o.active_d),
    quality_check_count = GREATEST(0, c.quality_check_count + n.qc_d - o.qc_d),
    training_count = GREATEST(0, c.training_count + n.train_d - o.train_d),
    trashed_count = GREATEST(0, c.trashed_count + n.trash_d - o.trash_d),
    active_queued_count = GREATEST(0, c.active_queued_count + n.a_queued_d - o.a_queued_d),
    active_completed_count = GREATEST(0, c.active_completed_count + n.a_comp_d - o.a_comp_d),
    active_failed_count = GREATEST(0, c.active_failed_count + n.a_fail_d - o.a_fail_d),
    active_qc_passed_count = GREATEST(0, c.active_qc_passed_count + n.a_qcp_d - o.a_qcp_d),
    active_needs_fix_count = GREATEST(0, c.active_needs_fix_count + n.a_qcf_d - o.a_qcf_d),
    qc_review_count = GREATEST(0, c.qc_review_count + n.q_rev_d - o.q_rev_d),
    qc_needs_fix_count = GREATEST(0, c.qc_needs_fix_count + n.q_fix_d - o.q_fix_d),
    qc_passed_count = GREATEST(0, c.qc_passed_count + n.q_pas_d - o.q_pas_d),
    trash_queued_count = GREATEST(0, c.trash_queued_count + n.t_queued_d - o.t_queued_d),
    trash_in_training_count = GREATEST(0, c.trash_in_training_count + n.t_train_d - o.t_train_d),
    trash_completed_count = GREATEST(0, c.trash_completed_count + n.t_comp_d - o.t_comp_d),
    trash_failed_count = GREATEST(0, c.trash_failed_count + n.t_fail_d - o.t_fail_d),
    updated_at = now()
  FROM (
    SELECT
      COUNT(*)::BIGINT AS rows_n,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training')::BIGINT AS active_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue)::BIGINT AS qc_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status = 'in_training')::BIGINT AS train_d,
      COUNT(*) FILTER (WHERE is_trashed)::BIGINT AS trash_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'queued')::BIGINT AS a_queued_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND (training_status = 'completed' OR status = 'completed'))::BIGINT AS a_comp_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'failed')::BIGINT AS a_fail_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND quality_status = 'quality_passed')::BIGINT AS a_qcp_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND quality_status = 'needs_fix')::BIGINT AS a_qcf_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'in_quality_check')::BIGINT AS q_rev_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'needs_fix')::BIGINT AS q_fix_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'quality_passed')::BIGINT AS q_pas_d,
      COUNT(*) FILTER (WHERE is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'queued')::BIGINT AS t_queued_d,
      COUNT(*) FILTER (WHERE is_trashed AND NOT in_quality_queue AND (training_status = 'in_training' OR status = 'processing'))::BIGINT AS t_train_d,
      COUNT(*) FILTER (WHERE is_trashed AND (training_status = 'completed' OR status = 'completed'))::BIGINT AS t_comp_d,
      COUNT(*) FILTER (WHERE is_trashed AND status = 'failed')::BIGINT AS t_fail_d
    FROM new_rows
  ) n,
  (
    SELECT
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training')::BIGINT AS active_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue)::BIGINT AS qc_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status = 'in_training')::BIGINT AS train_d,
      COUNT(*) FILTER (WHERE is_trashed)::BIGINT AS trash_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'queued')::BIGINT AS a_queued_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND (training_status = 'completed' OR status = 'completed'))::BIGINT AS a_comp_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'failed')::BIGINT AS a_fail_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND quality_status = 'quality_passed')::BIGINT AS a_qcp_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND quality_status = 'needs_fix')::BIGINT AS a_qcf_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'in_quality_check')::BIGINT AS q_rev_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'needs_fix')::BIGINT AS q_fix_d,
      COUNT(*) FILTER (WHERE NOT is_trashed AND in_quality_queue AND quality_status = 'quality_passed')::BIGINT AS q_pas_d,
      COUNT(*) FILTER (WHERE is_trashed AND NOT in_quality_queue AND training_status <> 'in_training' AND status = 'queued')::BIGINT AS t_queued_d,
      COUNT(*) FILTER (WHERE is_trashed AND NOT in_quality_queue AND (training_status = 'in_training' OR status = 'processing'))::BIGINT AS t_train_d,
      COUNT(*) FILTER (WHERE is_trashed AND (training_status = 'completed' OR status = 'completed'))::BIGINT AS t_comp_d,
      COUNT(*) FILTER (WHERE is_trashed AND status = 'failed')::BIGINT AS t_fail_d
    FROM old_rows
  ) o
  WHERE c.id = 'global' AND n.rows_n <> 0;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE TRIGGER trg_corpus_uploads_counters_ins
  AFTER INSERT ON public.corpus_uploads
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.sync_corpus_oversight_counters_ins();

CREATE OR REPLACE TRIGGER trg_corpus_uploads_counters_del
  AFTER DELETE ON public.corpus_uploads
  REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.sync_corpus_oversight_counters_del();

CREATE OR REPLACE TRIGGER trg_corpus_uploads_counters_upd
  AFTER UPDATE ON public.corpus_uploads
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.sync_corpus_oversight_counters_upd();

REVOKE ALL ON FUNCTION public.sync_corpus_oversight_counters_ins() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_corpus_oversight_counters_del() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_corpus_oversight_counters_upd() FROM PUBLIC, anon, authenticated;

-- Helper predicate matching frontend matchesStatusFilter identically (IMMUTABLE SQL)
CREATE OR REPLACE FUNCTION public.matches_corpus_status_filter(
  p_status TEXT,
  p_training_status TEXT,
  p_quality_status TEXT,
  p_in_quality_queue BOOLEAN,
  p_status_filter TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE COALESCE(NULLIF(trim(p_status_filter), ''), 'all')
    WHEN 'all' THEN true
    WHEN 'quality_check' THEN p_in_quality_queue OR p_quality_status = 'in_quality_check'
    WHEN 'in_quality_check' THEN p_in_quality_queue OR p_quality_status = 'in_quality_check'
    WHEN 'needs_fix' THEN p_quality_status = 'needs_fix'
    WHEN 'quality_passed' THEN p_quality_status = 'quality_passed'
    WHEN 'in_training' THEN NOT p_in_quality_queue AND (p_training_status = 'in_training' OR p_status = 'processing')
    WHEN 'processing' THEN NOT p_in_quality_queue AND (p_training_status = 'in_training' OR p_status = 'processing')
    WHEN 'completed' THEN p_training_status = 'completed' OR p_status = 'completed'
    WHEN 'queued' THEN p_status = 'queued' AND NOT p_in_quality_queue AND p_training_status <> 'in_training'
    ELSE p_status = p_status_filter
  END;
$$;

REVOKE ALL ON FUNCTION public.matches_corpus_status_filter(TEXT, TEXT, TEXT, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.matches_corpus_status_filter(TEXT, TEXT, TEXT, BOOLEAN, TEXT) TO authenticated, service_role;

-- Server-side paginated listing (SECURITY INVOKER -> 100% RLS enforced)
CREATE OR REPLACE FUNCTION public.list_corpus_uploads_page(
  p_scope TEXT DEFAULT 'active',
  p_mine_only BOOLEAN DEFAULT false,
  p_include_all_non_trashed_in_active BOOLEAN DEFAULT false,
  p_contributor_id UUID DEFAULT NULL,
  p_status_filter TEXT DEFAULT 'all',
  p_dataset_name TEXT DEFAULT 'all',
  p_search TEXT DEFAULT '',
  p_matching_contributor_ids UUID[] DEFAULT NULL,
  p_sort_order TEXT DEFAULT 'desc',
  p_limit INT DEFAULT 100,
  p_offset INT DEFAULT 0
)
RETURNS TABLE (
  id UUID,
  corpus_seq INTEGER,
  batch_id UUID,
  uploaded_by UUID,
  original_filename TEXT,
  storage_path TEXT,
  file_size_bytes BIGINT,
  sha256 TEXT,
  mime_type TEXT,
  dataset_name TEXT,
  model_version TEXT,
  status TEXT,
  error_message TEXT,
  is_trashed BOOLEAN,
  trashed_at TIMESTAMPTZ,
  trashed_by UUID,
  training_status TEXT,
  training_queued_at TIMESTAMPTZ,
  in_quality_queue BOOLEAN,
  quality_status TEXT,
  quality_notes TEXT,
  quality_queued_at TIMESTAMPTZ,
  quality_checked_at TIMESTAMPTZ,
  completed_at TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_scope TEXT := COALESCE(NULLIF(trim(p_scope), ''), 'active');
  v_sort TEXT := CASE WHEN lower(trim(COALESCE(p_sort_order, 'desc'))) = 'asc' THEN 'asc' ELSE 'desc' END;
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
  v_offset INT := GREATEST(COALESCE(p_offset, 0), 0);
  v_search TEXT := trim(COALESCE(p_search, ''));
  v_search_nohash TEXT := CASE WHEN v_search LIKE '#%' THEN substr(v_search, 2) ELSE v_search END;
  v_seq_target INTEGER := CASE WHEN v_search_nohash ~ '^[0-9]{1,9}$' THEN v_search_nohash::INTEGER ELSE NULL END;
  v_search_like TEXT := CASE WHEN v_search <> '' THEN '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%' ELSE NULL END;
  v_sha_prefix TEXT := CASE WHEN length(v_search) >= 4 AND v_search ~ '^[0-9a-fA-F]+$' THEN lower(v_search) || '%' ELSE NULL END;
  v_status TEXT := COALESCE(NULLIF(trim(p_status_filter), ''), 'all');
  v_dataset TEXT := COALESCE(NULLIF(trim(p_dataset_name), ''), 'all');
  v_uid UUID := auth.uid();
BEGIN
  RETURN QUERY
  SELECT
    cu.id,
    cu.corpus_seq,
    cu.batch_id,
    cu.uploaded_by,
    cu.original_filename,
    cu.storage_path,
    cu.file_size_bytes,
    cu.sha256,
    cu.mime_type,
    cu.dataset_name,
    cu.model_version,
    cu.status,
    cu.error_message,
    cu.is_trashed,
    cu.trashed_at,
    cu.trashed_by,
    cu.training_status,
    cu.training_queued_at,
    cu.in_quality_queue,
    cu.quality_status,
    cu.quality_notes,
    cu.quality_queued_at,
    cu.quality_checked_at,
    cu.completed_at,
    cu.created_at
  FROM public.corpus_uploads cu
  WHERE
    (NOT p_mine_only OR cu.uploaded_by = v_uid)
    AND (p_contributor_id IS NULL OR cu.uploaded_by = p_contributor_id)
    AND (v_dataset = 'all' OR cu.dataset_name = v_dataset)
    AND (
      CASE v_scope
        WHEN 'trash' THEN cu.is_trashed = true
        WHEN 'quality_check' THEN cu.is_trashed = false AND cu.in_quality_queue = true
        WHEN 'training' THEN cu.is_trashed = false AND cu.in_quality_queue = false AND cu.training_status = 'in_training'
        ELSE
          cu.is_trashed = false
          AND (p_include_all_non_trashed_in_active OR (cu.in_quality_queue = false AND cu.training_status <> 'in_training'))
      END
    )
    AND (
      v_status = 'all'
      OR public.matches_corpus_status_filter(cu.status, cu.training_status, cu.quality_status, cu.in_quality_queue, v_status)
    )
    AND (
      v_search = ''
      OR (v_seq_target IS NOT NULL AND cu.corpus_seq = v_seq_target)
      OR (v_sha_prefix IS NOT NULL AND lower(cu.sha256) LIKE v_sha_prefix)
      OR cu.original_filename ILIKE v_search_like ESCAPE '\'
      OR (cu.batch_id::text) ILIKE v_search_like ESCAPE '\'
      OR cu.dataset_name ILIKE v_search_like ESCAPE '\'
      OR (cu.quality_notes IS NOT NULL AND cu.quality_notes ILIKE v_search_like ESCAPE '\')
      OR (p_matching_contributor_ids IS NOT NULL AND cu.uploaded_by = ANY(p_matching_contributor_ids))
    )
  ORDER BY
    CASE WHEN v_sort = 'asc' AND v_scope = 'trash' THEN COALESCE(cu.trashed_at, cu.created_at) END ASC NULLS LAST,
    CASE WHEN v_sort = 'asc' AND v_scope = 'quality_check' THEN COALESCE(cu.quality_queued_at, cu.created_at) END ASC NULLS LAST,
    CASE WHEN v_sort = 'asc' AND v_scope = 'training' THEN COALESCE(cu.training_queued_at, cu.created_at) END ASC NULLS LAST,
    CASE WHEN v_sort = 'asc' AND v_scope = 'active' THEN cu.created_at END ASC,
    CASE WHEN v_sort = 'desc' AND v_scope = 'trash' THEN COALESCE(cu.trashed_at, cu.created_at) END DESC NULLS LAST,
    CASE WHEN v_sort = 'desc' AND v_scope = 'quality_check' THEN COALESCE(cu.quality_queued_at, cu.created_at) END DESC NULLS LAST,
    CASE WHEN v_sort = 'desc' AND v_scope = 'training' THEN COALESCE(cu.training_queued_at, cu.created_at) END DESC NULLS LAST,
    CASE WHEN v_sort = 'desc' AND v_scope = 'active' THEN cu.created_at END DESC,
    CASE WHEN v_sort = 'asc' THEN cu.id END ASC,
    CASE WHEN v_sort = 'desc' THEN cu.id END DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.list_corpus_uploads_page(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[], TEXT, INT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_corpus_uploads_page(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[], TEXT, INT, INT) TO authenticated;

-- Server-side lean UUID list for bulk Select All (capped at 5,000, SECURITY INVOKER)
CREATE OR REPLACE FUNCTION public.list_corpus_upload_ids(
  p_scope TEXT DEFAULT 'active',
  p_mine_only BOOLEAN DEFAULT false,
  p_include_all_non_trashed_in_active BOOLEAN DEFAULT false,
  p_contributor_id UUID DEFAULT NULL,
  p_status_filter TEXT DEFAULT 'all',
  p_dataset_name TEXT DEFAULT 'all',
  p_search TEXT DEFAULT '',
  p_matching_contributor_ids UUID[] DEFAULT NULL,
  p_sort_order TEXT DEFAULT 'desc',
  p_limit INT DEFAULT 5000
)
RETURNS TABLE (id UUID)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT p.id
  FROM public.list_corpus_uploads_page(
    p_scope,
    p_mine_only,
    p_include_all_non_trashed_in_active,
    p_contributor_id,
    p_status_filter,
    p_dataset_name,
    p_search,
    p_matching_contributor_ids,
    p_sort_order,
    LEAST(GREATEST(COALESCE(p_limit, 5000), 1), 5000),
    0
  ) p;
$$;

REVOKE ALL ON FUNCTION public.list_corpus_upload_ids(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[], TEXT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_corpus_upload_ids(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[], TEXT, INT) TO authenticated;

-- Fast O(1)-backed Oversight Tab & Status Counts RPC (SECURITY INVOKER)
CREATE OR REPLACE FUNCTION public.get_corpus_oversight_summary(
  p_scope TEXT DEFAULT 'active',
  p_mine_only BOOLEAN DEFAULT false,
  p_include_all_non_trashed_in_active BOOLEAN DEFAULT false,
  p_contributor_id UUID DEFAULT NULL,
  p_status_filter TEXT DEFAULT 'all',
  p_dataset_name TEXT DEFAULT 'all',
  p_search TEXT DEFAULT '',
  p_matching_contributor_ids UUID[] DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_scope TEXT := COALESCE(NULLIF(trim(p_scope), ''), 'active');
  v_status TEXT := COALESCE(NULLIF(trim(p_status_filter), ''), 'all');
  v_dataset TEXT := COALESCE(NULLIF(trim(p_dataset_name), ''), 'all');
  v_search TEXT := trim(COALESCE(p_search, ''));
  v_search_nohash TEXT := CASE WHEN v_search LIKE '#%' THEN substr(v_search, 2) ELSE v_search END;
  v_seq_target INTEGER := CASE WHEN v_search_nohash ~ '^[0-9]{1,9}$' THEN v_search_nohash::INTEGER ELSE NULL END;
  v_search_like TEXT := CASE WHEN v_search <> '' THEN '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%' ELSE NULL END;
  v_sha_prefix TEXT := CASE WHEN length(v_search) >= 4 AND v_search ~ '^[0-9a-fA-F]+$' THEN lower(v_search) || '%' ELSE NULL END;
  v_uid UUID := auth.uid();
  v_is_admin BOOLEAN := private.is_current_user_admin();
  v_use_global_counters BOOLEAN := (
    v_is_admin
    AND NOT p_mine_only
    AND NOT p_include_all_non_trashed_in_active
  );
  v_has_other_filters BOOLEAN := (
    p_contributor_id IS NOT NULL
    OR v_dataset <> 'all'
    OR v_search <> ''
  );
  v_counter RECORD;
  v_tab_active BIGINT := 0;
  v_tab_qc BIGINT := 0;
  v_tab_training BIGINT := 0;
  v_tab_trash BIGINT := 0;
  v_sc_all BIGINT := 0;
  v_sc_queued BIGINT := 0;
  v_sc_in_qc BIGINT := 0;
  v_sc_needs_fix BIGINT := 0;
  v_sc_qc_passed BIGINT := 0;
  v_sc_in_training BIGINT := 0;
  v_sc_completed BIGINT := 0;
  v_sc_failed BIGINT := 0;
  v_filtered_total BIGINT := 0;
  v_datasets TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF v_use_global_counters THEN
    SELECT * INTO v_counter
    FROM public.corpus_oversight_counters
    WHERE id = 'global';

    v_tab_active := COALESCE(v_counter.active_count, 0);
    v_tab_qc := COALESCE(v_counter.quality_check_count, 0);
    v_tab_training := COALESCE(v_counter.training_count, 0);
    v_tab_trash := COALESCE(v_counter.trashed_count, 0);
  ELSE
    SELECT
      COUNT(*) FILTER (WHERE NOT cu.is_trashed AND (p_include_all_non_trashed_in_active OR (NOT cu.in_quality_queue AND cu.training_status <> 'in_training')))::BIGINT,
      COUNT(*) FILTER (WHERE NOT cu.is_trashed AND cu.in_quality_queue)::BIGINT,
      COUNT(*) FILTER (WHERE NOT cu.is_trashed AND NOT cu.in_quality_queue AND cu.training_status = 'in_training')::BIGINT,
      COUNT(*) FILTER (WHERE cu.is_trashed)::BIGINT
    INTO v_tab_active, v_tab_qc, v_tab_training, v_tab_trash
    FROM public.corpus_uploads cu
    WHERE (NOT p_mine_only OR cu.uploaded_by = v_uid);
  END IF;

  IF v_use_global_counters AND NOT v_has_other_filters THEN
    IF v_scope = 'active' THEN
      v_sc_all := v_tab_active;
      v_sc_queued := COALESCE(v_counter.active_queued_count, 0);
      v_sc_in_qc := 0;
      v_sc_needs_fix := COALESCE(v_counter.active_needs_fix_count, 0);
      v_sc_qc_passed := COALESCE(v_counter.active_qc_passed_count, 0);
      v_sc_in_training := 0;
      v_sc_completed := COALESCE(v_counter.active_completed_count, 0);
      v_sc_failed := COALESCE(v_counter.active_failed_count, 0);
    ELSIF v_scope = 'quality_check' THEN
      v_sc_all := v_tab_qc;
      v_sc_queued := 0;
      v_sc_in_qc := v_tab_qc;
      v_sc_needs_fix := COALESCE(v_counter.qc_needs_fix_count, 0);
      v_sc_qc_passed := COALESCE(v_counter.qc_passed_count, 0);
      v_sc_in_training := 0;
      v_sc_completed := 0;
      v_sc_failed := 0;
    ELSIF v_scope = 'training' THEN
      v_sc_all := v_tab_training;
      v_sc_in_training := v_tab_training;
      SELECT
        COUNT(*) FILTER (WHERE cu.quality_status = 'needs_fix')::BIGINT,
        COUNT(*) FILTER (WHERE cu.quality_status = 'quality_passed')::BIGINT,
        COUNT(*) FILTER (WHERE cu.status = 'failed')::BIGINT
      INTO v_sc_needs_fix, v_sc_qc_passed, v_sc_failed
      FROM public.corpus_uploads cu
      WHERE cu.is_trashed = false AND cu.in_quality_queue = false AND cu.training_status = 'in_training';
    ELSE
      v_sc_all := v_tab_trash;
      v_sc_queued := COALESCE(v_counter.trash_queued_count, 0);
      v_sc_in_training := COALESCE(v_counter.trash_in_training_count, 0);
      v_sc_completed := COALESCE(v_counter.trash_completed_count, 0);
      v_sc_failed := COALESCE(v_counter.trash_failed_count, 0);
      SELECT
        COUNT(*) FILTER (WHERE cu.in_quality_queue OR cu.quality_status = 'in_quality_check')::BIGINT,
        COUNT(*) FILTER (WHERE cu.quality_status = 'needs_fix')::BIGINT,
        COUNT(*) FILTER (WHERE cu.quality_status = 'quality_passed')::BIGINT
      INTO v_sc_in_qc, v_sc_needs_fix, v_sc_qc_passed
      FROM public.corpus_uploads cu
      WHERE cu.is_trashed = true;
    END IF;
  ELSE
    SELECT
      COUNT(*)::BIGINT,
      COUNT(*) FILTER (WHERE cu.status = 'queued' AND NOT cu.in_quality_queue AND cu.training_status <> 'in_training')::BIGINT,
      COUNT(*) FILTER (WHERE cu.in_quality_queue OR cu.quality_status = 'in_quality_check')::BIGINT,
      COUNT(*) FILTER (WHERE cu.quality_status = 'needs_fix')::BIGINT,
      COUNT(*) FILTER (WHERE cu.quality_status = 'quality_passed')::BIGINT,
      COUNT(*) FILTER (WHERE NOT cu.in_quality_queue AND (cu.training_status = 'in_training' OR cu.status = 'processing'))::BIGINT,
      COUNT(*) FILTER (WHERE cu.training_status = 'completed' OR cu.status = 'completed')::BIGINT,
      COUNT(*) FILTER (WHERE cu.status = 'failed')::BIGINT
    INTO
      v_sc_all,
      v_sc_queued,
      v_sc_in_qc,
      v_sc_needs_fix,
      v_sc_qc_passed,
      v_sc_in_training,
      v_sc_completed,
      v_sc_failed
    FROM public.corpus_uploads cu
    WHERE
      (NOT p_mine_only OR cu.uploaded_by = v_uid)
      AND (p_contributor_id IS NULL OR cu.uploaded_by = p_contributor_id)
      AND (v_dataset = 'all' OR cu.dataset_name = v_dataset)
      AND (
        CASE v_scope
          WHEN 'trash' THEN cu.is_trashed = true
          WHEN 'quality_check' THEN cu.is_trashed = false AND cu.in_quality_queue = true
          WHEN 'training' THEN cu.is_trashed = false AND cu.in_quality_queue = false AND cu.training_status = 'in_training'
          ELSE
            cu.is_trashed = false
            AND (p_include_all_non_trashed_in_active OR (cu.in_quality_queue = false AND cu.training_status <> 'in_training'))
        END
      )
      AND (
        v_search = ''
        OR (v_seq_target IS NOT NULL AND cu.corpus_seq = v_seq_target)
        OR (v_sha_prefix IS NOT NULL AND lower(cu.sha256) LIKE v_sha_prefix)
        OR cu.original_filename ILIKE v_search_like ESCAPE '\'
        OR (cu.batch_id::text) ILIKE v_search_like ESCAPE '\'
        OR cu.dataset_name ILIKE v_search_like ESCAPE '\'
        OR (cu.quality_notes IS NOT NULL AND cu.quality_notes ILIKE v_search_like ESCAPE '\')
        OR (p_matching_contributor_ids IS NOT NULL AND cu.uploaded_by = ANY(p_matching_contributor_ids))
      );
  END IF;

  v_filtered_total := CASE v_status
    WHEN 'all' THEN v_sc_all
    WHEN 'queued' THEN v_sc_queued
    WHEN 'quality_check' THEN v_sc_in_qc
    WHEN 'in_quality_check' THEN v_sc_in_qc
    WHEN 'needs_fix' THEN v_sc_needs_fix
    WHEN 'quality_passed' THEN v_sc_qc_passed
    WHEN 'in_training' THEN v_sc_in_training
    WHEN 'processing' THEN v_sc_in_training
    WHEN 'completed' THEN v_sc_completed
    WHEN 'failed' THEN v_sc_failed
    ELSE v_sc_all
  END;

  SELECT COALESCE(ARRAY(
    SELECT d.dataset_name
    FROM (
      SELECT DISTINCT cu.dataset_name
      FROM public.corpus_uploads cu
      WHERE (NOT p_mine_only OR cu.uploaded_by = v_uid)
      ORDER BY cu.dataset_name ASC
      LIMIT 50
    ) d
  ), ARRAY[]::TEXT[])
  INTO v_datasets;

  RETURN jsonb_build_object(
    'tab_counts', jsonb_build_object(
      'active', v_tab_active,
      'quality_check', v_tab_qc,
      'training', v_tab_training,
      'trashed', v_tab_trash
    ),
    'status_counts', jsonb_build_object(
      'all', v_sc_all,
      'queued', v_sc_queued,
      'in_quality_check', v_sc_in_qc,
      'needs_fix', v_sc_needs_fix,
      'quality_passed', v_sc_qc_passed,
      'in_training', v_sc_in_training,
      'completed', v_sc_completed,
      'failed', v_sc_failed
    ),
    'filtered_total', v_filtered_total,
    'datasets', to_jsonb(v_datasets)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_corpus_oversight_summary(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_corpus_oversight_summary(TEXT, BOOLEAN, BOOLEAN, UUID, TEXT, TEXT, TEXT, UUID[]) TO authenticated;

-- Server-side SQL Storage & Index Audit RPC so Edge Functions never transfer 1M rows into Deno memory
CREATE OR REPLACE FUNCTION public.run_corpus_storage_and_index_audit()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage
AS $$
DECLARE
  v_storage_audit JSONB;
  v_missing_from_storage JSONB;
  v_orphaned_storage JSONB;
  v_storage_count INT := 0;
  v_total_uploads BIGINT := 0;
  v_published_uploads BIGINT := 0;
  v_failed_uploads BIGINT := 0;
  v_missing_seq_uploads BIGINT := 0;
  v_indexed_batches BIGINT := 0;
  v_unindexed_batches TEXT[] := ARRAY[]::TEXT[];
  v_removed_batches TEXT[] := ARRAY[]::TEXT[];
  v_has_drift BOOLEAN := false;
BEGIN
  v_storage_audit := public.get_corpus_storage_audit();
  v_storage_count := COALESCE((v_storage_audit->>'storage_objects_count')::INT, 0);
  v_total_uploads := COALESCE((v_storage_audit->>'db_total_uploads')::BIGINT, 0);
  v_published_uploads := COALESCE((v_storage_audit->>'db_published_uploads')::BIGINT, 0);
  v_failed_uploads := COALESCE((v_storage_audit->>'db_failed_uploads')::BIGINT, 0);
  v_missing_seq_uploads := COALESCE((v_storage_audit->>'db_missing_seq_uploads')::BIGINT, 0);
  v_indexed_batches := COALESCE((v_storage_audit->>'indexed_archives_count')::BIGINT, 0);
  v_missing_from_storage := COALESCE(v_storage_audit->'missing_from_storage', '[]'::jsonb);
  v_orphaned_storage := COALESCE(v_storage_audit->'orphaned_storage_objects', '[]'::jsonb);

  SELECT COALESCE(ARRAY(
    SELECT u.batch_id::TEXT
    FROM public.corpus_uploads u
    WHERE u.is_trashed = false
      AND u.status <> 'failed'
      AND NOT EXISTS (
        SELECT 1
        FROM public.corpus_index_batches b
        WHERE b.indexed_active = true
          AND (
            b.batch_id = u.batch_id::TEXT
            OR (u.corpus_seq IS NOT NULL AND b.published_corpus_seq = u.corpus_seq)
            OR (u.sha256 IS NOT NULL AND (b.source_sha256 = u.sha256 OR b.candidate_sha256 = u.sha256))
          )
      )
    ORDER BY u.created_at ASC
    LIMIT 1000
  ), ARRAY[]::TEXT[])
  INTO v_unindexed_batches;

  SELECT COALESCE(ARRAY(
    SELECT b.batch_id
    FROM public.corpus_index_batches b
    WHERE b.indexed_active = true
      AND NOT EXISTS (
        SELECT 1
        FROM public.corpus_uploads u
        WHERE u.is_trashed = false
          AND u.status <> 'failed'
          AND (
            (b.published_corpus_seq IS NOT NULL AND u.corpus_seq = b.published_corpus_seq)
            OR (b.published_corpus_seq IS NULL AND u.batch_id::TEXT = b.batch_id)
          )
      )
    LIMIT 1000
  ), ARRAY[]::TEXT[])
  INTO v_removed_batches;

  v_has_drift := (
    jsonb_array_length(v_missing_from_storage) > 0
    OR COALESCE(array_length(v_unindexed_batches, 1), 0) > 0
    OR COALESCE(array_length(v_removed_batches, 1), 0) > 0
    OR v_missing_seq_uploads > 0
  );

  UPDATE public.corpus_reconciliation_state
  SET
    storage_objects_count = v_storage_count,
    indexed_archives_count = v_indexed_batches,
    missing_archives = v_missing_from_storage,
    index_status = CASE
      WHEN jsonb_array_length(v_missing_from_storage) > 0 THEN 'partial'
      WHEN v_has_drift THEN 'stale'
      ELSE index_status
    END,
    unindexed_archives = CASE WHEN v_has_drift THEN v_unindexed_batches ELSE unindexed_archives END,
    removed_archives = CASE WHEN v_has_drift THEN v_removed_batches ELSE removed_archives END,
    audit_summary = jsonb_build_object(
      'storage_objects_count', v_storage_count,
      'db_total_uploads', v_total_uploads,
      'db_published_uploads', v_published_uploads,
      'db_failed_uploads', v_failed_uploads,
      'db_missing_seq_uploads', v_missing_seq_uploads,
      'indexed_archives_count', v_indexed_batches,
      'missing_from_storage_count', jsonb_array_length(v_missing_from_storage),
      'orphaned_storage_objects_count', jsonb_array_length(v_orphaned_storage),
      'orphaned_storage_objects', (
        SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
        FROM (SELECT elem FROM jsonb_array_elements(v_orphaned_storage) AS elem LIMIT 100) sub
      )
    )
  WHERE id = 'primary';

  RETURN jsonb_build_object(
    'ok', true,
    'has_drift', v_has_drift,
    'storage_objects_count', v_storage_count,
    'db_published_uploads', v_published_uploads,
    'indexed_archives_count', v_indexed_batches
  );
END;
$$;

REVOKE ALL ON FUNCTION public.run_corpus_storage_and_index_audit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_corpus_storage_and_index_audit() TO service_role;
