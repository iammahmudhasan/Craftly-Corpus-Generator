-- Handbooks per position (docs/decisions/0049): the website shows a member the handbook of the position
-- they hold and of an internship next to it, so the caller's own position also names the internship.
-- Only the caller's own row is read. Safe to run twice.
SET lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.my_position()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object('key', p.key, 'title', p.title, 'level', p.level, 'department', p.department, 'branch', m.branch,
                            'intern', COALESCE(m.intern, false), 'side_key', m.side_position_key)
  FROM public.org_members m JOIN public.org_positions p ON p.key = m.position_key
  WHERE m.user_id = (SELECT auth.uid());
$$;
REVOKE ALL ON FUNCTION public.my_position() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_position() TO authenticated;
