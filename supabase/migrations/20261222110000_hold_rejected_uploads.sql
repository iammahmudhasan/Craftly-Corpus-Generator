-- An archive the server refuses leaves the corpus by itself (docs/decisions/0023). The browser's
-- checks can be bypassed; the server's own screen decides. Safe to run twice.
SET lock_timeout = '3s';

-- Marks a refused upload as failed: out of training, listings, API and CLI downloads, counts and the
-- leaderboard. The file and its number stay, the fixed archive can be uploaded again, and an admin
-- can restore the row. Returns 'held', 'already' or 'paused'.
CREATE OR REPLACE FUNCTION public.hold_rejected_upload(p_upload_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('public.hold_rejected_upload'));
  -- Many refusals in a day point to a fault in our rules, not in the archives: stop and let an admin
  -- look. The archives stay out of training meanwhile, because they have no passed check.
  IF (SELECT count(*) FROM public.corpus_upload_screens s JOIN public.corpus_uploads u ON u.id = s.upload_id
      WHERE s.outcome = 'rejected' AND u.status = 'failed' AND s.screened_at > now() - interval '24 hours') >= 30 THEN
    RETURN 'paused';
  END IF;
  UPDATE public.corpus_uploads u
  SET status = 'failed', training_status = 'none', training_queued_at = NULL, training_queued_by = NULL,
      in_quality_queue = false
  WHERE u.id = p_upload_id AND u.status <> 'failed' AND NOT u.is_trashed;
  RETURN CASE WHEN FOUND THEN 'held' ELSE 'already' END;
END;
$$;
REVOKE ALL ON FUNCTION public.hold_rejected_upload(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hold_rejected_upload(UUID) TO service_role;

-- The server's check now decides, so it runs every minute (300 archives an hour) instead of every five.
SELECT cron.alter_job(job_id := j.jobid, schedule := '* * * * *') FROM cron.job j WHERE j.jobname = 'upload-server-screen';

-- Training plan: as before (migration 20261220040000), plus: a new archive waits for the server's check.
CREATE OR REPLACE FUNCTION private.training_archive_plan(p_policy jsonb)
 RETURNS TABLE(upload_id uuid, corpus_seq integer, storage_path text, sha256 text, format text, author_id uuid, tier text, case_count integer, decision text, reason text, unreviewed_weight numeric, cases jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
           -- The server has not passed this archive itself yet. (One it refused has status 'failed',
           -- so it is not listed at all; refused and restored means an admin decided.)
           (u.created_at >= TIMESTAMPTZ '2026-12-19 15:00:00+00' AND NOT EXISTS (
              SELECT 1 FROM public.corpus_upload_screens s WHERE s.upload_id = u.id AND s.outcome <> 'error'
           )) AS unscreened,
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
         CASE WHEN b.unscreened THEN '[]'::JSONB ELSE COALESCE(b.cases, '[]'::JSONB) END
  FROM base b, pol,
  LATERAL (
    SELECT CASE
             WHEN b.unscreened THEN 'exclude'
             WHEN NOT (pol.p -> 'formats') ? b.fmt THEN 'exclude'
             WHEN (pol.p ->> 'exclude_flagged')::BOOLEAN AND b.flagged THEN 'exclude'
             WHEN NOT (pol.p -> 'unreviewed_tiers') ? b.tier THEN 'exclude'
             ELSE 'include' END AS decision,
           CASE
             WHEN b.unscreened THEN 'awaiting_server_check'
             WHEN NOT (pol.p -> 'formats') ? b.fmt THEN 'format_excluded'
             WHEN (pol.p ->> 'exclude_flagged')::BOOLEAN AND b.flagged THEN 'flagged_archive'
             WHEN NOT (pol.p -> 'unreviewed_tiers') ? b.tier THEN 'tier_excluded'
             ELSE 'included' END AS reason
  ) d;
$function$;
REVOKE ALL ON FUNCTION private.training_archive_plan(JSONB) FROM PUBLIC, anon, authenticated;

-- Review queue: as before, without held archives.
CREATE OR REPLACE FUNCTION public.next_review_task()
 RETURNS TABLE(kind text, upload_id uuid, corpus_seq integer, storage_path text, uploaded_at timestamp with time zone, tier text, sample_rate numeric, cases_to_review integer, assignments jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  WHERE a.reviewer_id = v_me AND a.status = 'claimed' AND NOT u.is_trashed AND u.status <> 'failed'
  GROUP BY u.id, u.corpus_seq, u.storage_path, u.created_at, q.tier, q.sample_rate
  ORDER BY min(a.claimed_at)
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;

  -- 2. Gold (about one task in ten)
  IF random() < 0.10 THEN
    SELECT g.* INTO v_gold
    FROM public.review_gold_cases g
    JOIN public.corpus_uploads u ON u.id = g.upload_id
    WHERE g.is_active AND NOT u.is_trashed AND u.status <> 'failed'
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
      WHERE a2.kind = 'double' AND a2.status = 'open' AND NOT u.is_trashed AND u.status <> 'failed'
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
    WHERE NOT u.is_trashed AND u.status <> 'failed' AND u.corpus_seq IS NOT NULL AND u.uploaded_by <> v_me
    GROUP BY u.uploaded_by
  ),
  candidates AS (
    SELECT u.id, u.uploaded_by, (u.format_version = 'r12.1-zip/1') AS is_r12 FROM public.corpus_uploads u
    WHERE NOT u.is_trashed AND u.status <> 'failed' AND u.corpus_seq IS NOT NULL AND u.uploaded_by <> v_me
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
$function$;
REVOKE ALL ON FUNCTION public.next_review_task() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_review_task() TO authenticated;
