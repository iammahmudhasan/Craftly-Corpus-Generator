-- The numbers on Home and on top of Work (docs/decisions/0032): the whole company for the CEO, the
-- own people for a chief, nothing about others for a member. Safe to run twice.
SET lock_timeout = '3s';

CREATE INDEX IF NOT EXISTS idx_work_attendance_date ON public.work_attendance (attendance_date);

CREATE OR REPLACE FUNCTION public.workspace_today(p_tz TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today DATE := (now() AT TIME ZONE p_tz)::DATE;
  v_led UUID[];
BEGIN
  IF NOT (SELECT private.is_current_user_ceo()) THEN
    v_led := (SELECT private.led_member_ids());
    IF cardinality(v_led) = 0 THEN
      RETURN jsonb_build_object('scope', NULL);
    END IF;
    RETURN jsonb_build_object('scope', 'unit', 'people', cardinality(v_led),
      'present', (SELECT count(*) FROM public.work_attendance a WHERE a.attendance_date = v_today AND a.user_id = ANY (v_led)));
  END IF;
  RETURN (
    WITH people AS (
      SELECT pr.id, m.position_key, CASE WHEN p.unit = 'intelligence' THEN 'intelligence' ELSE p.department END AS unit,
             a.user_id IS NOT NULL AS present
      FROM public.profiles pr
      LEFT JOIN public.org_members m ON m.user_id = pr.id
      LEFT JOIN public.org_positions p ON p.key = m.position_key
      LEFT JOIN public.work_attendance a ON a.user_id = pr.id AND a.attendance_date = v_today
      WHERE m.dismissed_at IS NULL
    ), days AS (
      SELECT v_today - n AS day FROM generate_series(0, 8) n
    ), uploads AS (
      SELECT (u.created_at AT TIME ZONE p_tz)::DATE AS day, count(*) AS n
      FROM public.corpus_uploads u
      WHERE u.is_trashed = false AND u.status <> 'failed' AND u.created_at >= ((v_today - 8)::TIMESTAMP AT TIME ZONE p_tz)
      GROUP BY 1
    ), ideas AS (
      SELECT f.title, f.created_at FROM public.workspace_feedback f WHERE f.status IN ('open', 'in_review')
    )
    SELECT jsonb_build_object(
      'scope', 'all',
      'people', (SELECT count(*) FROM people),
      'present', (SELECT count(*) FROM people WHERE present),
      'units', (SELECT COALESCE(jsonb_agg(jsonb_build_object('key', g.unit, 'members', g.members, 'present', g.present) ORDER BY g.members DESC, g.unit), '[]'::JSONB)
                FROM (SELECT unit, count(*) AS members, count(*) FILTER (WHERE present) AS present FROM people WHERE unit IS NOT NULL GROUP BY unit) g),
      'uploads', (SELECT jsonb_agg(jsonb_build_object('day', d.day, 'count', COALESCE(u.n, 0)) ORDER BY d.day) FROM days d LEFT JOIN uploads u ON u.day = d.day),
      'unplaced', (SELECT count(*) FROM people WHERE position_key IS NULL),
      'join_requests', (SELECT count(*) FROM public.department_shift_requests r WHERE r.status = 'pending'),
      'feedback', (SELECT count(*) FROM ideas),
      'feedback_title', (SELECT i.title FROM ideas i ORDER BY i.created_at DESC LIMIT 1)
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.workspace_today(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_today(TEXT) TO authenticated, service_role;
