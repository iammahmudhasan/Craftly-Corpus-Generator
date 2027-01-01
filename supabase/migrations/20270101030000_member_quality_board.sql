-- What the uploads of each member are worth, for the CEOs only (docs/decisions/0063). Counts only;
-- the score is made of them in src/features/leaderboard/quality.model.ts. Nobody else may read it:
-- the function refuses, not just the page.
CREATE OR REPLACE FUNCTION public.member_quality_board()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
SET statement_timeout = '20s'
AS $$
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only a CEO can see the scores' USING ERRCODE = '42501';
  END IF;
  RETURN (
    WITH stored AS MATERIALIZED (
      SELECT u.id, u.uploaded_by, u.created_at, u.format_version IS NOT NULL AS current_format, s.repeated,
             COALESCE(NULLIF(s.cases, 0), (u.r12_summary->>'case_count')::INTEGER, 0) AS cases,
             COALESCE((u.r12_summary#>>'{replay,checked_cases}')::INTEGER, 0) AS checked,
             COALESCE((u.r12_summary#>>'{replay,failed_cases}')::INTEGER, 0) AS failed
      FROM public.corpus_uploads u LEFT JOIN private.corpus_case_shapes s ON s.upload_id = u.id
      WHERE NOT u.is_trashed AND u.status <> 'failed' AND u.uploaded_by IS NOT NULL
    ), flagged AS (
      -- Not the pages our own cleaner changed (ADR 0057): that is no fault of the member.
      SELECT f.upload_id, count(DISTINCT f.case_id) AS n
      FROM private.case_gate_flags f
      WHERE f.resolved_at IS NULL AND f.rule NOT IN ('source_page_altered', 'message_altered')
      GROUP BY f.upload_id
    ), sums AS (
      SELECT x.uploaded_by,
             count(*) FILTER (WHERE x.current_format) AS archives,
             count(*) FILTER (WHERE NOT x.current_format) AS old_archives,
             COALESCE(sum(x.cases) FILTER (WHERE x.current_format), 0) AS cases,
             COALESCE(sum(x.cases) FILTER (WHERE x.current_format AND x.repeated IS NOT NULL), 0) AS compared,
             COALESCE(sum(x.repeated) FILTER (WHERE x.current_format), 0) AS repeated,
             count(*) FILTER (WHERE x.current_format AND x.cases > 0 AND x.repeated * 5 >= x.cases) AS augmented_archives,
             COALESCE(sum(x.cases) FILTER (WHERE x.current_format AND x.repeated IS NOT NULL AND x.created_at > now() - INTERVAL '7 days'), 0) AS week_compared,
             COALESCE(sum(x.repeated) FILTER (WHERE x.current_format AND x.created_at > now() - INTERVAL '7 days'), 0) AS week_repeated,
             COALESCE(sum(x.checked) FILTER (WHERE x.current_format), 0) AS checked,
             COALESCE(sum(x.failed) FILTER (WHERE x.current_format), 0) AS failed,
             COALESCE(sum(f.n) FILTER (WHERE x.current_format), 0) AS flagged,
             max(x.created_at) AS last_upload_at
      FROM stored x LEFT JOIN flagged f ON f.upload_id = x.id
      GROUP BY x.uploaded_by
    ), refused AS (
      SELECT r.uploaded_by, count(*) AS n FROM private.case_shape_refusals r GROUP BY r.uploaded_by
    ), reviewed AS (
      SELECT q.author_id, count(*) AS n, count(*) FILTER (WHERE q.final_verdict = 'approved') AS approved
      FROM public.case_quality q WHERE q.final_verdict IS NOT NULL GROUP BY q.author_id
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'user_id', s.uploaded_by, 'name', COALESCE(NULLIF(trim(p.full_name), ''), 'Member'), 'avatar_url', p.avatar_url, 'position', p.position_title,
      'archives', s.archives, 'old_archives', s.old_archives, 'cases', s.cases, 'compared', s.compared, 'repeated', s.repeated,
      'augmented_archives', s.augmented_archives, 'week_compared', s.week_compared, 'week_repeated', s.week_repeated,
      'checked', s.checked, 'failed', s.failed, 'flagged', s.flagged, 'refused_attempts', COALESCE(r.n, 0),
      'reviewed', COALESCE(v.n, 0), 'approved', COALESCE(v.approved, 0), 'last_upload_at', s.last_upload_at
    ) ORDER BY s.archives DESC, s.uploaded_by), '[]'::JSONB)
    FROM sums s
    LEFT JOIN public.profiles p ON p.id = s.uploaded_by
    LEFT JOIN refused r ON r.uploaded_by = s.uploaded_by
    LEFT JOIN reviewed v ON v.author_id = s.uploaded_by
  );
END;
$$;
REVOKE ALL ON FUNCTION public.member_quality_board() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.member_quality_board() TO authenticated;
