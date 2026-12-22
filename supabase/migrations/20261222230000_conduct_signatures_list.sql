-- Who has signed the Code of Conduct, who came in without signing, and who has not come in yet.
-- For the Chairman and the CEOs. Documents are not part of the list: they still open one by one
-- through open_member_identity, which writes each opening down.
SET lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.conduct_people(
  p_search TEXT DEFAULT '', p_filter TEXT DEFAULT 'signed', p_limit INTEGER DEFAULT 50, p_offset INTEGER DEFAULT 0)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_like TEXT := '%' || replace(replace(replace(left(trim(COALESCE(p_search, '')), 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_now INTEGER := (SELECT max(v.version) FROM public.conduct_versions v);
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    RAISE EXCEPTION 'Only the CEO can see who has signed' USING ERRCODE = '42501';
  END IF;
  RETURN (
    WITH seen AS (
      SELECT s.user_id, max(COALESCE(s.refreshed_at AT TIME ZONE 'UTC', s.created_at)) AS at FROM auth.sessions s GROUP BY s.user_id
    ), opened AS (
      SELECT l.member_id, max(l.opened_at) AS at FROM public.identity_access_log l GROUP BY l.member_id
    ), everyone AS (
      SELECT pr.id, COALESCE(NULLIF(trim(pr.full_name), ''), split_part(COALESCE(pr.email, ''), '@', 1)) AS name, pr.email, pr.avatar_url,
             pr.position_title AS title, pr.created_at AS joined_at, m.position_key, m.branch, COALESCE(m.interim, false) AS interim,
             CASE WHEN m.position_key = 'member' THEN 'member' WHEN m.position_key IS NOT NULL THEN 'placed' ELSE 'waiting' END AS status,
             c.version AS signed_version, c.signed_at, c.legal_name, c.id_kind,
             GREATEST(u.last_sign_in_at, seen.at) AS last_seen_at, opened.at AS opened_at,
             CASE WHEN c.version = v_now THEN 'signed' WHEN u.last_sign_in_at IS NOT NULL THEN 'unsigned' ELSE 'never' END AS signing
      FROM public.profiles pr
      JOIN auth.users u ON u.id = pr.id
      LEFT JOIN public.org_members m ON m.user_id = pr.id
      LEFT JOIN seen ON seen.user_id = pr.id
      LEFT JOIN opened ON opened.member_id = pr.id
      LEFT JOIN LATERAL (SELECT x.version, x.signed_at, x.legal_name, x.id_kind FROM public.conduct_signatures x
                         WHERE x.user_id = pr.id ORDER BY x.version DESC LIMIT 1) c ON true
      -- Applicants still held at the door are on the New tab.
      WHERE m.dismissed_at IS NULL AND (u.banned_until IS NULL OR u.banned_until < now())
    ), found AS (
      SELECT * FROM everyone e
      WHERE e.signing = p_filter AND (e.name ILIKE v_like OR e.email ILIKE v_like OR e.title ILIKE v_like OR e.legal_name ILIKE v_like)
    )
    SELECT jsonb_build_object(
      'version', v_now,
      'total', (SELECT count(*) FROM found),
      'counts', (SELECT jsonb_build_object('signed', count(*) FILTER (WHERE signing = 'signed'), 'unsigned', count(*) FILTER (WHERE signing = 'unsigned'),
                   'never', count(*) FILTER (WHERE signing = 'never')) FROM everyone),
      'rows', (SELECT COALESCE(jsonb_agg(to_jsonb(f) ORDER BY f.signed_at DESC NULLS LAST, f.last_seen_at DESC NULLS LAST, f.id), '[]'::JSONB)
               FROM (SELECT * FROM found ORDER BY signed_at DESC NULLS LAST, last_seen_at DESC NULLS LAST, id
                     LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200) OFFSET GREATEST(COALESCE(p_offset, 0), 0)) f)
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.conduct_people(TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.conduct_people(TEXT, TEXT, INTEGER, INTEGER) TO authenticated;
