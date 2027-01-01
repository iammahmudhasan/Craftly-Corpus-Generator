-- Copies of a case, with only names or numbers changed, stay out of training (docs/decisions/0067).
-- One case of every group still trains. Nothing is deleted, and nobody's upload is refused for it.

CREATE TABLE IF NOT EXISTS private.case_copies (
  upload_id UUID NOT NULL,
  case_id TEXT NOT NULL,
  -- The earliest archive with a case of this wording; first_case is NULL when only the archive is known.
  first_upload UUID NOT NULL,
  first_case TEXT,
  shared_key INTEGER,
  PRIMARY KEY (upload_id, case_id)
);
ALTER TABLE private.case_copies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.case_copies FROM PUBLIC, anon, authenticated;

-- Notes which cases of an archive are copies. p_keys: {case id: [five shape keys]} (ADR 0019).
-- Only r12 archives that came before it count: older formats do not train, and two archives never point at each other.
CREATE OR REPLACE FUNCTION private.store_case_copies(p_upload_id UUID, p_seq BIGINT, p_keys JSONB)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO ''
SET enable_seqscan TO 'off'
AS $$
DECLARE
  v_all INTEGER[] := private.case_shape_key_list(p_keys);
BEGIN
  DELETE FROM private.case_copies c WHERE c.upload_id = p_upload_id;
  WITH hits AS MATERIALIZED (
    SELECT s.upload_id, s.keys FROM private.corpus_case_shapes s WHERE s.keys && v_all AND s.upload_id <> p_upload_id
  ), live AS MATERIALIZED (
    SELECT h.upload_id, h.keys,
           (SELECT u.corpus_seq FROM public.corpus_uploads u
            WHERE u.id = h.upload_id AND NOT u.is_trashed AND u.status <> 'failed' AND u.format_version = 'r12.1-zip/1') AS seq
    FROM hits h
  ), before AS MATERIALIZED (
    SELECT DISTINCT ON (x.k) x.k, l.upload_id, l.seq
    FROM live l, unnest(l.keys) x(k)
    WHERE l.seq IS NOT NULL AND (p_seq IS NULL OR l.seq < p_seq) AND x.k = ANY(v_all)
    ORDER BY x.k, l.seq
  ), mine AS (
    SELECT c.key AS cid, x.k::INTEGER AS k, min(c.key) OVER (PARTITION BY x.k) AS first_cid
    FROM jsonb_each(p_keys) c, jsonb_array_elements_text(c.value) x(k)
  )
  INSERT INTO private.case_copies (upload_id, case_id, first_upload, first_case, shared_key)
  SELECT DISTINCT ON (m.cid) p_upload_id, m.cid, COALESCE(b.upload_id, p_upload_id),
         CASE WHEN b.upload_id IS NULL THEN m.first_cid END, m.k
  FROM mine m LEFT JOIN before b ON b.k = m.k
  WHERE b.upload_id IS NOT NULL OR m.first_cid <> m.cid
  ORDER BY m.cid, b.seq NULLS LAST, m.first_cid, m.k;
END;
$$;
REVOKE ALL ON FUNCTION private.store_case_copies(UUID, BIGINT, JSONB) FROM PUBLIC, anon, authenticated;

-- As before (migration 20261222060000), plus the copies.
CREATE OR REPLACE FUNCTION public.record_case_shapes(p_upload_id UUID, p_keys JSONB)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_rep JSONB := private.case_shape_repeats(p_keys, '{}', p_upload_id);
DECLARE v_known BOOLEAN := EXISTS (SELECT 1 FROM private.corpus_case_shapes s WHERE s.upload_id = p_upload_id AND s.keys = private.case_shape_key_list(p_keys));
BEGIN
  IF v_rep IS NULL OR v_known THEN RETURN NULL; END IF;
  INSERT INTO private.corpus_case_shapes (upload_id, keys, cases, repeated)
  VALUES (p_upload_id, private.case_shape_key_list(p_keys), (v_rep->>'total')::INTEGER, (v_rep->>'repeated')::INTEGER)
  ON CONFLICT (upload_id) DO UPDATE SET keys = EXCLUDED.keys, cases = EXCLUDED.cases, repeated = EXCLUDED.repeated;
  PERFORM private.store_case_copies(p_upload_id, (SELECT u.corpus_seq FROM public.corpus_uploads u WHERE u.id = p_upload_id), p_keys);
  RETURN private.case_shape_refusal_text(v_rep);
END;
$$;
REVOKE ALL ON FUNCTION public.record_case_shapes(UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_case_shapes(UUID, JSONB) TO service_role;

CREATE OR REPLACE FUNCTION private.store_case_shapes()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_rep JSONB;
BEGIN
  v_rep := private.case_shape_repeats(NEW.r12_summary->'shape_keys', '{}', NEW.id);
  IF v_rep IS NOT NULL THEN
    INSERT INTO private.corpus_case_shapes (upload_id, keys, cases, repeated)
    VALUES (NEW.id, private.case_shape_key_list(NEW.r12_summary->'shape_keys'), (v_rep->>'total')::INTEGER, (v_rep->>'repeated')::INTEGER)
    ON CONFLICT (upload_id) DO UPDATE SET keys = EXCLUDED.keys, cases = EXCLUDED.cases, repeated = EXCLUDED.repeated;
    -- Most archives repeat nothing and need no second look.
    IF (v_rep->>'repeated')::INTEGER > 0 THEN
      PERFORM private.store_case_copies(NEW.id, NEW.corpus_seq, NEW.r12_summary->'shape_keys');
    END IF;
  END IF;
  NEW.r12_summary := NEW.r12_summary - 'shape_keys';
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.store_case_shapes() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.delete_case_shapes()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM private.corpus_case_shapes s USING old_rows o WHERE s.upload_id = o.id;
  DELETE FROM private.case_copies c USING old_rows o WHERE c.upload_id = o.id;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.delete_case_shapes() FROM PUBLIC, anon, authenticated;

-- Training plan: as before (migration 20261222110000), plus: of a case and its copies only one trains.
CREATE OR REPLACE FUNCTION private.training_archive_plan(p_policy jsonb)
 RETURNS TABLE(upload_id uuid, corpus_seq integer, storage_path text, sha256 text, format text, author_id uuid, tier text, case_count integer, decision text, reason text, unreviewed_weight numeric, cases jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 -- The planner cannot guess the size of the steps below and would compare every archive with every copy.
 SET enable_nestloop TO 'off'
 SET jit TO 'off'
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
           )) AS unscreened
    FROM public.corpus_uploads u
    LEFT JOIN tiers t ON t.user_id = u.uploaded_by
    LEFT JOIN flags f ON f.upload_id = u.id
    WHERE NOT u.is_trashed AND u.corpus_seq IS NOT NULL AND u.status <> 'failed'
  ),
  decided AS MATERIALIZED (
    SELECT b.*, d.decision, d.reason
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
    ) d
  ),
  items AS MATERIALIZED (
    SELECT ri.upload_id, ri.case_id, ri.item, (ri.item ->> 'include')::BOOLEAN AS inc FROM reviewed_items ri
  ),
  -- A case and its copies are one group. case_id is NULL when the database only knows the archive of the original.
  members AS (
    SELECT c.upload_id, c.case_id, c.first_upload, COALESCE(c.first_case, c.shared_key::TEXT) AS grp, false AS original
    FROM private.case_copies c
    UNION ALL
    SELECT DISTINCT c.first_upload, c.first_case, c.first_upload, COALESCE(c.first_case, c.shared_key::TEXT), true
    FROM private.case_copies c
  ),
  -- Of those that would train, one stays: one a person approved, else the original, else the oldest copy.
  ranked AS (
    SELECT m.upload_id, m.case_id,
           row_number() OVER (PARTITION BY m.first_upload, m.grp
             ORDER BY COALESCE(i.inc, false) DESC, m.original DESC, d.corpus_seq, m.case_id) AS nth
    FROM members m
    JOIN decided d ON d.id = m.upload_id AND NOT d.unscreened
    LEFT JOIN items i ON i.upload_id = m.upload_id AND i.case_id = m.case_id
    WHERE COALESCE(i.inc, d.decision = 'include')
  ),
  copies AS MATERIALIZED (
    SELECT DISTINCT r.upload_id, r.case_id FROM ranked r WHERE r.nth > 1 AND r.case_id IS NOT NULL
  ),
  listed AS (
    SELECT x.upload_id, jsonb_agg(x.item ORDER BY x.case_id) AS cases
    FROM (
      SELECT i.upload_id, i.case_id, i.item FROM items i
      WHERE NOT EXISTS (SELECT 1 FROM copies c WHERE c.upload_id = i.upload_id AND c.case_id = i.case_id)
      UNION ALL
      SELECT c.upload_id, c.case_id,
             jsonb_build_object('case_id', c.case_id, 'include', false, 'weight', 0, 'reason', 'templated_copy')
      FROM copies c
    ) x
    GROUP BY x.upload_id
  )
  SELECT b.id, b.corpus_seq, b.storage_path, b.sha256, b.fmt, b.uploaded_by, b.tier, b.case_count,
         b.decision, b.reason,
         CASE WHEN b.decision = 'include' THEN (pol.p -> 'tier_weights' ->> b.tier)::NUMERIC ELSE 0 END,
         CASE WHEN b.unscreened THEN '[]'::JSONB ELSE COALESCE(l.cases, '[]'::JSONB) END
  FROM decided b CROSS JOIN pol LEFT JOIN listed l ON l.upload_id = b.id;
$function$;
REVOKE ALL ON FUNCTION private.training_archive_plan(JSONB) FROM PUBLIC, anon, authenticated;
