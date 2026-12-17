-- ============================================================================
-- 26. Training selection: quality policy, preview and frozen exports
-- ============================================================================
-- Decides which archives and cases go into a training run, using human review
-- (case_quality), contributor tiers and flagged archives. A policy is previewed
-- live; an export freezes the decision per archive so a run is reproducible.
-- This SQL is the only place the selection rule lives; the website, the CLI
-- and static-suite/r12_quality_manifest.py only read its output.
-- Design: docs/decisions/0005-training-selection.md

-- Fills defaults and validates a policy:
--   min_overall          reviewed case kept only if approved and final_overall >= this (1..5, default 3.5)
--   unreviewed_tiers     contributor tiers whose unreviewed cases are kept (default new, standard, trusted)
--   exclude_flagged      unreviewed cases of flagged archives are dropped (default true)
--   formats              'r12' (r12.1-zip/1) and/or 'legacy' (older v22 archives); default r12 only
--   tier_weights         sample weight for unreviewed cases per tier (0..1)
CREATE OR REPLACE FUNCTION private.training_policy(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v JSONB := COALESCE(p, '{}'::JSONB);
  v_min NUMERIC;
  v_tiers TEXT[];
  v_formats TEXT[];
  v_weights JSONB;
  v_key TEXT;
BEGIN
  IF jsonb_typeof(v) <> 'object' THEN
    RAISE EXCEPTION 'invalid_policy' USING ERRCODE = '22023';
  END IF;
  v_min := COALESCE((v ->> 'min_overall')::NUMERIC, 3.5);
  IF v_min < 1 OR v_min > 5 THEN
    RAISE EXCEPTION 'invalid_policy_min_overall' USING ERRCODE = '22023';
  END IF;
  v_tiers := CASE WHEN jsonb_typeof(v -> 'unreviewed_tiers') = 'array'
                  THEN ARRAY(SELECT jsonb_array_elements_text(v -> 'unreviewed_tiers'))
                  ELSE ARRAY['new', 'standard', 'trusted'] END;
  IF NOT v_tiers <@ ARRAY['new', 'standard', 'trusted', 'at_risk'] THEN
    RAISE EXCEPTION 'invalid_policy_tier' USING ERRCODE = '22023';
  END IF;
  v_formats := CASE WHEN jsonb_typeof(v -> 'formats') = 'array'
                    THEN ARRAY(SELECT jsonb_array_elements_text(v -> 'formats'))
                    ELSE ARRAY['r12'] END;
  IF cardinality(v_formats) = 0 OR NOT v_formats <@ ARRAY['r12', 'legacy'] THEN
    RAISE EXCEPTION 'invalid_policy_format' USING ERRCODE = '22023';
  END IF;
  v_weights := jsonb_build_object('trusted', 1.0, 'standard', 0.8, 'new', 0.6, 'at_risk', 0.3)
               || COALESCE(v -> 'tier_weights', '{}'::JSONB);
  FOR v_key IN SELECT jsonb_object_keys(v_weights) LOOP
    IF v_key NOT IN ('trusted', 'standard', 'new', 'at_risk')
       OR jsonb_typeof(v_weights -> v_key) <> 'number'
       OR (v_weights ->> v_key)::NUMERIC < 0 OR (v_weights ->> v_key)::NUMERIC > 1 THEN
      RAISE EXCEPTION 'invalid_policy_weight' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  RETURN jsonb_build_object(
    'min_overall', v_min,
    'unreviewed_tiers', to_jsonb(ARRAY(SELECT DISTINCT t FROM unnest(v_tiers) t ORDER BY t)),
    'exclude_flagged', COALESCE((v ->> 'exclude_flagged')::BOOLEAN, true),
    'formats', to_jsonb(ARRAY(SELECT DISTINCT f FROM unnest(v_formats) f ORDER BY f)),
    'tier_weights', v_weights
  );
END;
$$;

-- Per-archive plan for a (normalised) policy.
--   decision 'include': unreviewed cases kept with unreviewed_weight; reviewed cases follow `cases`
--   decision 'exclude': nothing from this archive (reason says why)
--   cases: [{case_id, include, weight, reason}] for every reviewed case of the archive
-- Reviewed, approved cases at or above min_overall are kept with weight final_overall / 5 even when
-- the archive's unreviewed cases are dropped (a person checked them).
CREATE OR REPLACE FUNCTION private.training_archive_plan(p_policy JSONB)
RETURNS TABLE (
  upload_id UUID,
  corpus_seq INTEGER,
  storage_path TEXT,
  sha256 TEXT,
  format TEXT,
  author_id UUID,
  tier TEXT,
  case_count INTEGER,
  decision TEXT,
  reason TEXT,
  unreviewed_weight NUMERIC,
  cases JSONB
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH pol AS (SELECT private.training_policy(p_policy) AS p),
  tiers AS (SELECT q.user_id, q.tier FROM private.contributor_review_quality() q),
  flags AS (
    SELECT cq.upload_id
    FROM public.case_quality cq
    WHERE cq.final_verdict IS NOT NULL
    GROUP BY cq.upload_id
    HAVING count(*) FILTER (WHERE cq.final_verdict = 'rejected') >= 1
        OR count(*) FILTER (WHERE cq.final_verdict = 'needs_fix') >= 2
        OR count(*) FILTER (WHERE cq.final_verdict <> 'approved')::NUMERIC / count(*) >= 0.5
  ),
  reviewed AS (
    SELECT cq.upload_id,
           jsonb_agg(jsonb_build_object(
             'case_id', cq.case_id,
             'include', COALESCE(cq.final_verdict = 'approved' AND cq.final_overall >= (pol.p ->> 'min_overall')::NUMERIC, false),
             'weight', CASE WHEN cq.final_verdict = 'approved' AND cq.final_overall >= (pol.p ->> 'min_overall')::NUMERIC
                            THEN round(cq.final_overall / 5, 2) ELSE 0 END,
             'reason', CASE
               WHEN cq.status = 'disputed' THEN 'disputed'
               WHEN cq.final_verdict = 'rejected' THEN 'rejected'
               WHEN cq.final_verdict = 'needs_fix' THEN 'needs_fix'
               WHEN cq.final_overall < (pol.p ->> 'min_overall')::NUMERIC THEN 'below_min_overall'
               ELSE 'human_approved' END
           ) ORDER BY cq.case_id) AS cases
    FROM public.case_quality cq, pol
    GROUP BY cq.upload_id
  ),
  base AS (
    SELECT u.id, u.corpus_seq, u.storage_path, u.sha256,
           CASE WHEN u.format_version = 'r12.1-zip/1' THEN 'r12' ELSE 'legacy' END AS fmt,
           u.uploaded_by, COALESCE(t.tier, 'new') AS tier,
           COALESCE((u.r12_summary ->> 'case_count')::INTEGER, cardinality(u.v21_case_raw_hashes)) AS case_count,
           (f.upload_id IS NOT NULL) AS flagged,
           r.cases
    FROM public.corpus_uploads u
    LEFT JOIN tiers t ON t.user_id = u.uploaded_by
    LEFT JOIN flags f ON f.upload_id = u.id
    LEFT JOIN reviewed r ON r.upload_id = u.id
    WHERE NOT u.is_trashed AND u.corpus_seq IS NOT NULL AND u.status <> 'failed'
  )
  SELECT b.id, b.corpus_seq, b.storage_path, b.sha256, b.fmt, b.uploaded_by, b.tier, b.case_count,
         d.decision, d.reason,
         CASE WHEN d.decision = 'include' THEN (pol.p -> 'tier_weights' ->> b.tier)::NUMERIC ELSE 0 END,
         COALESCE(b.cases, '[]'::JSONB)
  FROM base b, pol,
  LATERAL (
    SELECT CASE
             WHEN NOT (pol.p -> 'formats') ? b.fmt THEN 'exclude'
             WHEN (pol.p ->> 'exclude_flagged')::BOOLEAN AND b.flagged THEN 'exclude'
             WHEN NOT (pol.p -> 'unreviewed_tiers') ? b.tier THEN 'exclude'
             ELSE 'include' END AS decision,
           CASE
             WHEN NOT (pol.p -> 'formats') ? b.fmt THEN 'format_excluded'
             WHEN (pol.p ->> 'exclude_flagged')::BOOLEAN AND b.flagged THEN 'flagged_archive'
             WHEN NOT (pol.p -> 'unreviewed_tiers') ? b.tier THEN 'tier_excluded'
             ELSE 'included' END AS reason
  ) d;
$$;
REVOKE ALL ON FUNCTION private.training_archive_plan(JSONB) FROM PUBLIC, anon, authenticated;

-- Totals for a plan (shared by the live preview and frozen exports).
CREATE OR REPLACE FUNCTION private.training_plan_summary(p_policy JSONB)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH plan AS (SELECT * FROM private.training_archive_plan(p_policy)),
  cs AS (
    SELECT p.upload_id, p.decision, c
    FROM plan p, jsonb_array_elements(p.cases) c
  ),
  per_archive AS (
    SELECT p.*,
           (SELECT count(*) FROM jsonb_array_elements(p.cases)) AS reviewed_n,
           (SELECT count(*) FROM jsonb_array_elements(p.cases) c WHERE (c ->> 'include')::BOOLEAN) AS kept_reviewed
    FROM plan p
  )
  SELECT jsonb_build_object(
    'policy', private.training_policy(p_policy),
    'archives_total', (SELECT count(*) FROM plan),
    'archives_included', (SELECT count(*) FROM plan WHERE decision = 'include'),
    'archives_excluded', (SELECT COALESCE(jsonb_object_agg(reason, n), '{}'::JSONB) FROM (
        SELECT reason, count(*) AS n FROM plan WHERE decision = 'exclude' GROUP BY reason) x),
    -- Estimated cases: all cases of included archives minus dropped reviewed ones,
    -- plus kept reviewed cases of excluded archives. Archives with unknown counts are skipped.
    'cases_estimated', (SELECT COALESCE(sum(
        CASE WHEN decision = 'include' THEN COALESCE(case_count, 0) - (reviewed_n - kept_reviewed)
             ELSE kept_reviewed END), 0) FROM per_archive),
    'archives_unknown_case_count', (SELECT count(*) FROM plan WHERE decision = 'include' AND case_count IS NULL),
    'cases_human_approved', (SELECT count(*) FROM cs WHERE (c ->> 'include')::BOOLEAN),
    'cases_dropped_by_review', (SELECT COALESCE(jsonb_object_agg(reason, n), '{}'::JSONB) FROM (
        SELECT c ->> 'reason' AS reason, count(*) AS n FROM cs WHERE NOT (c ->> 'include')::BOOLEAN GROUP BY 1) x),
    'by_tier', (SELECT jsonb_object_agg(tier, jsonb_build_object('included', inc, 'excluded', exc)) FROM (
        SELECT tier, count(*) FILTER (WHERE decision = 'include') AS inc, count(*) FILTER (WHERE decision = 'exclude') AS exc
        FROM plan GROUP BY tier) x),
    'by_format', (SELECT jsonb_object_agg(format, jsonb_build_object('included', inc, 'excluded', exc)) FROM (
        SELECT format, count(*) FILTER (WHERE decision = 'include') AS inc, count(*) FILTER (WHERE decision = 'exclude') AS exc
        FROM plan GROUP BY format) x)
  );
$$;
REVOKE ALL ON FUNCTION private.training_plan_summary(JSONB) FROM PUBLIC, anon, authenticated;

-- Live preview of a policy (admin only).
CREATE OR REPLACE FUNCTION public.training_selection_preview(p_policy JSONB DEFAULT '{}'::JSONB)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  RETURN private.training_plan_summary(p_policy);
END;
$$;
REVOKE ALL ON FUNCTION public.training_selection_preview(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.training_selection_preview(JSONB) TO authenticated;

-- --- Frozen exports
CREATE TABLE IF NOT EXISTS public.training_exports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
  policy JSONB NOT NULL,
  summary JSONB NOT NULL,
  archive_count INTEGER NOT NULL,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.training_exports ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read training exports" ON public.training_exports;
CREATE POLICY "Admins read training exports" ON public.training_exports
  FOR SELECT TO authenticated USING ((select private.is_current_user_admin()));
REVOKE ALL ON public.training_exports FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.training_exports TO authenticated;
GRANT ALL ON public.training_exports TO service_role;

-- One row per included archive (or excluded archive that still has human-approved cases).
CREATE TABLE IF NOT EXISTS public.training_export_items (
  export_id UUID NOT NULL REFERENCES public.training_exports(id) ON DELETE CASCADE,
  upload_id UUID NOT NULL REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  corpus_seq INTEGER NOT NULL,
  storage_path TEXT NOT NULL,
  sha256 TEXT,
  format TEXT NOT NULL,
  tier TEXT NOT NULL,
  -- Weight for cases with no review; 0 means only the listed cases are used.
  unreviewed_weight NUMERIC(4, 2) NOT NULL,
  cases JSONB NOT NULL,
  PRIMARY KEY (export_id, upload_id)
);
CREATE INDEX IF NOT EXISTS idx_training_export_items_seq ON public.training_export_items (export_id, corpus_seq);
ALTER TABLE public.training_export_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read training export items" ON public.training_export_items;
CREATE POLICY "Admins read training export items" ON public.training_export_items
  FOR SELECT TO authenticated USING ((select private.is_current_user_admin()));
REVOKE ALL ON public.training_export_items FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.training_export_items TO authenticated;
GRANT ALL ON public.training_export_items TO service_role;

-- Freezes the current plan for a policy. Returns the export id.
CREATE OR REPLACE FUNCTION public.create_training_export(p_name TEXT, p_policy JSONB DEFAULT '{}'::JSONB)
RETURNS UUID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := (select auth.uid());
  v_id UUID;
  v_policy JSONB := private.training_policy(p_policy);
  v_count INTEGER;
BEGIN
  IF v_me IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(trim(COALESCE(p_name, '')), '') IS NULL THEN
    RAISE EXCEPTION 'name_required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.training_exports (name, policy, summary, archive_count, created_by)
  VALUES (left(trim(p_name), 120), v_policy, private.training_plan_summary(v_policy), 0, v_me)
  RETURNING id INTO v_id;

  INSERT INTO public.training_export_items (
    export_id, upload_id, corpus_seq, storage_path, sha256, format, tier, unreviewed_weight, cases
  )
  SELECT v_id, p.upload_id, p.corpus_seq, p.storage_path, p.sha256, p.format, p.tier,
         p.unreviewed_weight, p.cases
  FROM private.training_archive_plan(v_policy) p
  WHERE p.decision = 'include'
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p.cases) c WHERE (c ->> 'include')::BOOLEAN);
  GET DIAGNOSTICS v_count = ROW_COUNT;

  UPDATE public.training_exports SET archive_count = v_count WHERE id = v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.create_training_export(TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_training_export(TEXT, JSONB) TO authenticated;
