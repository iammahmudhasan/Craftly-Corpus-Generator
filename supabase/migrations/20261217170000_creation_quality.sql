-- ============================================================================
-- 27. Creation quality: exemplar library and defect trends
-- ============================================================================
-- Moves quality earlier, to when cases are written: admins feature excellent
-- human-approved cases as anonymous exemplars that every contributor can read,
-- and see which defects are rising (by week, task and contributor) so the
-- generator prompt can be fixed where it fails.
-- Design: docs/decisions/0006-creation-quality.md

-- Minimum final score for an exemplar (also in src/features/review/review.constants.ts).
CREATE OR REPLACE FUNCTION private.exemplar_min_overall()
RETURNS NUMERIC
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT 4.5::NUMERIC; $$;

-- Snapshot of the case content, so contributors never need access to the author's archive.
CREATE TABLE IF NOT EXISTS public.case_exemplars (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  upload_id UUID NOT NULL REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL CHECK (char_length(case_id) BETWEEN 1 AND 128),
  task TEXT NOT NULL CHECK (char_length(task) BETWEEN 1 AND 80),
  language TEXT CHECK (language IS NULL OR char_length(language) <= 16),
  overall NUMERIC(3, 2) NOT NULL,
  content JSONB NOT NULL,
  note TEXT CHECK (note IS NULL OR char_length(note) <= 1000),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT case_exemplars_unique_case UNIQUE (upload_id, case_id)
);
CREATE INDEX IF NOT EXISTS idx_case_exemplars_task ON public.case_exemplars (task, created_at DESC) WHERE is_active;
ALTER TABLE public.case_exemplars ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read exemplars" ON public.case_exemplars;
CREATE POLICY "Admins read exemplars" ON public.case_exemplars
  FOR SELECT TO authenticated USING ((select private.is_current_user_admin()));
-- Contributors read exemplars only through list_case_exemplars() (no upload id, no author).
REVOKE ALL ON public.case_exemplars FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.case_exemplars TO authenticated;
GRANT ALL ON public.case_exemplars TO service_role;

-- Human-approved cases good enough to feature, not featured yet (admin).
CREATE OR REPLACE FUNCTION public.list_exemplar_candidates()
RETURNS TABLE (
  upload_id UUID,
  case_id TEXT,
  corpus_seq INTEGER,
  storage_path TEXT,
  task TEXT,
  language TEXT,
  final_overall NUMERIC,
  updated_at TIMESTAMPTZ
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
  SELECT q.upload_id, q.case_id, q.corpus_seq, u.storage_path, q.task, q.language, q.final_overall, q.updated_at
  FROM public.case_quality q
  JOIN public.corpus_uploads u ON u.id = q.upload_id
  WHERE q.final_verdict = 'approved' AND q.final_overall >= private.exemplar_min_overall()
    AND NOT u.is_trashed
    AND NOT EXISTS (SELECT 1 FROM public.case_exemplars e WHERE e.upload_id = q.upload_id AND e.case_id = q.case_id)
  ORDER BY q.final_overall DESC, q.updated_at DESC
  LIMIT 100;
END;
$$;
REVOKE ALL ON FUNCTION public.list_exemplar_candidates() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_exemplar_candidates() TO authenticated;

-- Features a case. The content is the normalised case the admin's browser read from the archive:
-- {caseId, task, language, difficulty, messages[], exhibits[], answer}, at most 400 KB.
CREATE OR REPLACE FUNCTION public.feature_exemplar(
  p_upload_id UUID,
  p_case_id TEXT,
  p_content JSONB,
  p_note TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := (select auth.uid());
  v_q public.case_quality%ROWTYPE;
  v_id UUID;
BEGIN
  IF v_me IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_q FROM public.case_quality WHERE upload_id = p_upload_id AND case_id = p_case_id;
  IF NOT FOUND OR v_q.final_verdict IS DISTINCT FROM 'approved' OR v_q.final_overall < private.exemplar_min_overall() THEN
    RAISE EXCEPTION 'not_exemplar_quality' USING ERRCODE = '22023';
  END IF;
  IF p_content IS NULL OR jsonb_typeof(p_content) <> 'object'
     OR jsonb_typeof(p_content -> 'messages') <> 'array' OR jsonb_array_length(p_content -> 'messages') = 0
     OR p_content ->> 'caseId' IS DISTINCT FROM p_case_id THEN
    RAISE EXCEPTION 'invalid_exemplar_content' USING ERRCODE = '22023';
  END IF;
  IF octet_length(p_content::TEXT) > 400000 THEN
    RAISE EXCEPTION 'exemplar_too_large' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.case_exemplars (upload_id, case_id, task, language, overall, content, note, created_by)
  VALUES (
    p_upload_id, p_case_id, COALESCE(NULLIF(v_q.task, ''), left(p_content ->> 'task', 80), 'unknown'),
    COALESCE(v_q.language, left(p_content ->> 'language', 16)), v_q.final_overall, p_content,
    left(NULLIF(trim(COALESCE(p_note, '')), ''), 1000), v_me
  )
  ON CONFLICT (upload_id, case_id) DO UPDATE SET
    content = EXCLUDED.content, note = EXCLUDED.note, overall = EXCLUDED.overall, is_active = true
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.feature_exemplar(UUID, TEXT, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.feature_exemplar(UUID, TEXT, JSONB, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_exemplar_active(p_id UUID, p_active BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  UPDATE public.case_exemplars SET is_active = COALESCE(p_active, false) WHERE id = p_id;
END;
$$;
REVOKE ALL ON FUNCTION public.set_exemplar_active(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_exemplar_active(UUID, BOOLEAN) TO authenticated;

-- Exemplars for every signed-in user. Admins also see inactive ones (to switch them back on).
CREATE OR REPLACE FUNCTION public.list_case_exemplars(p_task TEXT DEFAULT NULL)
RETURNS TABLE (
  id UUID,
  task TEXT,
  language TEXT,
  overall NUMERIC,
  note TEXT,
  content JSONB,
  is_active BOOLEAN,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_admin BOOLEAN := private.is_current_user_admin();
BEGIN
  IF (select auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT e.id, e.task, e.language, e.overall, e.note, e.content, e.is_active, e.created_at
  FROM public.case_exemplars e
  JOIN public.corpus_uploads u ON u.id = e.upload_id
  WHERE (e.is_active OR v_admin) AND NOT u.is_trashed
    AND (p_task IS NULL OR e.task = p_task)
  ORDER BY e.task, e.overall DESC, e.created_at DESC
  LIMIT 100;
END;
$$;
REVOKE ALL ON FUNCTION public.list_case_exemplars(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_case_exemplars(TEXT) TO authenticated;

-- Which defects are common, and where: per week, per task and per contributor (admin).
-- Uses final per-case outcomes (case_quality), so a case reviewed twice counts once.
CREATE OR REPLACE FUNCTION public.defect_trends(p_weeks INTEGER DEFAULT 12)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_since TIMESTAMPTZ := date_trunc('week', now()) - make_interval(weeks => LEAST(GREATEST(COALESCE(p_weeks, 12), 1), 52) - 1);
  v_result JSONB;
BEGIN
  IF NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;

  WITH q AS (
    SELECT cq.*, (cq.final_verdict <> 'approved') AS defective
    FROM public.case_quality cq
    WHERE cq.final_verdict IS NOT NULL AND cq.updated_at >= v_since
  ),
  tags AS (SELECT q.*, t AS tag FROM q, unnest(q.error_tags) t),
  tag_totals AS (SELECT tag, count(*) AS n FROM tags GROUP BY tag),
  weeks AS (
    SELECT date_trunc('week', updated_at) AS wk, count(*) AS reviewed, count(*) FILTER (WHERE defective) AS defective
    FROM q GROUP BY 1
  ),
  week_tags AS (
    SELECT date_trunc('week', updated_at) AS wk, tag, count(*) AS n FROM tags GROUP BY 1, 2
  ),
  tasks AS (
    SELECT COALESCE(task, 'unknown') AS task, count(*) AS reviewed, count(*) FILTER (WHERE defective) AS defective
    FROM q GROUP BY 1
  ),
  task_tags AS (
    SELECT COALESCE(task, 'unknown') AS task, tag, count(*) AS n,
           row_number() OVER (PARTITION BY COALESCE(task, 'unknown') ORDER BY count(*) DESC, tag) AS rn
    FROM tags GROUP BY 1, 2
  ),
  people AS (
    SELECT author_id, count(*) AS reviewed, count(*) FILTER (WHERE defective) AS defective FROM q GROUP BY 1
  ),
  people_tags AS (
    SELECT author_id, tag, count(*) AS n,
           row_number() OVER (PARTITION BY author_id ORDER BY count(*) DESC, tag) AS rn
    FROM tags GROUP BY 1, 2
  )
  SELECT jsonb_build_object(
    'since', v_since,
    'reviewed', (SELECT count(*) FROM q),
    'defective', (SELECT count(*) FROM q WHERE defective),
    'tags', COALESCE((SELECT jsonb_agg(jsonb_build_object('tag', tag, 'count', n) ORDER BY n DESC, tag) FROM tag_totals), '[]'::JSONB),
    'weeks', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'week', w.wk, 'reviewed', w.reviewed, 'defective', w.defective,
        'tags', COALESCE((SELECT jsonb_object_agg(wt.tag, wt.n) FROM week_tags wt WHERE wt.wk = w.wk), '{}'::JSONB)
      ) ORDER BY w.wk) FROM weeks w), '[]'::JSONB),
    'by_task', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'task', t.task, 'reviewed', t.reviewed, 'defective', t.defective,
        'top_tags', COALESCE((SELECT jsonb_agg(jsonb_build_object('tag', tt.tag, 'count', tt.n) ORDER BY tt.rn)
                              FROM task_tags tt WHERE tt.task = t.task AND tt.rn <= 3), '[]'::JSONB)
      ) ORDER BY t.defective DESC, t.reviewed DESC) FROM tasks t), '[]'::JSONB),
    'by_contributor', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'name', COALESCE(NULLIF(trim(p.full_name), ''), p.email, 'Contributor'),
        'reviewed', pe.reviewed, 'defective', pe.defective,
        'top_tags', COALESCE((SELECT jsonb_agg(jsonb_build_object('tag', pt.tag, 'count', pt.n) ORDER BY pt.rn)
                              FROM people_tags pt WHERE pt.author_id = pe.author_id AND pt.rn <= 3), '[]'::JSONB)
      ) ORDER BY pe.defective DESC, pe.reviewed DESC)
      FROM people pe LEFT JOIN public.profiles p ON p.id = pe.author_id), '[]'::JSONB)
  ) INTO v_result;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.defect_trends(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.defect_trends(INTEGER) TO authenticated;
