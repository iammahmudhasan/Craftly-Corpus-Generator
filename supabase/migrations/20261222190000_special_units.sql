-- Special units (docs/decisions/0028): the Specialized Security Team inside Operations, and the
-- Specialized Intelligence Team, which belongs to no department and answers to the CEO.
SET lock_timeout = '3s';

ALTER TABLE public.org_positions ADD COLUMN IF NOT EXISTS unit TEXT CHECK (unit IN ('security', 'intelligence'));

-- Security is Operations staff: the COO of the side leads it and approves its work and leave.
-- Intelligence has the level of a plain Member: no department and no chief, so the CEO decides.
INSERT INTO public.org_positions (key, title, level, department, team, single_seat, sort, unit) VALUES
  ('operations_security_team_lead', 'Security Team Lead', 'staff', 'operations', 'Specialized Security Team', true, 66, 'security'),
  ('operations_security_team_member', 'Security Team Member', 'staff', 'operations', 'Specialized Security Team', false, 67, 'security'),
  ('intelligence_team_lead', 'Intelligence Team Lead', 'member', NULL, 'Specialized Intelligence Team', true, 47, 'intelligence'),
  ('intelligence_team_member', 'Intelligence Team Member', 'member', NULL, 'Specialized Intelligence Team', false, 48, 'intelligence')
ON CONFLICT (key) DO NOTHING;

-- Each unit has a room of its own per side: Security with the COO, Intelligence with the CEO.
CREATE OR REPLACE VIEW private.org_unit_members AS
  SELECT m.user_id, u.unit_key, p.level, m.interim
  FROM public.org_members m
  LEFT JOIN public.org_positions p ON p.key = m.position_key
  JOIN public.profiles pr ON pr.id = m.user_id
  CROSS JOIN LATERAL (VALUES
    (CASE WHEN p.level IN ('chairman', 'vice_chairman', 'director', 'ceo') THEN 'org:board' END),
    (CASE WHEN p.level IN ('ceo', 'chief') THEN 'org:ceo:' || m.branch END),
    (CASE WHEN p.level IN ('chief', 'head', 'staff') THEN 'org:dept:' || p.department || ':' || m.branch END),
    (CASE WHEN p.level = 'ceo' OR (p.level = 'member' AND p.unit IS NULL) THEN 'org:members:' || m.branch END),
    (CASE WHEN p.unit = 'security' OR p.key = 'operations_chief' THEN 'org:unit:security:' || m.branch END),
    (CASE WHEN p.unit = 'intelligence' OR p.level = 'ceo' THEN 'org:unit:intelligence:' || m.branch END),
    (CASE WHEN m.old_room AND (m.position_key IS NULL OR pr.is_ceo) THEN 'unit:executive_operations' END)
  ) AS u(unit_key)
  WHERE m.dismissed_at IS NULL AND u.unit_key IS NOT NULL;
REVOKE ALL ON private.org_unit_members FROM PUBLIC, anon, authenticated;

-- As before, plus the unit of a position.
CREATE OR REPLACE FUNCTION public.org_chart()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles me WHERE me.id = auth.uid())
     OR EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = auth.uid() AND m.dismissed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Members only' USING ERRCODE = '42501';
  END IF;
  RETURN (WITH held AS (
    SELECT m.user_id, COALESCE(NULLIF(trim(pr.full_name), ''), 'Member') AS name, pr.avatar_url, m.position_key, m.branch, m.interim,
           row_number() OVER (PARTITION BY m.position_key, m.branch ORDER BY m.interim, pr.full_name, m.user_id) AS place,
           count(*) OVER (PARTITION BY m.position_key, m.branch) AS total
    FROM public.org_members m JOIN public.profiles pr ON pr.id = m.user_id WHERE m.position_key IS NOT NULL
  ) SELECT jsonb_build_object(
    'can_manage', (SELECT private.is_current_user_ceo()),
    'positions', (SELECT jsonb_agg(jsonb_build_object('key', p.key, 'title', p.title, 'level', p.level,
        'department', p.department, 'team', p.team, 'unit', p.unit, 'single_seat', p.single_seat) ORDER BY p.sort, p.title)
      FROM public.org_positions p),
    'people', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', h.user_id, 'name', h.name, 'avatar_url', h.avatar_url,
        'position_key', h.position_key, 'branch', h.branch, 'interim', h.interim) ORDER BY h.interim, h.name), '[]'::JSONB)
      FROM held h WHERE h.place <= 30),
    'more', (SELECT COALESCE(jsonb_agg(jsonb_build_object('position_key', h.position_key, 'branch', h.branch, 'count', h.total - 30)), '[]'::JSONB)
      FROM held h WHERE h.place = 31)
  ));
END;
$function$;
