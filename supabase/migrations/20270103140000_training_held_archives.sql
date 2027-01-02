-- Archives that stay out of training as a whole (docs/decisions/0085). Safe to run twice.
SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS private.training_held_archives (
  upload_id UUID PRIMARY KEY REFERENCES public.corpus_uploads(id) ON DELETE CASCADE,
  rule TEXT NOT NULL CHECK (char_length(rule) BETWEEN 1 AND 64),
  held_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  released_at TIMESTAMPTZ
);
REVOKE ALL ON private.training_held_archives FROM PUBLIC, anon, authenticated;
GRANT ALL ON private.training_held_archives TO service_role;

-- 380 archives of 11 to 13 December 2026 that no version of the rules of those days lets through: the page of the uploader
-- had not learned the rule yet. By number, with the rule each one breaks.
INSERT INTO private.training_held_archives (upload_id, rule)
SELECT u.id, v.rule
FROM (VALUES
    ('linear_tables', ARRAY[
      5997, 5998, 6000, 6002, 6003, 6004, 6006, 6009, 6010, 6015, 6016, 6017, 6019, 6022, 6023, 6024, 6030, 6031, 6032, 6035, 6036, 6037, 6045, 6047,
      6049, 6050, 6053, 6054, 6062, 6063, 6067, 6070, 6073, 6074, 6077, 6079, 6083, 6084, 6085, 6086, 6091, 6092, 6093, 6095, 6099, 6100, 6101, 6102,
      6105, 6106, 6113, 6115, 6116, 6118, 6119, 6120, 6121, 6123, 6124, 6125, 6127, 6131, 6133, 6134, 6141, 6143, 6144, 6147, 6148, 6149, 6150, 6151,
      6152, 6153, 6155, 6160, 6162, 6163, 6164, 6170, 6171, 6179, 6180, 6186, 6187, 6189, 6190, 6195, 6196, 6197, 6198, 6200, 6201, 6202, 6209, 6210,
      6213, 6215, 6218, 6220, 6221, 6223, 6224, 6227, 6233, 6234, 6235, 6236, 6237, 6238, 6239, 6240, 6242, 6245, 6248, 6255, 6256, 6259, 6260, 6261,
      6262, 6263, 6265, 6266, 6267, 6271, 6273, 6275, 6278, 6280, 6281, 6282, 6289, 6290, 6293, 6294, 6296, 6303, 6306, 6308, 6310, 6312, 6314, 6316,
      6319, 6320, 6322, 6323, 6324, 6326, 6328, 6329, 6330, 6333, 6335, 6337, 6343, 6344, 6346, 6347, 6348, 6349, 6353, 6354, 6356, 6357, 6359, 6360,
      6362, 6364, 6365, 6368, 6371, 6373, 6374, 6377, 6381, 6382, 6383, 6386, 6388, 6389, 6390, 6393, 6394, 6395, 6396, 6397, 6398, 6399, 6402, 6404,
      6405, 6411, 6412, 6413, 6416, 6418, 6419, 6422, 6424, 6425, 6426, 6428, 6432, 6434, 6435, 6436, 6441, 6442, 6444, 6450, 6451, 6452, 6453, 6457,
      6459, 6460, 6461, 6465, 6470, 6472, 6474, 6475, 6476, 6478, 6479, 6482, 6483, 6485, 6491, 6494, 6495, 6497, 6499, 6501, 6502, 6503, 6504, 6505,
      6506, 6507, 6508, 6511, 6513, 6514, 6515, 6516, 6517, 6519, 6522, 6524, 6525, 6528, 6529, 6533, 6536, 6537, 6538, 6539, 6541, 6542, 6545, 6546,
      6547, 6552, 6558, 6560, 6563, 6567, 6569, 6572, 6573, 6579, 6580, 6581, 6585, 6588, 6592, 6593, 6596, 6597, 6598, 6605, 6607, 6610, 6611, 6613,
      6614, 6615, 6616, 6617, 6618, 6619, 6620, 6621, 6622, 6623, 6624, 6625, 6626, 6628, 6631, 6632, 6634, 6636, 6639, 6640, 6641, 6642, 6643, 6644,
      6648, 6649, 6653, 6654, 6655, 6657, 6658, 6659, 6660, 6663, 6665, 6666, 6669, 6670, 6671, 6672, 6674, 6676, 6679, 6680, 6681, 6682, 6685, 6687,
      6688, 6689, 6691, 6694, 6695, 6696, 6697, 6699, 6701, 6704, 6706, 6708, 6709, 6713, 6716, 6717, 6720
    ]),
    ('log_flood', ARRAY[
      6026, 6080, 6112, 6130, 6225, 6304, 6427, 6510, 6601, 6604
    ]),
    ('repeated_lines', ARRAY[
      5920, 5921
    ]),
    ('old_layout', ARRAY[
      5907, 5908, 5909, 5910, 5911, 5912, 5913, 5914, 5915, 5916
    ]),
    ('edit_without_failing_run', ARRAY[
      5928, 5929
    ]),
    ('python_form', ARRAY[
      5906, 5926, 5931
    ])
) AS v(rule, numbers)
JOIN public.corpus_uploads u ON u.corpus_seq = ANY (v.numbers)
WHERE u.format_version = 'r12.1-zip/1' AND u.created_at < TIMESTAMPTZ '2026-12-14 00:00+00'
ON CONFLICT (upload_id) DO NOTHING;

-- Training plan: as before (migration 20270101060000), plus: nothing of a held archive trains unless a person approved it.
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
           )) AS unscreened,
           (h.upload_id IS NOT NULL) AS held
    FROM public.corpus_uploads u
    LEFT JOIN tiers t ON t.user_id = u.uploaded_by
    LEFT JOIN flags f ON f.upload_id = u.id
    LEFT JOIN private.training_held_archives h ON h.upload_id = u.id AND h.released_at IS NULL
    WHERE NOT u.is_trashed AND u.corpus_seq IS NOT NULL AND u.status <> 'failed'
  ),
  decided AS MATERIALIZED (
    SELECT b.*, d.decision, d.reason
    FROM base b, pol,
    LATERAL (
      SELECT CASE
               WHEN b.unscreened THEN 'exclude'
               WHEN NOT (pol.p -> 'formats') ? b.fmt THEN 'exclude'
               WHEN b.held THEN 'exclude'
               WHEN (pol.p ->> 'exclude_flagged')::BOOLEAN AND b.flagged THEN 'exclude'
               WHEN NOT (pol.p -> 'unreviewed_tiers') ? b.tier THEN 'exclude'
               ELSE 'include' END AS decision,
             CASE
               WHEN b.unscreened THEN 'awaiting_server_check'
               WHEN NOT (pol.p -> 'formats') ? b.fmt THEN 'format_excluded'
               WHEN b.held THEN 'held_for_quality'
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
RESET lock_timeout;
