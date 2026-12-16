-- ============================================================================
-- 25. Review feedback for contributors and flagged archives for admins
-- ============================================================================
-- Contributors see the final outcome of their reviewed cases (never who
-- reviewed them). Disputed cases show "under review" with no notes until an
-- admin adjudicates. Admins get a list of archives whose reviewed cases
-- suggest the whole archive needs attention.
-- Design: docs/decisions/0004-review-pipeline.md

-- My reviewed cases, newest first (author only, reviewer anonymous).
CREATE OR REPLACE FUNCTION public.my_case_feedback(p_limit INTEGER DEFAULT 100)
RETURNS TABLE (
  upload_id UUID,
  corpus_seq INTEGER,
  case_id TEXT,
  task TEXT,
  language TEXT,
  status TEXT,
  final_verdict TEXT,
  final_overall NUMERIC,
  error_tags TEXT[],
  notes TEXT[],
  highlights JSONB,
  updated_at TIMESTAMPTZ,
  acknowledged_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_me UUID := (select auth.uid());
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT q.upload_id, q.corpus_seq, q.case_id, q.task, q.language, q.status,
         q.final_verdict, q.final_overall,
         CASE WHEN q.status = 'disputed' THEN ARRAY[]::TEXT[] ELSE q.error_tags END,
         CASE WHEN q.status = 'disputed' THEN ARRAY[]::TEXT[] ELSE ARRAY(
           SELECT n FROM (
             SELECT a.notes AS n, 0 AS ord, a.updated_at AS at FROM public.case_adjudications a
              WHERE a.upload_id = q.upload_id AND a.case_id = q.case_id
             UNION ALL
             SELECT r.notes, 1, r.created_at FROM public.case_reviews r
              WHERE r.upload_id = q.upload_id AND r.case_id = q.case_id AND r.notes IS NOT NULL
           ) x ORDER BY ord, at
         ) END,
         CASE WHEN q.status = 'disputed' THEN '[]'::JSONB ELSE COALESCE((
           SELECT jsonb_agg(h ORDER BY (h ->> 'message_index')::INT)
           FROM public.case_reviews r, jsonb_array_elements(r.highlights) h
           WHERE r.upload_id = q.upload_id AND r.case_id = q.case_id
         ), '[]'::JSONB) END,
         q.updated_at, q.author_acknowledged_at
  FROM public.case_quality q
  WHERE q.author_id = v_me
  ORDER BY q.updated_at DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
END;
$$;
REVOKE ALL ON FUNCTION public.my_case_feedback(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_case_feedback(INTEGER) TO authenticated;

-- Marks my feedback as read: one case, or everything when both arguments are null.
CREATE OR REPLACE FUNCTION public.acknowledge_case_feedback(p_upload_id UUID DEFAULT NULL, p_case_id TEXT DEFAULT NULL)
RETURNS INTEGER
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := (select auth.uid());
  v_count INTEGER;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  UPDATE public.case_quality
  SET author_acknowledged_at = now()
  WHERE author_id = v_me
    AND author_acknowledged_at IS NULL
    AND status <> 'disputed'
    AND (p_upload_id IS NULL OR upload_id = p_upload_id)
    AND (p_case_id IS NULL OR case_id = p_case_id);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.acknowledge_case_feedback(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.acknowledge_case_feedback(UUID, TEXT) TO authenticated;

-- Archives to look at as a whole: any rejected case, two or more needs_fix,
-- or at least half of the reviewed cases defective.
CREATE OR REPLACE FUNCTION public.archive_review_flags()
RETURNS TABLE (
  upload_id UUID,
  corpus_seq INTEGER,
  storage_path TEXT,
  author_id UUID,
  author_name TEXT,
  reviewed_cases BIGINT,
  rejected BIGINT,
  needs_fix BIGINT,
  defect_rate NUMERIC,
  avg_overall NUMERIC,
  error_tags TEXT[],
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
  WITH agg AS (
    SELECT q.upload_id,
           count(*) AS n,
           count(*) FILTER (WHERE q.final_verdict = 'rejected') AS rej,
           count(*) FILTER (WHERE q.final_verdict = 'needs_fix') AS fix,
           avg(q.final_overall) AS avg_overall,
           max(q.updated_at) AS last_at
    FROM public.case_quality q
    WHERE q.final_verdict IS NOT NULL
    GROUP BY q.upload_id
  )
  SELECT a.upload_id, u.corpus_seq, u.storage_path, u.uploaded_by,
         COALESCE(NULLIF(trim(p.full_name), ''), p.email, 'Contributor'),
         a.n, a.rej, a.fix,
         round((a.rej + a.fix)::NUMERIC / a.n, 2),
         round(a.avg_overall, 2),
         ARRAY(SELECT DISTINCT t FROM public.case_quality q2, unnest(q2.error_tags) t
               WHERE q2.upload_id = a.upload_id ORDER BY t),
         a.last_at
  FROM agg a
  JOIN public.corpus_uploads u ON u.id = a.upload_id
  LEFT JOIN public.profiles p ON p.id = u.uploaded_by
  WHERE NOT u.is_trashed
    AND (a.rej >= 1 OR a.fix >= 2 OR (a.rej + a.fix)::NUMERIC / a.n >= 0.5)
  ORDER BY a.rej DESC, (a.rej + a.fix)::NUMERIC / a.n DESC, a.last_at DESC
  LIMIT 200;
END;
$$;
REVOKE ALL ON FUNCTION public.archive_review_flags() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.archive_review_flags() TO authenticated;
