-- The head of a department leads it together with the chief (docs/decisions/0025): the same page, the same
-- numbers, and either of them decides on work and leave of the staff. A head's own requests go to the chief,
-- and nobody decides on their own. "Head of Security Team" is a staff position and not meant here.
SET lock_timeout = '3s';

CREATE OR REPLACE FUNCTION private.led_member_ids()
RETURNS UUID[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(array_agg(m.user_id), '{}')
  FROM public.org_members c
  JOIN public.org_positions cp ON cp.key = c.position_key AND cp.level IN ('chief', 'head')
  JOIN public.org_members m ON m.branch = c.branch AND m.user_id <> c.user_id
  JOIN public.org_positions mp ON mp.key = m.position_key AND mp.department = cp.department
    AND (mp.level = 'staff' OR (mp.level = 'head' AND cp.level = 'chief'))
  WHERE c.user_id = (SELECT auth.uid())
    AND COALESCE((SELECT auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    AND (SELECT private.conduct_signed((SELECT auth.uid())));
$$;
REVOKE ALL ON FUNCTION private.led_member_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.led_member_ids() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.led_intern_ids()
RETURNS UUID[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(array_agg(s.user_id), '{}')
  FROM private.org_seats c JOIN private.org_seats s ON s.side AND s.unit = c.unit AND s.branch = c.branch AND s.user_id <> c.user_id
  WHERE c.user_id = (SELECT auth.uid()) AND c.level IN ('chief', 'head')
    AND COALESCE((SELECT auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    AND (SELECT private.conduct_signed((SELECT auth.uid())));
$$;
REVOKE ALL ON FUNCTION private.led_intern_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.led_intern_ids() TO authenticated, service_role;

-- For the files of the work: the same people.
CREATE OR REPLACE FUNCTION private.leads_member(p_member TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT lower(p_member) = ANY ((SELECT private.led_member_ids())::TEXT[]);
$$;
REVOKE ALL ON FUNCTION private.leads_member(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.leads_member(TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.my_led_unit()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.department
  FROM public.org_members m JOIN public.org_positions p ON p.key = m.position_key AND p.level IN ('chief', 'head')
  WHERE m.user_id = (SELECT auth.uid()) AND m.dismissed_at IS NULL
    AND COALESCE((SELECT auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    AND (SELECT private.conduct_signed((SELECT auth.uid())));
$$;
REVOKE ALL ON FUNCTION private.my_led_unit() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.my_led_unit() TO authenticated, service_role;

-- Who hears of a request: the chief and the head, and the CEOs while neither can answer.
CREATE OR REPLACE FUNCTION private.org_approvers(p_user UUID, p_as_intern BOOLEAN DEFAULT false)
RETURNS UUID[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH able AS (
    SELECT DISTINCT f.user_id FROM auth.mfa_factors f WHERE f.status::TEXT = 'verified' AND f.user_id <> p_user
  ), leads AS (
    SELECT c.user_id
    FROM private.org_seats m
    JOIN private.org_seats c ON c.branch = m.branch AND c.unit = m.unit
      AND (c.level = 'chief' OR (c.level = 'head' AND m.level = 'staff'))
    JOIN able a ON a.user_id = c.user_id
    WHERE m.user_id = p_user AND m.side = p_as_intern AND m.level IN ('head', 'staff')
  )
  SELECT COALESCE(
    (SELECT array_agg(user_id) FROM leads),
    (SELECT array_agg(p.id) FROM public.profiles p JOIN able a ON a.user_id = p.id WHERE p.is_ceo),
    '{}'::UUID[]);
$$;
REVOKE ALL ON FUNCTION private.org_approvers(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
