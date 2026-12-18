-- Review priority: calibrate every contributor's tier first.
-- A contributor's tier (and so the training weight of all their unreviewed
-- archives) is only set after 10 of their cases have a final verdict. The queue
-- now sends reviewers to contributors still short of that, most R12 data first,
-- and only to R12 archives (legacy archives are not exported for training).
-- review_priority_plan() shows the plan to admins without naming contributors.

-- Per contributor: R12 archives, cases with a final verdict, cases claimed or awaiting
-- a second review, and how many more reviews the tier still needs.
CREATE OR REPLACE FUNCTION private.review_calibration()
RETURNS TABLE (
  user_id UUID,
  archives INTEGER,
  r12_archives INTEGER,
  reviewed INTEGER,
  in_progress INTEGER,
  needed INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH arch AS (
    SELECT u.uploaded_by AS uid,
           count(*)::INTEGER AS archives,
           count(*) FILTER (WHERE u.format_version = 'r12.1-zip/1')::INTEGER AS r12_archives
    FROM public.corpus_uploads u
    WHERE NOT u.is_trashed AND u.corpus_seq IS NOT NULL AND u.uploaded_by IS NOT NULL
    GROUP BY u.uploaded_by
  ),
  done AS (
    SELECT q.author_id AS uid, count(*)::INTEGER AS n
    FROM public.case_quality q
    WHERE q.final_verdict IS NOT NULL
    GROUP BY q.author_id
  ),
  open_work AS (
    SELECT u.uploaded_by AS uid, count(DISTINCT (a.upload_id, a.case_id))::INTEGER AS n
    FROM public.review_assignments a
    JOIN public.corpus_uploads u ON u.id = a.upload_id
    WHERE a.kind IN ('sample', 'double') AND a.status IN ('open', 'claimed', 'submitted')
      AND NOT EXISTS (SELECT 1 FROM public.case_quality q
                      WHERE q.upload_id = a.upload_id AND q.case_id = a.case_id AND q.final_verdict IS NOT NULL)
    GROUP BY u.uploaded_by
  )
  SELECT a.uid, a.archives, a.r12_archives,
         COALESCE(d.n, 0), COALESCE(o.n, 0),
         GREATEST(10 - COALESCE(d.n, 0) - COALESCE(o.n, 0), 0)
  FROM arch a
  LEFT JOIN done d ON d.uid = a.uid
  LEFT JOIN open_work o ON o.uid = a.uid;
$$;
REVOKE ALL ON FUNCTION private.review_calibration() FROM PUBLIC, anon, authenticated;

-- Next review task (blind: never returns who wrote the case).
--   1. resume my unfinished claims   2. ~10%: a gold case
--   3. an open second review         4. a new archive to sample (client picks cases, then claims):
--      first calibration (contributors short of 10 reviewed cases, R12 archives only),
--      then the contributor furthest behind their sample rate (R12 archives first)
CREATE OR REPLACE FUNCTION public.next_review_task()
RETURNS TABLE (
  kind TEXT,
  upload_id UUID,
  corpus_seq INTEGER,
  storage_path TEXT,
  uploaded_at TIMESTAMPTZ,
  tier TEXT,
  sample_rate NUMERIC,
  cases_to_review INTEGER,
  assignments JSONB
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_me UUID := (select auth.uid());
  v_assignment public.review_assignments%ROWTYPE;
  v_gold public.review_gold_cases%ROWTYPE;
BEGIN
  IF v_me IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  PERFORM private.expire_review_claims();

  -- 1. Resume
  RETURN QUERY
  SELECT 'resume'::TEXT, u.id, u.corpus_seq, u.storage_path, u.created_at, q.tier, q.sample_rate,
         count(*)::INTEGER,
         jsonb_agg(jsonb_build_object('assignment_id', a.id, 'case_id', a.case_id) ORDER BY a.claimed_at, a.case_id)
  FROM public.review_assignments a
  JOIN public.corpus_uploads u ON u.id = a.upload_id
  LEFT JOIN private.contributor_review_quality() q ON q.user_id = u.uploaded_by
  WHERE a.reviewer_id = v_me AND a.status = 'claimed' AND NOT u.is_trashed
  GROUP BY u.id, u.corpus_seq, u.storage_path, u.created_at, q.tier, q.sample_rate
  ORDER BY min(a.claimed_at)
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;

  -- 2. Gold (about one task in ten)
  IF random() < 0.10 THEN
    SELECT g.* INTO v_gold
    FROM public.review_gold_cases g
    JOIN public.corpus_uploads u ON u.id = g.upload_id
    WHERE g.is_active AND NOT u.is_trashed
      AND u.uploaded_by <> v_me AND g.created_by <> v_me
      AND g.source_reviewer_id IS DISTINCT FROM v_me
      AND NOT EXISTS (SELECT 1 FROM public.case_reviews r
                      WHERE r.upload_id = g.upload_id AND r.case_id = g.case_id AND r.reviewer_id = v_me)
      AND NOT EXISTS (SELECT 1 FROM public.review_assignments a WHERE a.gold_id = g.id AND a.reviewer_id = v_me)
    ORDER BY random()
    LIMIT 1;
    IF v_gold.id IS NOT NULL THEN
      INSERT INTO public.review_assignments (upload_id, case_id, kind, status, reviewer_id, gold_id, claimed_at, expires_at)
      VALUES (v_gold.upload_id, v_gold.case_id, 'gold', 'claimed', v_me, v_gold.id, now(), now() + interval '45 minutes')
      RETURNING * INTO v_assignment;
    END IF;
  END IF;

  -- 3. Second review
  IF v_assignment.id IS NULL THEN
    UPDATE public.review_assignments a
    SET status = 'claimed', reviewer_id = v_me, claimed_at = now(), expires_at = now() + interval '45 minutes'
    WHERE a.id = (
      SELECT a2.id FROM public.review_assignments a2
      JOIN public.corpus_uploads u ON u.id = a2.upload_id
      WHERE a2.kind = 'double' AND a2.status = 'open' AND NOT u.is_trashed
        AND u.uploaded_by <> v_me AND a2.exclude_reviewer_id IS DISTINCT FROM v_me
        AND NOT EXISTS (SELECT 1 FROM public.case_reviews r
                        WHERE r.upload_id = a2.upload_id AND r.case_id = a2.case_id AND r.reviewer_id = v_me)
      ORDER BY a2.created_at
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING a.* INTO v_assignment;
  END IF;

  IF v_assignment.id IS NOT NULL THEN
    RETURN QUERY
    SELECT 'assigned'::TEXT, u.id, u.corpus_seq, u.storage_path, u.created_at, q.tier, q.sample_rate, 1,
           jsonb_build_array(jsonb_build_object('assignment_id', v_assignment.id, 'case_id', v_assignment.case_id))
    FROM public.corpus_uploads u
    LEFT JOIN private.contributor_review_quality() q ON q.user_id = u.uploaded_by
    WHERE u.id = v_assignment.upload_id;
    RETURN;
  END IF;

  -- 4. New archive: the contributor furthest behind their sample rate
  RETURN QUERY
  WITH busy AS (
    SELECT DISTINCT a.upload_id FROM public.review_assignments a
    WHERE a.kind = 'sample' AND a.status IN ('claimed', 'submitted')
  ),
  coverage AS (
    SELECT u.uploaded_by AS uid,
           count(*) AS total,
           count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.case_quality cq WHERE cq.upload_id = u.id)) AS reviewed
    FROM public.corpus_uploads u
    WHERE NOT u.is_trashed AND u.corpus_seq IS NOT NULL AND u.uploaded_by <> v_me
    GROUP BY u.uploaded_by
  ),
  candidates AS (
    SELECT u.id, u.uploaded_by, (u.format_version = 'r12.1-zip/1') AS is_r12 FROM public.corpus_uploads u
    WHERE NOT u.is_trashed AND u.corpus_seq IS NOT NULL AND u.uploaded_by <> v_me
      AND u.id NOT IN (SELECT b.upload_id FROM busy b)
      AND NOT EXISTS (SELECT 1 FROM public.case_quality cq WHERE cq.upload_id = u.id)
      AND NOT EXISTS (SELECT 1 FROM public.review_skips s WHERE s.upload_id = u.id AND s.reviewer_id = v_me)
  ),
  calibrating AS (
    -- Contributors still short of the 10 reviewed cases a tier needs, most R12 data first;
    -- one of the top three at random so the reviewer cannot tell whose archive comes next.
    SELECT rc.user_id AS uid
    FROM private.review_calibration() rc
    WHERE rc.needed > 0 AND rc.user_id <> v_me
      AND EXISTS (SELECT 1 FROM candidates cd WHERE cd.uploaded_by = rc.user_id AND cd.is_r12)
    ORDER BY rc.r12_archives DESC
    LIMIT 3
  ),
  calib_pick AS (
    SELECT cb.uid, qq.tier, qq.sample_rate, true AS r12_only
    FROM calibrating cb
    JOIN private.contributor_review_quality() qq ON qq.user_id = cb.uid
    ORDER BY random()
    LIMIT 1
  ),
  coverage_pick AS (
    SELECT c.uid, qq.tier, qq.sample_rate, false AS r12_only
    FROM coverage c
    JOIN private.contributor_review_quality() qq ON qq.user_id = c.uid
    WHERE EXISTS (SELECT 1 FROM candidates cd WHERE cd.uploaded_by = c.uid)
      AND NOT EXISTS (SELECT 1 FROM calib_pick)
    ORDER BY c.reviewed::NUMERIC / GREATEST(c.total * qq.sample_rate, 1) ASC, random()
    LIMIT 1
  ),
  picked AS (
    SELECT * FROM calib_pick
    UNION ALL
    SELECT * FROM coverage_pick
  )
  SELECT 'sample'::TEXT, u.id, u.corpus_seq, u.storage_path, u.created_at, pk.tier, pk.sample_rate,
         CASE WHEN pk.tier IN ('new', 'at_risk') THEN 3 ELSE 2 END,
         NULL::JSONB
  FROM picked pk
  JOIN candidates cd ON cd.uploaded_by = pk.uid AND (cd.is_r12 OR NOT pk.r12_only)
  JOIN public.corpus_uploads u ON u.id = cd.id
  ORDER BY cd.is_r12 DESC, random()
  LIMIT 1;
END;
$$;
REVOKE ALL ON FUNCTION public.next_review_task() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_review_task() TO authenticated;

-- The plan for admins, without names: one row per contributor in priority order,
-- plus whether the caller may review them (nobody reviews their own uploads).
CREATE OR REPLACE FUNCTION public.review_priority_plan()
RETURNS TABLE (
  rank INTEGER,
  phase TEXT,
  archives INTEGER,
  r12_archives INTEGER,
  share_of_r12 NUMERIC,
  reviewed INTEGER,
  in_progress INTEGER,
  needed INTEGER,
  tier TEXT,
  is_me BOOLEAN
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
  IF v_me IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  WITH rc AS (SELECT * FROM private.review_calibration()),
  total AS (SELECT GREATEST(sum(rc.r12_archives), 1)::NUMERIC AS n FROM rc)
  SELECT (row_number() OVER (ORDER BY (rc.reviewed + rc.in_progress < 10) DESC, rc.r12_archives DESC, rc.archives DESC))::INTEGER,
         CASE WHEN rc.reviewed >= 10 THEN 'calibrated'
              WHEN rc.needed = 0 THEN 'in_review'
              WHEN rc.r12_archives = 0 THEN 'no_r12'
              ELSE 'calibrate' END,
         rc.archives, rc.r12_archives,
         round(rc.r12_archives / t.n, 4),
         rc.reviewed, rc.in_progress, rc.needed,
         COALESCE(q.tier, 'new'),
         rc.user_id = v_me
  FROM rc
  CROSS JOIN total t
  LEFT JOIN private.contributor_review_quality() q ON q.user_id = rc.user_id
  ORDER BY 1;
END;
$$;
REVOKE ALL ON FUNCTION public.review_priority_plan() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_priority_plan() TO authenticated;
