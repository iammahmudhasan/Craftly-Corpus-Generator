-- ============================================================================
-- 23. Admin case review (human QA with rubric scores and contributor quality)
-- ============================================================================
-- Admins sample real cases out of uploaded archives and score them on a rubric.
-- Reviewer identity comes from auth.uid() (never from the case JSON), a reviewer
-- can never review their own archive, and everything is admin-only. Contributor
-- tiers and sample rates are computed here so the UI never duplicates the rule.
-- Design: docs/decisions/0003-admin-case-review.md

CREATE TABLE IF NOT EXISTS public.case_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  upload_id UUID NOT NULL REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  corpus_seq INTEGER,
  case_id TEXT NOT NULL CHECK (char_length(case_id) BETWEEN 1 AND 128),
  task TEXT CHECK (task IS NULL OR char_length(task) <= 80),
  language TEXT CHECK (language IS NULL OR char_length(language) <= 16),
  author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reviewer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  scores JSONB NOT NULL,
  overall NUMERIC(3, 2) NOT NULL CHECK (overall BETWEEN 1 AND 5),
  verdict TEXT NOT NULL CHECK (verdict IN ('approved', 'needs_fix', 'rejected')),
  notes TEXT CHECK (notes IS NULL OR char_length(notes) <= 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT case_reviews_not_self CHECK (author_id <> reviewer_id),
  CONSTRAINT case_reviews_unique_per_reviewer UNIQUE (upload_id, case_id, reviewer_id)
);

CREATE INDEX IF NOT EXISTS idx_case_reviews_upload ON public.case_reviews (upload_id);
CREATE INDEX IF NOT EXISTS idx_case_reviews_author ON public.case_reviews (author_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_case_reviews_created ON public.case_reviews (created_at DESC);

ALTER TABLE public.case_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read case reviews" ON public.case_reviews;
CREATE POLICY "Admins read case reviews" ON public.case_reviews
  FOR SELECT TO authenticated
  USING ((select private.is_current_user_admin()));

-- Writes go through public.submit_case_review() only.
REVOKE ALL ON public.case_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.case_reviews TO authenticated;
GRANT ALL ON public.case_reviews TO service_role;

-- Rubric criteria; every score is an integer 1..5.
CREATE OR REPLACE FUNCTION private.case_review_criteria()
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT ARRAY['correctness', 'grounding', 'naturalness', 'language', 'difficulty', 'usefulness']::TEXT[];
$$;

-- Per-contributor quality: tier and how often their archives get sampled.
--   new       (< 10 reviewed cases)               -> 20% of archives
--   at_risk   (avg < 3.0 or > 20% rejected)       -> 25%
--   trusted   (avg >= 4.2 and <= 5% rejected)     ->  5%
--   standard  (everyone else)                     -> 10%
CREATE OR REPLACE FUNCTION private.contributor_review_quality()
RETURNS TABLE (
  user_id UUID,
  reviewed_cases BIGINT,
  avg_overall NUMERIC,
  approved BIGINT,
  needs_fix BIGINT,
  rejected BIGINT,
  tier TEXT,
  sample_rate NUMERIC
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH authors AS (
    SELECT DISTINCT u.uploaded_by AS user_id
    FROM public.corpus_uploads u
    WHERE NOT u.is_trashed AND u.uploaded_by IS NOT NULL
  ),
  agg AS (
    SELECT r.author_id,
           count(*) AS n,
           avg(r.overall) AS avg_overall,
           count(*) FILTER (WHERE r.verdict = 'approved') AS approved,
           count(*) FILTER (WHERE r.verdict = 'needs_fix') AS needs_fix,
           count(*) FILTER (WHERE r.verdict = 'rejected') AS rejected
    FROM public.case_reviews r
    GROUP BY r.author_id
  )
  SELECT a.user_id,
         COALESCE(g.n, 0),
         round(g.avg_overall, 2),
         COALESCE(g.approved, 0),
         COALESCE(g.needs_fix, 0),
         COALESCE(g.rejected, 0),
         CASE
           WHEN COALESCE(g.n, 0) < 10 THEN 'new'
           WHEN g.avg_overall < 3.0 OR g.rejected::NUMERIC / g.n > 0.20 THEN 'at_risk'
           WHEN g.avg_overall >= 4.2 AND g.rejected::NUMERIC / g.n <= 0.05 THEN 'trusted'
           ELSE 'standard'
         END,
         CASE
           WHEN COALESCE(g.n, 0) < 10 THEN 0.20
           WHEN g.avg_overall < 3.0 OR g.rejected::NUMERIC / g.n > 0.20 THEN 0.25
           WHEN g.avg_overall >= 4.2 AND g.rejected::NUMERIC / g.n <= 0.05 THEN 0.05
           ELSE 0.10
         END
  FROM authors a
  LEFT JOIN agg g ON g.author_id = a.user_id;
$$;

REVOKE ALL ON FUNCTION private.contributor_review_quality() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.contributor_review_quality() TO authenticated, service_role;

-- Next archive to review: the contributor furthest behind their sample rate,
-- never the reviewer's own work, never an archive already reviewed.
CREATE OR REPLACE FUNCTION public.next_review_archive(p_skip UUID[] DEFAULT ARRAY[]::UUID[])
RETURNS TABLE (
  upload_id UUID,
  corpus_seq INTEGER,
  storage_path TEXT,
  original_filename TEXT,
  author_id UUID,
  author_name TEXT,
  case_count INTEGER,
  uploaded_at TIMESTAMPTZ,
  tier TEXT,
  sample_rate NUMERIC,
  cases_to_review INTEGER
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
BEGIN
  IF NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH coverage AS (
    SELECT u.uploaded_by AS uid,
           count(*) AS total,
           count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.case_reviews r WHERE r.upload_id = u.id)) AS reviewed
    FROM public.corpus_uploads u
    WHERE NOT u.is_trashed AND u.corpus_seq IS NOT NULL AND u.uploaded_by <> (select auth.uid())
    GROUP BY u.uploaded_by
  ),
  target AS (
    SELECT c.uid, q.tier, q.sample_rate,
           c.reviewed::NUMERIC / GREATEST(c.total * q.sample_rate, 1) AS progress
    FROM coverage c
    JOIN private.contributor_review_quality() q ON q.user_id = c.uid
    WHERE c.reviewed < c.total
  ),
  picked AS (
    SELECT t.uid, t.tier, t.sample_rate
    FROM target t
    WHERE EXISTS (
      SELECT 1 FROM public.corpus_uploads u
      WHERE u.uploaded_by = t.uid AND NOT u.is_trashed AND u.corpus_seq IS NOT NULL
        AND u.id <> ALL (COALESCE(p_skip, ARRAY[]::UUID[]))
        AND NOT EXISTS (SELECT 1 FROM public.case_reviews r WHERE r.upload_id = u.id)
    )
    ORDER BY t.progress ASC, random()
    LIMIT 1
  )
  SELECT u.id, u.corpus_seq, u.storage_path, u.original_filename, u.uploaded_by,
         COALESCE(NULLIF(trim(p.full_name), ''), p.email, 'Contributor'),
         COALESCE((u.r12_summary->>'case_count')::INTEGER, 0),
         u.created_at, pk.tier, pk.sample_rate,
         CASE WHEN pk.tier IN ('new', 'at_risk') THEN 3 ELSE 2 END
  FROM picked pk
  JOIN public.corpus_uploads u ON u.uploaded_by = pk.uid
  LEFT JOIN public.profiles p ON p.id = u.uploaded_by
  WHERE NOT u.is_trashed AND u.corpus_seq IS NOT NULL
    AND u.id <> ALL (COALESCE(p_skip, ARRAY[]::UUID[]))
    AND NOT EXISTS (SELECT 1 FROM public.case_reviews r WHERE r.upload_id = u.id)
  ORDER BY random()
  LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.next_review_archive(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_review_archive(UUID[]) TO authenticated;

-- Save (or update) the current admin's review of one case.
CREATE OR REPLACE FUNCTION public.submit_case_review(
  p_upload_id UUID,
  p_case_id TEXT,
  p_scores JSONB,
  p_verdict TEXT,
  p_notes TEXT DEFAULT NULL,
  p_task TEXT DEFAULT NULL,
  p_language TEXT DEFAULT NULL
)
RETURNS public.case_reviews
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_reviewer UUID := (select auth.uid());
  v_upload public.corpus_uploads%ROWTYPE;
  v_key TEXT;
  v_val JSONB;
  v_sum NUMERIC := 0;
  v_clean JSONB := '{}'::JSONB;
  v_row public.case_reviews%ROWTYPE;
  v_notes TEXT := NULLIF(trim(COALESCE(p_notes, '')), '');
BEGIN
  IF v_reviewer IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_upload FROM public.corpus_uploads WHERE id = p_upload_id;
  IF NOT FOUND OR v_upload.is_trashed THEN
    RAISE EXCEPTION 'archive_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_upload.uploaded_by = v_reviewer THEN
    RAISE EXCEPTION 'cannot_review_own_archive' USING ERRCODE = '42501';
  END IF;
  IF p_case_id IS NULL OR char_length(trim(p_case_id)) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'invalid_case_id' USING ERRCODE = '22023';
  END IF;
  IF p_verdict IS NULL OR p_verdict NOT IN ('approved', 'needs_fix', 'rejected') THEN
    RAISE EXCEPTION 'invalid_verdict' USING ERRCODE = '22023';
  END IF;
  IF p_verdict <> 'approved' AND v_notes IS NULL THEN
    RAISE EXCEPTION 'notes_required' USING ERRCODE = '22023';
  END IF;

  FOREACH v_key IN ARRAY private.case_review_criteria() LOOP
    v_val := p_scores -> v_key;
    IF v_val IS NULL OR jsonb_typeof(v_val) <> 'number'
       OR (v_val #>> '{}')::NUMERIC NOT IN (1, 2, 3, 4, 5) THEN
      RAISE EXCEPTION 'invalid_score_%', v_key USING ERRCODE = '22023';
    END IF;
    v_sum := v_sum + (v_val #>> '{}')::NUMERIC;
    v_clean := v_clean || jsonb_build_object(v_key, (v_val #>> '{}')::INTEGER);
  END LOOP;

  INSERT INTO public.case_reviews AS cr (
    upload_id, corpus_seq, case_id, task, language, author_id, reviewer_id,
    scores, overall, verdict, notes
  ) VALUES (
    v_upload.id, v_upload.corpus_seq, trim(p_case_id), left(p_task, 80), left(p_language, 16),
    v_upload.uploaded_by, v_reviewer, v_clean,
    round(v_sum / cardinality(private.case_review_criteria()), 2), p_verdict, left(v_notes, 2000)
  )
  ON CONFLICT (upload_id, case_id, reviewer_id) DO UPDATE
    SET scores = EXCLUDED.scores, overall = EXCLUDED.overall, verdict = EXCLUDED.verdict,
        notes = EXCLUDED.notes, task = EXCLUDED.task, language = EXCLUDED.language,
        updated_at = now()
  RETURNING cr.* INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_case_review(UUID, TEXT, JSONB, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_case_review(UUID, TEXT, JSONB, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- Contributor quality board for admins.
CREATE OR REPLACE FUNCTION public.contributor_review_stats()
RETURNS TABLE (
  user_id UUID,
  contributor_name TEXT,
  archives BIGINT,
  reviewed_archives BIGINT,
  reviewed_cases BIGINT,
  avg_overall NUMERIC,
  approved BIGINT,
  needs_fix BIGINT,
  rejected BIGINT,
  tier TEXT,
  sample_rate NUMERIC,
  last_reviewed_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
BEGIN
  IF NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT q.user_id,
         COALESCE(NULLIF(trim(p.full_name), ''), p.email, 'Contributor'),
         (SELECT count(*) FROM public.corpus_uploads u
           WHERE u.uploaded_by = q.user_id AND NOT u.is_trashed AND u.corpus_seq IS NOT NULL),
         (SELECT count(DISTINCT r.upload_id) FROM public.case_reviews r WHERE r.author_id = q.user_id),
         q.reviewed_cases, q.avg_overall, q.approved, q.needs_fix, q.rejected, q.tier, q.sample_rate,
         (SELECT max(r.created_at) FROM public.case_reviews r WHERE r.author_id = q.user_id)
  FROM private.contributor_review_quality() q
  LEFT JOIN public.profiles p ON p.id = q.user_id
  ORDER BY q.avg_overall ASC NULLS FIRST, 3 DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.contributor_review_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contributor_review_stats() TO authenticated;
