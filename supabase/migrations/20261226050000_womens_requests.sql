-- While a department has no female chief who can answer, its male chief and head answer women's requests too
-- (docs/decisions/0044). A female head keeps seeing them. With a female chief they are hers again by themselves.
SET lock_timeout = '3s';

CREATE OR REPLACE FUNCTION private.join_request_leads(p_requester UUID, p_department TEXT, p_branch TEXT, p_as_intern BOOLEAN)
RETURNS UUID[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH able AS (
    SELECT c.user_id, c.level, c.branch
    FROM private.org_seats c
    WHERE c.unit = p_department AND c.level IN ('chief', 'head') AND NOT c.side
      AND c.user_id <> p_requester
      AND private.conduct_signed(c.user_id)
      AND EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = c.user_id AND f.status::TEXT = 'verified')
  )
  SELECT COALESCE(array_agg(a.user_id ORDER BY a.level, a.user_id), '{}')
  FROM able a
  WHERE (p_branch IS NULL OR a.branch = p_branch
      OR (p_branch = 'female' AND NOT EXISTS (SELECT 1 FROM able w WHERE w.level = 'chief' AND w.branch = 'female')))
    AND (p_as_intern OR NOT EXISTS (
      SELECT 1 FROM private.org_seats o JOIN public.org_positions p ON p.key = o.position_key
      WHERE o.user_id = p_requester AND NOT o.side AND (o.level NOT IN ('staff', 'member') OR p.single_seat OR o.special = 'intelligence')));
$$;
REVOKE ALL ON FUNCTION private.join_request_leads(UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
