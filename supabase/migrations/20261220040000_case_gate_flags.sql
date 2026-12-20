-- Gate flags: cases the batch gate found broken are held back from training as needs_fix.
--
-- The corpus notes of 20 Dec found 1,680 cases in archives 010155-011304 whose quotes are not
-- in the exhibit they cite (they quote a .pdf/.docx/.xlsx companion or the deliverable), all
-- marked "approved" by their authors. The upload gate now refuses such quotes, but the
-- archives already uploaded stay in the corpus. Each broken case gets a row here; the
-- training selection lists it with include false and reason 'needs_fix_gate' until the flag
-- is resolved (the contributor re-uploads a fixed archive, or an admin clears it). No human
-- review is written, so reviewer statistics and contributor tiers are untouched, and the
-- rest of each archive still trains.

CREATE TABLE IF NOT EXISTS private.case_gate_flags (
  upload_id UUID NOT NULL REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL,
  rule TEXT NOT NULL CHECK (char_length(rule) BETWEEN 1 AND 64),
  verdict TEXT NOT NULL DEFAULT 'needs_fix' CHECK (verdict = 'needs_fix'),
  detail TEXT NOT NULL DEFAULT '' CHECK (char_length(detail) <= 2000),
  source TEXT NOT NULL DEFAULT 'batch_gate' CHECK (char_length(source) <= 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  resolution_note TEXT,
  PRIMARY KEY (upload_id, case_id, rule)
);
CREATE INDEX IF NOT EXISTS idx_case_gate_flags_open ON private.case_gate_flags (upload_id, case_id) WHERE resolved_at IS NULL;
REVOKE ALL ON private.case_gate_flags FROM PUBLIC, anon, authenticated;
GRANT ALL ON private.case_gate_flags TO service_role;

-- Per-archive plan for a (normalised) policy.
--   decision 'include': unreviewed cases kept with unreviewed_weight; reviewed cases follow `cases`
--   decision 'exclude': nothing from this archive (reason says why)
--   cases: [{case_id, include, weight, reason}] for every reviewed case of the archive
-- Reviewed, approved cases at or above min_overall are kept with weight final_overall / 5 even when
-- the archive's unreviewed cases are dropped (a person checked them). A case with an open gate
-- flag (private.case_gate_flags) is listed with include false and reason 'needs_fix_gate',
-- whatever its review says, until the flag is resolved.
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
  gate AS (
    SELECT DISTINCT g.upload_id, g.case_id
    FROM private.case_gate_flags g
    WHERE g.resolved_at IS NULL
  ),
  reviewed_items AS (
    SELECT cq.upload_id, cq.case_id,
           CASE WHEN g.case_id IS NOT NULL THEN
             jsonb_build_object('case_id', cq.case_id, 'include', false, 'weight', 0, 'reason', 'needs_fix_gate')
           ELSE jsonb_build_object(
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
           ) END AS item
    FROM public.case_quality cq
    CROSS JOIN pol
    LEFT JOIN gate g ON g.upload_id = cq.upload_id AND g.case_id = cq.case_id
    UNION ALL
    -- Gate-flagged cases nobody reviewed yet: listed so the export drops them.
    SELECT g.upload_id, g.case_id,
           jsonb_build_object('case_id', g.case_id, 'include', false, 'weight', 0, 'reason', 'needs_fix_gate')
    FROM gate g
    WHERE NOT EXISTS (SELECT 1 FROM public.case_quality cq WHERE cq.upload_id = g.upload_id AND cq.case_id = g.case_id)
  ),
  reviewed AS (
    SELECT ri.upload_id, jsonb_agg(ri.item ORDER BY ri.case_id) AS cases
    FROM reviewed_items ri
    GROUP BY ri.upload_id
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

-- Admin view of gate flags: totals by rule and the open flags, newest first.
CREATE OR REPLACE FUNCTION public.list_case_gate_flags(p_open_only BOOLEAN DEFAULT true, p_limit INTEGER DEFAULT 200)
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
  RETURN jsonb_build_object(
    'open', (SELECT count(*) FROM private.case_gate_flags WHERE resolved_at IS NULL),
    'resolved', (SELECT count(*) FROM private.case_gate_flags WHERE resolved_at IS NOT NULL),
    'by_rule', (SELECT COALESCE(jsonb_object_agg(rule, n), '{}'::JSONB) FROM (
        SELECT rule, count(*) AS n FROM private.case_gate_flags WHERE resolved_at IS NULL GROUP BY rule) x),
    'flags', (SELECT COALESCE(jsonb_agg(f ORDER BY f.created_at DESC), '[]'::JSONB) FROM (
        SELECT g.upload_id, u.corpus_seq, u.uploaded_by, g.case_id, g.rule, g.verdict, g.detail, g.created_at, g.resolved_at
        FROM private.case_gate_flags g
        JOIN public.corpus_uploads u ON u.id = g.upload_id
        WHERE NOT p_open_only OR g.resolved_at IS NULL
        ORDER BY g.created_at DESC
        LIMIT LEAST(GREATEST(COALESCE(p_limit, 200), 1), 1000)) f)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.list_case_gate_flags(BOOLEAN, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_case_gate_flags(BOOLEAN, INTEGER) TO authenticated;
