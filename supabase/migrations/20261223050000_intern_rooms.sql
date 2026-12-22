-- A chat room for the interns of each department and side (docs/decisions/0034): the interns, their chief
-- and head, and the CEO while there is no chief. Somebody who is only an intern is not in the room of the
-- department, nor in the Security room; somebody permanent with an internship is in both.
SET lock_timeout = '3s';

CREATE OR REPLACE VIEW private.org_unit_members AS
  SELECT m.user_id, u.unit_key, p.level, m.interim
  FROM public.org_members m
  LEFT JOIN public.org_positions p ON p.key = m.position_key
  JOIN public.profiles pr ON pr.id = m.user_id
  CROSS JOIN LATERAL (VALUES
    (CASE WHEN p.level IN ('chairman', 'vice_chairman', 'director', 'ceo') THEN 'org:board' END),
    (CASE WHEN p.level IN ('ceo', 'chief') THEN 'org:ceo:' || m.branch END),
    (CASE WHEN p.level IN ('chief', 'head', 'staff') AND NOT m.intern THEN 'org:dept:' || p.department || ':' || m.branch END),
    (CASE WHEN p.level = 'ceo' OR (p.level = 'member' AND p.unit IS NULL) THEN 'org:members:' || m.branch END),
    (CASE WHEN (p.unit = 'security' AND NOT m.intern) OR p.key = 'operations_chief' THEN 'org:unit:security:' || m.branch END),
    (CASE WHEN p.unit = 'intelligence' OR p.level = 'ceo' THEN 'org:unit:intelligence:' || m.branch END),
    (CASE WHEN m.old_room AND (m.position_key IS NULL OR pr.is_ceo) THEN 'unit:executive_operations' END)
  ) AS u(unit_key)
  WHERE m.dismissed_at IS NULL AND u.unit_key IS NOT NULL
  UNION ALL
  SELECT s.user_id, u.unit_key, s.level, false
  FROM private.org_seats s
  JOIN private.org_seats o ON o.user_id = s.user_id AND NOT o.side
  JOIN public.profiles pr ON pr.id = s.user_id
  CROSS JOIN LATERAL (VALUES
    (CASE WHEN o.level NOT IN ('chief', 'head', 'staff') OR o.unit IS DISTINCT FROM s.unit THEN 'org:dept:' || s.unit || ':' || s.branch END),
    (CASE WHEN s.special = 'security' AND o.special IS DISTINCT FROM 'security' AND o.position_key <> 'operations_chief' THEN 'org:unit:security:' || s.branch END)
  ) AS u(unit_key)
  WHERE s.side AND u.unit_key IS NOT NULL
  UNION ALL
  SELECT s.user_id, 'org:interns:' || s.unit || ':' || s.branch, 'staff', false
  FROM private.org_seats s WHERE s.intern
  UNION ALL
  SELECT l.user_id, 'org:interns:' || r.unit || ':' || r.branch, l.level, l.interim
  FROM private.org_seats l
  JOIN (SELECT DISTINCT i.unit, i.branch FROM private.org_seats i WHERE i.intern) r ON r.branch = l.branch
  WHERE NOT l.side
    AND ((l.level IN ('chief', 'head') AND l.unit = r.unit)
      OR (l.level = 'ceo' AND NOT EXISTS (SELECT 1 FROM private.org_seats c WHERE c.level = 'chief' AND c.unit = r.unit AND c.branch = r.branch)))
    -- A head who is also an intern in the same department is listed once, as the intern.
    AND NOT EXISTS (SELECT 1 FROM private.org_seats x WHERE x.user_id = l.user_id AND x.intern AND x.unit = r.unit);
REVOKE ALL ON private.org_unit_members FROM PUBLIC, anon, authenticated;
