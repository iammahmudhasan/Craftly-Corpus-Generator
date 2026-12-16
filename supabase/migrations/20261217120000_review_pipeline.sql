-- ============================================================================
-- 24. Review pipeline v2: case-level assignments, blind queue, gold cases,
--     double review, adjudication, per-case quality records, review history
-- ============================================================================
-- Design: docs/decisions/0003-admin-case-review.md
--   * Work is handed out per case (review_assignments) and claimed for 45 min.
--   * The queue is blind: it never returns the contributor's identity.
--   * ~10% of tasks are gold cases (known answer) to measure reviewer accuracy.
--   * ~10% of sampled cases get a second, independent review; disagreements
--     become disputes that another admin adjudicates.
--   * case_quality holds the final per-case verdict that training will filter on.
--   * Every edit of a review is kept in case_review_history.

-- --- Allowed error tags (mirrored for labels in src/features/review/review.constants.ts)
CREATE OR REPLACE FUNCTION private.case_review_error_tags()
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT ARRAY[
    'wrong_answer', 'calculation_error', 'ungrounded_claim', 'wrong_citation',
    'hallucinated_source', 'unnatural_prompt', 'robotic_response', 'translationese',
    'language_errors', 'too_easy', 'templated', 'incomplete', 'unsafe',
    'over_refusal', 'pii', 'formatting'
  ]::TEXT[];
$$;

-- --- Review rows gain kind, error tags, highlighted spans, time spent, rubric version
ALTER TABLE public.case_reviews
  ADD COLUMN IF NOT EXISTS assignment_kind TEXT NOT NULL DEFAULT 'sample'
    CHECK (assignment_kind IN ('sample', 'double', 'gold')),
  ADD COLUMN IF NOT EXISTS error_tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS highlights JSONB NOT NULL DEFAULT '[]'::JSONB,
  ADD COLUMN IF NOT EXISTS seconds_spent INTEGER CHECK (seconds_spent IS NULL OR seconds_spent >= 0),
  ADD COLUMN IF NOT EXISTS rubric_version TEXT NOT NULL DEFAULT 'v1';

-- --- History: every update keeps the previous version
CREATE TABLE IF NOT EXISTS public.case_review_history (
  id BIGSERIAL PRIMARY KEY,
  review_id UUID NOT NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  changed_by UUID,
  previous JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_case_review_history_review ON public.case_review_history (review_id, changed_at DESC);
ALTER TABLE public.case_review_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read review history" ON public.case_review_history;
CREATE POLICY "Admins read review history" ON public.case_review_history
  FOR SELECT TO authenticated USING ((select private.is_current_user_admin()));
REVOKE ALL ON public.case_review_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.case_review_history TO authenticated;
GRANT ALL ON public.case_review_history TO service_role;

CREATE OR REPLACE FUNCTION private.log_case_review_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.case_review_history (review_id, changed_by, previous)
  VALUES (OLD.id, (select auth.uid()), to_jsonb(OLD));
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_case_review_history ON public.case_reviews;
CREATE TRIGGER trg_case_review_history
  BEFORE UPDATE ON public.case_reviews
  FOR EACH ROW EXECUTE FUNCTION private.log_case_review_change();

-- --- Gold cases: reviewed cases with a known correct outcome
CREATE TABLE IF NOT EXISTS public.review_gold_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  upload_id UUID NOT NULL REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL CHECK (char_length(case_id) BETWEEN 1 AND 128),
  source_review_id UUID REFERENCES public.case_reviews(id) ON DELETE SET NULL,
  source_reviewer_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  expected_verdict TEXT NOT NULL CHECK (expected_verdict IN ('approved', 'needs_fix', 'rejected')),
  expected_tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  expected_overall NUMERIC(3, 2) CHECK (expected_overall IS NULL OR expected_overall BETWEEN 1 AND 5),
  note TEXT CHECK (note IS NULL OR char_length(note) <= 1000),
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT review_gold_cases_unique_case UNIQUE (upload_id, case_id)
);
ALTER TABLE public.review_gold_cases ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read gold cases" ON public.review_gold_cases;
CREATE POLICY "Admins read gold cases" ON public.review_gold_cases
  FOR SELECT TO authenticated USING ((select private.is_current_user_admin()));
REVOKE ALL ON public.review_gold_cases FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.review_gold_cases TO authenticated;
GRANT ALL ON public.review_gold_cases TO service_role;

-- --- Assignments: one row per (case, reviewer task)
CREATE TABLE IF NOT EXISTS public.review_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  upload_id UUID NOT NULL REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL CHECK (char_length(case_id) BETWEEN 1 AND 128),
  kind TEXT NOT NULL CHECK (kind IN ('sample', 'double', 'gold')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'claimed', 'submitted', 'skipped', 'expired')),
  reviewer_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  exclude_reviewer_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  gold_id UUID REFERENCES public.review_gold_cases(id) ON DELETE CASCADE,
  gold_passed BOOLEAN,
  claimed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT review_assignments_gold_has_id CHECK ((kind = 'gold') = (gold_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_review_assignments_reviewer ON public.review_assignments (reviewer_id, status);
CREATE INDEX IF NOT EXISTS idx_review_assignments_open ON public.review_assignments (kind, status, created_at);
CREATE INDEX IF NOT EXISTS idx_review_assignments_case ON public.review_assignments (upload_id, case_id);
ALTER TABLE public.review_assignments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read review assignments" ON public.review_assignments;
CREATE POLICY "Admins read review assignments" ON public.review_assignments
  FOR SELECT TO authenticated USING ((select private.is_current_user_admin()));
REVOKE ALL ON public.review_assignments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.review_assignments TO authenticated;
GRANT ALL ON public.review_assignments TO service_role;

-- --- Archives a reviewer chose to skip (e.g. unreadable); never offered to them again
CREATE TABLE IF NOT EXISTS public.review_skips (
  reviewer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  upload_id UUID NOT NULL REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  reason TEXT CHECK (reason IS NULL OR char_length(reason) <= 200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (reviewer_id, upload_id)
);
ALTER TABLE public.review_skips ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read review skips" ON public.review_skips;
CREATE POLICY "Admins read review skips" ON public.review_skips
  FOR SELECT TO authenticated USING ((select private.is_current_user_admin()));
REVOKE ALL ON public.review_skips FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.review_skips TO authenticated;
GRANT ALL ON public.review_skips TO service_role;

-- --- Adjudication: final decision on a disputed case
CREATE TABLE IF NOT EXISTS public.case_adjudications (
  upload_id UUID NOT NULL REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL CHECK (char_length(case_id) BETWEEN 1 AND 128),
  adjudicator_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  verdict TEXT NOT NULL CHECK (verdict IN ('approved', 'needs_fix', 'rejected')),
  overall NUMERIC(3, 2) NOT NULL CHECK (overall BETWEEN 1 AND 5),
  notes TEXT NOT NULL CHECK (char_length(trim(notes)) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (upload_id, case_id)
);
ALTER TABLE public.case_adjudications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read adjudications" ON public.case_adjudications;
CREATE POLICY "Admins read adjudications" ON public.case_adjudications
  FOR SELECT TO authenticated USING ((select private.is_current_user_admin()));
REVOKE ALL ON public.case_adjudications FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.case_adjudications TO authenticated;
GRANT ALL ON public.case_adjudications TO service_role;

-- --- Final per-case quality (the record training filters on)
CREATE TABLE IF NOT EXISTS public.case_quality (
  upload_id UUID NOT NULL REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL CHECK (char_length(case_id) BETWEEN 1 AND 128),
  author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  corpus_seq INTEGER,
  task TEXT,
  language TEXT,
  review_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('reviewed', 'agreed', 'disputed', 'adjudicated')),
  final_verdict TEXT CHECK (final_verdict IS NULL OR final_verdict IN ('approved', 'needs_fix', 'rejected')),
  final_overall NUMERIC(3, 2) CHECK (final_overall IS NULL OR final_overall BETWEEN 1 AND 5),
  error_tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  author_acknowledged_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (upload_id, case_id),
  CONSTRAINT case_quality_disputed_has_no_verdict CHECK ((status = 'disputed') = (final_verdict IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_case_quality_author ON public.case_quality (author_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_case_quality_status ON public.case_quality (status);
ALTER TABLE public.case_quality ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins and authors read case quality" ON public.case_quality;
CREATE POLICY "Admins and authors read case quality" ON public.case_quality
  FOR SELECT TO authenticated
  USING ((select private.is_current_user_admin()) OR author_id = (select auth.uid()));
REVOKE ALL ON public.case_quality FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.case_quality TO authenticated;
GRANT ALL ON public.case_quality TO service_role;

-- Recomputes one case's final quality from its reviews and adjudication.
--   adjudicated            -> the adjudication decides
--   one review             -> that review
--   two+ reviews agreeing  -> same verdict and overall within 1.0 -> 'agreed'
--   otherwise              -> 'disputed' (no final verdict until adjudicated)
CREATE OR REPLACE FUNCTION private.refresh_case_quality(p_upload_id UUID, p_case_id TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_n INTEGER;
  v_spread NUMERIC;
  v_avg NUMERIC;
  v_verdicts INTEGER;
  v_any_verdict TEXT;
  v_tags TEXT[];
  v_adj public.case_adjudications%ROWTYPE;
  v_last public.case_reviews%ROWTYPE;
  v_status TEXT;
  v_verdict TEXT;
  v_overall NUMERIC;
BEGIN
  SELECT count(*), max(overall) - min(overall), avg(overall), count(DISTINCT verdict), min(verdict)
    INTO v_n, v_spread, v_avg, v_verdicts, v_any_verdict
  FROM public.case_reviews WHERE upload_id = p_upload_id AND case_id = p_case_id;

  SELECT * INTO v_adj FROM public.case_adjudications WHERE upload_id = p_upload_id AND case_id = p_case_id;

  IF v_n = 0 AND v_adj.upload_id IS NULL THEN
    DELETE FROM public.case_quality WHERE upload_id = p_upload_id AND case_id = p_case_id;
    RETURN;
  END IF;

  SELECT * INTO v_last FROM public.case_reviews
  WHERE upload_id = p_upload_id AND case_id = p_case_id ORDER BY created_at DESC LIMIT 1;

  v_tags := ARRAY(
    SELECT DISTINCT t FROM public.case_reviews r, unnest(r.error_tags) t
    WHERE r.upload_id = p_upload_id AND r.case_id = p_case_id ORDER BY t
  );

  IF v_adj.upload_id IS NOT NULL THEN
    v_status := 'adjudicated'; v_verdict := v_adj.verdict; v_overall := v_adj.overall;
  ELSIF v_n = 1 THEN
    v_status := 'reviewed'; v_verdict := v_last.verdict; v_overall := v_last.overall;
  ELSIF v_verdicts = 1 AND v_spread <= 1.0 THEN
    v_status := 'agreed'; v_verdict := v_any_verdict; v_overall := round(v_avg, 2);
  ELSE
    v_status := 'disputed'; v_verdict := NULL; v_overall := round(v_avg, 2);
  END IF;

  INSERT INTO public.case_quality AS cq (
    upload_id, case_id, author_id, corpus_seq, task, language, review_count,
    status, final_verdict, final_overall, error_tags, updated_at
  ) VALUES (
    p_upload_id, p_case_id, COALESCE(v_last.author_id, (SELECT uploaded_by FROM public.corpus_uploads WHERE id = p_upload_id)),
    v_last.corpus_seq, v_last.task, v_last.language, v_n,
    v_status, v_verdict, v_overall, v_tags, now()
  )
  ON CONFLICT (upload_id, case_id) DO UPDATE SET
    review_count = EXCLUDED.review_count, status = EXCLUDED.status,
    final_verdict = EXCLUDED.final_verdict, final_overall = EXCLUDED.final_overall,
    error_tags = EXCLUDED.error_tags, task = COALESCE(EXCLUDED.task, cq.task),
    language = COALESCE(EXCLUDED.language, cq.language), updated_at = now(),
    author_acknowledged_at = CASE
      WHEN cq.final_verdict IS NOT DISTINCT FROM EXCLUDED.final_verdict THEN cq.author_acknowledged_at
    END;
END;
$$;
REVOKE ALL ON FUNCTION private.refresh_case_quality(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- Contributor quality now reads final per-case verdicts (gold and double reviews count once).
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
    SELECT q.author_id,
           count(*) AS n,
           avg(q.final_overall) AS avg_overall,
           count(*) FILTER (WHERE q.final_verdict = 'approved') AS approved,
           count(*) FILTER (WHERE q.final_verdict = 'needs_fix') AS needs_fix,
           count(*) FILTER (WHERE q.final_verdict = 'rejected') AS rejected
    FROM public.case_quality q
    WHERE q.final_verdict IS NOT NULL
    GROUP BY q.author_id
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

-- Expires stale claims: double reviews go back to the pool, others are released.
CREATE OR REPLACE FUNCTION private.expire_review_claims()
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.review_assignments
  SET status = CASE WHEN kind = 'double' THEN 'open' ELSE 'expired' END,
      reviewer_id = CASE WHEN kind = 'double' THEN NULL ELSE reviewer_id END,
      claimed_at = CASE WHEN kind = 'double' THEN NULL ELSE claimed_at END,
      expires_at = NULL
  WHERE status = 'claimed' AND expires_at < now();
$$;
REVOKE ALL ON FUNCTION private.expire_review_claims() FROM PUBLIC, anon, authenticated;

DROP FUNCTION IF EXISTS public.next_review_archive(UUID[]);

-- Next review task (blind: never returns who wrote the case).
--   1. resume my unfinished claims   2. ~10%: a gold case
--   3. an open second review         4. a new archive to sample (client picks cases, then claims)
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
    SELECT u.id, u.uploaded_by FROM public.corpus_uploads u
    WHERE NOT u.is_trashed AND u.corpus_seq IS NOT NULL AND u.uploaded_by <> v_me
      AND u.id NOT IN (SELECT b.upload_id FROM busy b)
      AND NOT EXISTS (SELECT 1 FROM public.case_quality cq WHERE cq.upload_id = u.id)
      AND NOT EXISTS (SELECT 1 FROM public.review_skips s WHERE s.upload_id = u.id AND s.reviewer_id = v_me)
  ),
  picked AS (
    SELECT c.uid, qq.tier, qq.sample_rate
    FROM coverage c
    JOIN private.contributor_review_quality() qq ON qq.user_id = c.uid
    WHERE EXISTS (SELECT 1 FROM candidates cd WHERE cd.uploaded_by = c.uid)
    ORDER BY c.reviewed::NUMERIC / GREATEST(c.total * qq.sample_rate, 1) ASC, random()
    LIMIT 1
  )
  SELECT 'sample'::TEXT, u.id, u.corpus_seq, u.storage_path, u.created_at, pk.tier, pk.sample_rate,
         CASE WHEN pk.tier IN ('new', 'at_risk') THEN 3 ELSE 2 END,
         NULL::JSONB
  FROM picked pk
  JOIN candidates cd ON cd.uploaded_by = pk.uid
  JOIN public.corpus_uploads u ON u.id = cd.id
  ORDER BY random()
  LIMIT 1;
END;
$$;
REVOKE ALL ON FUNCTION public.next_review_task() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_review_task() TO authenticated;

-- Claims the cases the reviewer sampled from a new archive.
CREATE OR REPLACE FUNCTION public.claim_review_cases(p_upload_id UUID, p_case_ids TEXT[])
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := (select auth.uid());
  v_upload public.corpus_uploads%ROWTYPE;
  v_result JSONB;
BEGIN
  IF v_me IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('review_claim:' || p_upload_id::TEXT));

  SELECT * INTO v_upload FROM public.corpus_uploads WHERE id = p_upload_id;
  IF NOT FOUND OR v_upload.is_trashed THEN
    RAISE EXCEPTION 'archive_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_upload.uploaded_by = v_me THEN
    RAISE EXCEPTION 'cannot_review_own_archive' USING ERRCODE = '42501';
  END IF;
  IF p_case_ids IS NULL OR cardinality(p_case_ids) NOT BETWEEN 1 AND 5
     OR EXISTS (SELECT 1 FROM unnest(p_case_ids) c WHERE c IS NULL OR char_length(trim(c)) NOT BETWEEN 1 AND 128) THEN
    RAISE EXCEPTION 'invalid_case_ids' USING ERRCODE = '22023';
  END IF;
  PERFORM private.expire_review_claims();
  IF EXISTS (SELECT 1 FROM public.review_assignments a
             WHERE a.upload_id = p_upload_id AND a.kind = 'sample' AND a.status IN ('claimed', 'submitted')) THEN
    RAISE EXCEPTION 'archive_taken' USING ERRCODE = '55P03';
  END IF;

  WITH ins AS (
    INSERT INTO public.review_assignments (upload_id, case_id, kind, status, reviewer_id, claimed_at, expires_at)
    SELECT p_upload_id, trim(c), 'sample', 'claimed', v_me, now(), now() + interval '45 minutes'
    FROM (SELECT DISTINCT c FROM unnest(p_case_ids) c) d
    RETURNING id, case_id
  )
  SELECT jsonb_agg(jsonb_build_object('assignment_id', id, 'case_id', case_id) ORDER BY case_id) INTO v_result FROM ins;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_review_cases(UUID, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_review_cases(UUID, TEXT[]) TO authenticated;

-- Skips an archive: releases my claims on it and never offers it to me again.
CREATE OR REPLACE FUNCTION public.skip_review_archive(p_upload_id UUID, p_reason TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := (select auth.uid());
BEGIN
  IF v_me IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  UPDATE public.review_assignments
  SET status = CASE WHEN kind = 'double' THEN 'open' ELSE 'skipped' END,
      reviewer_id = CASE WHEN kind = 'double' THEN NULL ELSE reviewer_id END,
      expires_at = NULL
  WHERE upload_id = p_upload_id AND reviewer_id = v_me AND status = 'claimed';
  INSERT INTO public.review_skips (reviewer_id, upload_id, reason)
  VALUES (v_me, p_upload_id, left(NULLIF(trim(COALESCE(p_reason, '')), ''), 200))
  ON CONFLICT (reviewer_id, upload_id) DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION public.skip_review_archive(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.skip_review_archive(UUID, TEXT) TO authenticated;

-- Validates highlighted spans: [{message_index: int >= -1, quote: 1..500 chars, note: <= 500}], at most 20.
CREATE OR REPLACE FUNCTION private.valid_review_highlights(p JSONB)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT jsonb_typeof(p) = 'array'
     AND jsonb_array_length(p) <= 20
     AND NOT EXISTS (
       SELECT 1 FROM jsonb_array_elements(p) h
       WHERE jsonb_typeof(h) <> 'object'
          OR jsonb_typeof(h -> 'message_index') <> 'number'
          OR (h ->> 'message_index')::NUMERIC < -1
          OR (h ->> 'message_index')::NUMERIC <> floor((h ->> 'message_index')::NUMERIC)
          OR jsonb_typeof(h -> 'quote') <> 'string'
          OR char_length(h ->> 'quote') NOT BETWEEN 1 AND 500
          OR (h ? 'note' AND (jsonb_typeof(h -> 'note') <> 'string' OR char_length(h ->> 'note') > 500))
     );
$$;

DROP FUNCTION IF EXISTS public.submit_case_review(UUID, TEXT, JSONB, TEXT, TEXT, TEXT, TEXT);

-- Saves my review for one assignment (re-submitting the same assignment edits it; history is kept).
CREATE OR REPLACE FUNCTION public.submit_case_review(
  p_assignment_id UUID,
  p_scores JSONB,
  p_verdict TEXT,
  p_notes TEXT DEFAULT NULL,
  p_error_tags TEXT[] DEFAULT ARRAY[]::TEXT[],
  p_highlights JSONB DEFAULT '[]'::JSONB,
  p_seconds_spent INTEGER DEFAULT NULL,
  p_task TEXT DEFAULT NULL,
  p_language TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := (select auth.uid());
  v_a public.review_assignments%ROWTYPE;
  v_upload public.corpus_uploads%ROWTYPE;
  v_gold public.review_gold_cases%ROWTYPE;
  v_key TEXT;
  v_val JSONB;
  v_sum NUMERIC := 0;
  v_clean JSONB := '{}'::JSONB;
  v_tags TEXT[] := ARRAY(SELECT DISTINCT t FROM unnest(COALESCE(p_error_tags, ARRAY[]::TEXT[])) t ORDER BY t);
  v_notes TEXT := NULLIF(trim(COALESCE(p_notes, '')), '');
  v_row public.case_reviews%ROWTYPE;
BEGIN
  IF v_me IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_a FROM public.review_assignments WHERE id = p_assignment_id FOR UPDATE;
  IF NOT FOUND OR v_a.reviewer_id IS DISTINCT FROM v_me OR v_a.status NOT IN ('claimed', 'submitted') THEN
    RAISE EXCEPTION 'assignment_not_yours' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_upload FROM public.corpus_uploads WHERE id = v_a.upload_id;
  IF NOT FOUND OR v_upload.is_trashed THEN
    RAISE EXCEPTION 'archive_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_upload.uploaded_by = v_me THEN
    RAISE EXCEPTION 'cannot_review_own_archive' USING ERRCODE = '42501';
  END IF;
  IF p_verdict IS NULL OR p_verdict NOT IN ('approved', 'needs_fix', 'rejected') THEN
    RAISE EXCEPTION 'invalid_verdict' USING ERRCODE = '22023';
  END IF;
  IF p_verdict <> 'approved' AND v_notes IS NULL THEN
    RAISE EXCEPTION 'notes_required' USING ERRCODE = '22023';
  END IF;
  IF NOT (v_tags <@ private.case_review_error_tags()) THEN
    RAISE EXCEPTION 'invalid_error_tag' USING ERRCODE = '22023';
  END IF;
  IF p_verdict <> 'approved' AND cardinality(v_tags) = 0 THEN
    RAISE EXCEPTION 'error_tags_required' USING ERRCODE = '22023';
  END IF;
  IF NOT private.valid_review_highlights(COALESCE(p_highlights, '[]'::JSONB)) THEN
    RAISE EXCEPTION 'invalid_highlights' USING ERRCODE = '22023';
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
    upload_id, corpus_seq, case_id, task, language, author_id, reviewer_id, scores, overall, verdict,
    notes, assignment_kind, error_tags, highlights, seconds_spent, rubric_version
  ) VALUES (
    v_upload.id, v_upload.corpus_seq, v_a.case_id, left(p_task, 80), left(p_language, 16),
    v_upload.uploaded_by, v_me, v_clean,
    round(v_sum / cardinality(private.case_review_criteria()), 2), p_verdict, left(v_notes, 2000),
    v_a.kind, v_tags, COALESCE(p_highlights, '[]'::JSONB),
    CASE WHEN p_seconds_spent IS NULL THEN NULL ELSE LEAST(GREATEST(p_seconds_spent, 0), 86400) END, 'v2'
  )
  ON CONFLICT (upload_id, case_id, reviewer_id) DO UPDATE SET
    scores = EXCLUDED.scores, overall = EXCLUDED.overall, verdict = EXCLUDED.verdict,
    notes = EXCLUDED.notes, error_tags = EXCLUDED.error_tags, highlights = EXCLUDED.highlights,
    seconds_spent = COALESCE(EXCLUDED.seconds_spent, cr.seconds_spent),
    task = COALESCE(EXCLUDED.task, cr.task), language = COALESCE(EXCLUDED.language, cr.language),
    rubric_version = EXCLUDED.rubric_version, updated_at = now()
  RETURNING cr.* INTO v_row;

  IF v_a.kind = 'gold' THEN
    SELECT * INTO v_gold FROM public.review_gold_cases WHERE id = v_a.gold_id;
    UPDATE public.review_assignments SET gold_passed = (
      p_verdict = v_gold.expected_verdict
      AND (v_gold.expected_verdict = 'approved' OR cardinality(v_gold.expected_tags) = 0 OR v_tags && v_gold.expected_tags)
    ) WHERE id = v_a.id;
  END IF;

  IF v_a.status = 'claimed' THEN
    UPDATE public.review_assignments
    SET status = 'submitted', submitted_at = now(), expires_at = NULL
    WHERE id = v_a.id;

    -- About one sampled case in ten gets an independent second review.
    IF v_a.kind = 'sample' AND random() < 0.10 AND NOT EXISTS (
      SELECT 1 FROM public.review_assignments d
      WHERE d.upload_id = v_a.upload_id AND d.case_id = v_a.case_id AND d.kind = 'double'
    ) THEN
      INSERT INTO public.review_assignments (upload_id, case_id, kind, status, exclude_reviewer_id)
      VALUES (v_a.upload_id, v_a.case_id, 'double', 'open', v_me);
    END IF;
  END IF;

  PERFORM private.refresh_case_quality(v_a.upload_id, v_a.case_id);
  RETURN jsonb_build_object('review_id', v_row.id, 'overall', v_row.overall);
END;
$$;
REVOKE ALL ON FUNCTION public.submit_case_review(UUID, JSONB, TEXT, TEXT, TEXT[], JSONB, INTEGER, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_case_review(UUID, JSONB, TEXT, TEXT, TEXT[], JSONB, INTEGER, TEXT, TEXT) TO authenticated;

-- Disputed cases for adjudication (reviewers shown as "Reviewer 1/2", not by name).
CREATE OR REPLACE FUNCTION public.list_disputed_cases()
RETURNS TABLE (
  upload_id UUID,
  case_id TEXT,
  corpus_seq INTEGER,
  storage_path TEXT,
  task TEXT,
  language TEXT,
  reviews JSONB,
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
  SELECT q.upload_id, q.case_id, q.corpus_seq, u.storage_path, q.task, q.language,
         (SELECT jsonb_agg(jsonb_build_object(
                    'label', 'Reviewer ' || rn, 'scores', r.scores, 'overall', r.overall,
                    'verdict', r.verdict, 'notes', r.notes, 'error_tags', r.error_tags,
                    'highlights', r.highlights) ORDER BY rn)
          FROM (SELECT r0.*, row_number() OVER (ORDER BY r0.created_at) AS rn
                FROM public.case_reviews r0
                WHERE r0.upload_id = q.upload_id AND r0.case_id = q.case_id) r),
         q.updated_at
  FROM public.case_quality q
  JOIN public.corpus_uploads u ON u.id = q.upload_id
  WHERE q.status = 'disputed' AND q.author_id <> (select auth.uid()) AND NOT u.is_trashed
  ORDER BY q.updated_at
  LIMIT 50;
END;
$$;
REVOKE ALL ON FUNCTION public.list_disputed_cases() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_disputed_cases() TO authenticated;

-- Final decision on a disputed case.
CREATE OR REPLACE FUNCTION public.adjudicate_case(
  p_upload_id UUID,
  p_case_id TEXT,
  p_verdict TEXT,
  p_overall NUMERIC,
  p_notes TEXT
)
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := (select auth.uid());
  v_q public.case_quality%ROWTYPE;
BEGIN
  IF v_me IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_q FROM public.case_quality WHERE upload_id = p_upload_id AND case_id = p_case_id;
  IF NOT FOUND OR v_q.status NOT IN ('disputed', 'adjudicated') THEN
    RAISE EXCEPTION 'not_disputed' USING ERRCODE = '22023';
  END IF;
  IF v_q.author_id = v_me THEN
    RAISE EXCEPTION 'cannot_review_own_archive' USING ERRCODE = '42501';
  END IF;
  IF p_verdict IS NULL OR p_verdict NOT IN ('approved', 'needs_fix', 'rejected') THEN
    RAISE EXCEPTION 'invalid_verdict' USING ERRCODE = '22023';
  END IF;
  IF p_overall IS NULL OR p_overall < 1 OR p_overall > 5 THEN
    RAISE EXCEPTION 'invalid_overall' USING ERRCODE = '22023';
  END IF;
  IF NULLIF(trim(COALESCE(p_notes, '')), '') IS NULL THEN
    RAISE EXCEPTION 'notes_required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.case_adjudications (upload_id, case_id, adjudicator_id, verdict, overall, notes)
  VALUES (p_upload_id, p_case_id, v_me, p_verdict, round(p_overall, 2), left(trim(p_notes), 2000))
  ON CONFLICT (upload_id, case_id) DO UPDATE SET
    adjudicator_id = EXCLUDED.adjudicator_id, verdict = EXCLUDED.verdict, overall = EXCLUDED.overall,
    notes = EXCLUDED.notes, updated_at = now();
  PERFORM private.refresh_case_quality(p_upload_id, p_case_id);
END;
$$;
REVOKE ALL ON FUNCTION public.adjudicate_case(UUID, TEXT, TEXT, NUMERIC, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.adjudicate_case(UUID, TEXT, TEXT, NUMERIC, TEXT) TO authenticated;

-- Turns a submitted review into a gold case (its verdict and tags become the expected answer).
CREATE OR REPLACE FUNCTION public.make_gold_case(p_review_id UUID, p_note TEXT DEFAULT NULL)
RETURNS UUID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_me UUID := (select auth.uid());
  v_r public.case_reviews%ROWTYPE;
  v_id UUID;
BEGIN
  IF v_me IS NULL OR NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_r FROM public.case_reviews WHERE id = p_review_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'review_not_found' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.review_gold_cases (
    upload_id, case_id, source_review_id, source_reviewer_id, expected_verdict, expected_tags,
    expected_overall, note, created_by
  ) VALUES (
    v_r.upload_id, v_r.case_id, v_r.id, v_r.reviewer_id, v_r.verdict, v_r.error_tags,
    v_r.overall, left(NULLIF(trim(COALESCE(p_note, '')), ''), 1000), v_me
  )
  ON CONFLICT (upload_id, case_id) DO UPDATE SET
    source_review_id = EXCLUDED.source_review_id, source_reviewer_id = EXCLUDED.source_reviewer_id,
    expected_verdict = EXCLUDED.expected_verdict, expected_tags = EXCLUDED.expected_tags,
    expected_overall = EXCLUDED.expected_overall, note = EXCLUDED.note, is_active = true
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.make_gold_case(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.make_gold_case(UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_gold_case_active(p_gold_id UUID, p_active BOOLEAN)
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
  UPDATE public.review_gold_cases SET is_active = COALESCE(p_active, false) WHERE id = p_gold_id;
END;
$$;
REVOKE ALL ON FUNCTION public.set_gold_case_active(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_gold_case_active(UUID, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_gold_cases()
RETURNS TABLE (
  id UUID,
  corpus_seq INTEGER,
  case_id TEXT,
  expected_verdict TEXT,
  expected_tags TEXT[],
  expected_overall NUMERIC,
  note TEXT,
  is_active BOOLEAN,
  attempts BIGINT,
  passed BIGINT,
  created_at TIMESTAMPTZ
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
  SELECT g.id, u.corpus_seq, g.case_id, g.expected_verdict, g.expected_tags, g.expected_overall, g.note,
         g.is_active,
         (SELECT count(*) FROM public.review_assignments a WHERE a.gold_id = g.id AND a.status = 'submitted'),
         (SELECT count(*) FROM public.review_assignments a WHERE a.gold_id = g.id AND a.gold_passed),
         g.created_at
  FROM public.review_gold_cases g
  JOIN public.corpus_uploads u ON u.id = g.upload_id
  ORDER BY g.created_at DESC;
END;
$$;
REVOKE ALL ON FUNCTION public.list_gold_cases() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_gold_cases() TO authenticated;

-- Reviewer reliability: agreement on double reviews (Cohen's kappa on verdicts),
-- gold accuracy, time per case and suspiciously fast reviews (< 20 s).
CREATE OR REPLACE FUNCTION public.review_quality_summary()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_result JSONB;
BEGIN
  IF NOT private.is_current_user_admin() THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;

  WITH ranked AS (
    SELECT r.*, row_number() OVER (PARTITION BY r.upload_id, r.case_id ORDER BY r.created_at) AS rn
    FROM public.case_reviews r
  ),
  pairs AS (
    SELECT a.verdict AS v1, b.verdict AS v2, abs(a.overall - b.overall) AS diff,
           a.reviewer_id AS r1, b.reviewer_id AS r2
    FROM ranked a JOIN ranked b
      ON a.upload_id = b.upload_id AND a.case_id = b.case_id AND a.rn = 1 AND b.rn = 2
  ),
  pair_stats AS (
    SELECT count(*) AS n,
           avg((v1 = v2)::INT)::NUMERIC AS po,
           avg(diff) AS mad
    FROM pairs
  ),
  marg AS (
    SELECT c.verdict,
           (SELECT count(*) FROM pairs WHERE v1 = c.verdict)::NUMERIC / NULLIF((SELECT count(*) FROM pairs), 0) AS p1,
           (SELECT count(*) FROM pairs WHERE v2 = c.verdict)::NUMERIC / NULLIF((SELECT count(*) FROM pairs), 0) AS p2
    FROM (VALUES ('approved'), ('needs_fix'), ('rejected')) AS c(verdict)
  ),
  pe AS (SELECT sum(COALESCE(p1, 0) * COALESCE(p2, 0)) AS pe FROM marg),
  reviewers AS (
    SELECT r.reviewer_id,
           COALESCE(NULLIF(trim(p.full_name), ''), p.email, 'Admin') AS name,
           count(*) AS reviews,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY r.seconds_spent) AS median_seconds,
           count(*) FILTER (WHERE r.seconds_spent IS NOT NULL AND r.seconds_spent < 20) AS fast_reviews,
           (SELECT count(*) FROM public.review_assignments a
             WHERE a.reviewer_id = r.reviewer_id AND a.kind = 'gold' AND a.status = 'submitted') AS gold_attempts,
           (SELECT count(*) FROM public.review_assignments a
             WHERE a.reviewer_id = r.reviewer_id AND a.kind = 'gold' AND a.gold_passed) AS gold_passed,
           (SELECT count(*) FROM pairs x WHERE x.r1 = r.reviewer_id OR x.r2 = r.reviewer_id) AS pair_count,
           (SELECT avg((x.v1 = x.v2)::INT) FROM pairs x WHERE x.r1 = r.reviewer_id OR x.r2 = r.reviewer_id) AS pair_agreement
    FROM public.case_reviews r
    LEFT JOIN public.profiles p ON p.id = r.reviewer_id
    GROUP BY r.reviewer_id, p.full_name, p.email
  )
  SELECT jsonb_build_object(
    'pairs', (SELECT n FROM pair_stats),
    'observed_agreement', (SELECT round(po, 3) FROM pair_stats),
    'kappa', (SELECT CASE WHEN ps.n = 0 OR pe.pe >= 1 THEN NULL
                          ELSE round((ps.po - pe.pe) / (1 - pe.pe), 3) END
              FROM pair_stats ps, pe),
    'mean_abs_overall_diff', (SELECT round(mad, 2) FROM pair_stats),
    'disputed_open', (SELECT count(*) FROM public.case_quality WHERE status = 'disputed'),
    'double_open', (SELECT count(*) FROM public.review_assignments WHERE kind = 'double' AND status IN ('open', 'claimed')),
    'gold_active', (SELECT count(*) FROM public.review_gold_cases WHERE is_active),
    'reviewed_cases', (SELECT count(*) FROM public.case_quality),
    'reviewers', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'reviewer_id', reviewer_id, 'name', name, 'reviews', reviews,
        'median_seconds', median_seconds, 'fast_reviews', fast_reviews,
        'gold_attempts', gold_attempts, 'gold_passed', gold_passed,
        'pair_count', pair_count, 'pair_agreement', round(pair_agreement, 3)
      ) ORDER BY reviews DESC) FROM reviewers), '[]'::JSONB)
  ) INTO v_result;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.review_quality_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_quality_summary() TO authenticated;

-- Contributor board now counts final per-case verdicts.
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
         (SELECT count(DISTINCT cq.upload_id) FROM public.case_quality cq WHERE cq.author_id = q.user_id),
         q.reviewed_cases, q.avg_overall, q.approved, q.needs_fix, q.rejected, q.tier, q.sample_rate,
         (SELECT max(cq.updated_at) FROM public.case_quality cq WHERE cq.author_id = q.user_id)
  FROM private.contributor_review_quality() q
  LEFT JOIN public.profiles p ON p.id = q.user_id
  ORDER BY q.avg_overall ASC NULLS FIRST, 3 DESC;
END;
$$;
