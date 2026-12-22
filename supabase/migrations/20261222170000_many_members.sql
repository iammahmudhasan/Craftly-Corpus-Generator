-- Many members at once (docs/decisions/0026): the reads every open page makes cost the same with
-- 5,000 members as with 20. Measured with scripts/local-staging/workspace-load.sh. Safe to run twice.
SET lock_timeout = '3s';

-- 1. Work and leave. The rule asked "is the caller this member's chief?" once per stored row; with
-- 100,000 tasks one page took over 30 seconds. Now the chief's people are looked up once per query.
CREATE OR REPLACE FUNCTION private.led_member_ids()
RETURNS UUID[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(array_agg(m.user_id), '{}')
  FROM public.org_members c
  JOIN public.org_positions cp ON cp.key = c.position_key AND cp.level = 'chief'
  JOIN public.org_members m ON m.branch = c.branch
  JOIN public.org_positions mp ON mp.key = m.position_key AND mp.department = cp.department AND mp.level IN ('head', 'staff')
  WHERE c.user_id = (SELECT auth.uid())
    AND COALESCE((SELECT auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    AND (SELECT private.conduct_signed((SELECT auth.uid())));
$$;
REVOKE ALL ON FUNCTION private.led_member_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.led_member_ids() TO authenticated, service_role;

ALTER POLICY "Members read own work tasks, chiefs their unit, CEO all" ON public.work_tasks
  USING ((SELECT auth.uid()) = submitted_by OR (SELECT private.is_current_user_ceo()) OR submitted_by = ANY ((SELECT private.led_member_ids())::UUID[]));
ALTER POLICY "Chiefs review their unit's work tasks, CEO all" ON public.work_tasks
  USING ((SELECT private.is_current_user_ceo()) OR submitted_by = ANY ((SELECT private.led_member_ids())::UUID[]))
  WITH CHECK ((SELECT private.is_current_user_ceo()) OR submitted_by = ANY ((SELECT private.led_member_ids())::UUID[]));
ALTER POLICY "Members read own leave, chiefs their unit, CEO all" ON public.work_leave_requests
  USING ((SELECT auth.uid()) = requester_id OR (SELECT private.is_current_user_ceo()) OR requester_id = ANY ((SELECT private.led_member_ids())::UUID[]));
ALTER POLICY "Chiefs decide their unit's leave, CEO all, requester cancels" ON public.work_leave_requests
  USING (
    (SELECT private.is_current_user_ceo())
    OR (status = 'pending' AND ((SELECT auth.uid()) = requester_id OR requester_id = ANY ((SELECT private.led_member_ids())::UUID[])))
  )
  WITH CHECK (
    (SELECT private.is_current_user_ceo())
    OR ((SELECT auth.uid()) = requester_id AND status = 'cancelled')
    OR (status IN ('approved', 'declined') AND requester_id = ANY ((SELECT private.led_member_ids())::UUID[]))
  );
CREATE INDEX IF NOT EXISTS idx_work_tasks_created ON public.work_tasks (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_work_tasks_open ON public.work_tasks (created_at DESC) WHERE status IN ('submitted', 'in_review');
CREATE INDEX IF NOT EXISTS idx_work_leave_requests_created ON public.work_leave_requests (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_work_leave_requests_pending ON public.work_leave_requests (created_at DESC) WHERE status = 'pending';

-- 2. Chat rooms: who is in which, in one place, read as a set instead of one call per member.
CREATE OR REPLACE VIEW private.org_unit_members AS
  SELECT m.user_id, u.unit_key, p.level, m.interim
  FROM public.org_members m
  LEFT JOIN public.org_positions p ON p.key = m.position_key
  JOIN public.profiles pr ON pr.id = m.user_id
  CROSS JOIN LATERAL (VALUES
    (CASE WHEN p.level IN ('chairman', 'vice_chairman', 'director', 'ceo') THEN 'org:board' END),
    (CASE WHEN p.level IN ('ceo', 'chief') THEN 'org:ceo:' || m.branch END),
    (CASE WHEN p.level IN ('chief', 'head', 'staff') THEN 'org:dept:' || p.department || ':' || m.branch END),
    (CASE WHEN p.level IN ('ceo', 'member') THEN 'org:members:' || m.branch END),
    (CASE WHEN m.old_room AND (m.position_key IS NULL OR pr.is_ceo) THEN 'unit:executive_operations' END)
  ) AS u(unit_key)
  WHERE m.dismissed_at IS NULL AND u.unit_key IS NOT NULL;
REVOKE ALL ON private.org_unit_members FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.org_unit_keys(p_user UUID)
RETURNS SETOF TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT v.unit_key FROM private.org_unit_members v WHERE v.user_id = p_user;
$$;

CREATE OR REPLACE FUNCTION private.my_chat_unit_keys()
RETURNS TEXT[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(array_agg(k), '{}') FROM private.org_unit_keys((SELECT auth.uid())) k
  WHERE (SELECT private.conduct_signed((SELECT auth.uid())));
$$;
REVOKE ALL ON FUNCTION private.my_chat_unit_keys() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.my_chat_unit_keys() TO authenticated, service_role;

ALTER POLICY "Authorized unit members read unit chat messages" ON public.unit_chat_messages
  USING (unit_key = ANY ((SELECT private.my_chat_unit_keys())::TEXT[]));

-- The caller's rooms. A large room lists its first 100 people; "count" is everyone.
CREATE OR REPLACE FUNCTION public.my_chat_units()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH ranked AS (
    SELECT v.unit_key, v.user_id, pr.avatar_url, COALESCE(NULLIF(trim(pr.full_name), ''), 'Member') AS name, pr.position_title AS title,
           count(*) OVER (PARTITION BY v.unit_key) AS people,
           row_number() OVER (PARTITION BY v.unit_key ORDER BY
             CASE v.level WHEN 'chairman' THEN 1 WHEN 'vice_chairman' THEN 2 WHEN 'director' THEN 3 WHEN 'ceo' THEN 4
                          WHEN 'chief' THEN 5 WHEN 'head' THEN 6 WHEN 'staff' THEN 7 ELSE 8 END, v.interim, pr.full_name, v.user_id) AS place
    FROM private.org_unit_members v
    JOIN public.profiles pr ON pr.id = v.user_id
    WHERE v.unit_key = ANY ((SELECT private.my_chat_unit_keys())::TEXT[])
  ), units AS (
    SELECT unit_key, max(people) AS people,
           jsonb_agg(jsonb_build_object('id', user_id, 'name', name, 'title', title, 'avatar_url', avatar_url) ORDER BY place) AS members
    FROM ranked WHERE place <= 100 GROUP BY unit_key
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('unit_key', unit_key, 'count', people, 'members', members)
    ORDER BY CASE WHEN unit_key = 'org:board' THEN 1 WHEN unit_key LIKE 'org:ceo:%' THEN 2 WHEN unit_key LIKE 'org:dept:%' THEN 3 WHEN unit_key LIKE 'org:members:%' THEN 4 ELSE 5 END), '[]'::JSONB)
  FROM units;
$$;

-- 3. "Seen": one row per member and room. Before, each reader rewrote every message, and each rewrite
-- was sent to every open page: 50 readers made 2,500 deliveries out of one message.
CREATE TABLE IF NOT EXISTS public.unit_chat_reads (
  unit_key TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (unit_key, user_id)
);
CREATE INDEX IF NOT EXISTS idx_unit_chat_reads_seen ON public.unit_chat_reads (unit_key, seen_at);
CREATE INDEX IF NOT EXISTS idx_unit_chat_reads_user ON public.unit_chat_reads (user_id);
ALTER TABLE public.unit_chat_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.unit_chat_reads FROM PUBLIC, anon, authenticated;
INSERT INTO public.unit_chat_reads (unit_key, user_id, seen_at)
SELECT m.unit_key, s.id, max(m.created_at)
FROM public.unit_chat_messages m CROSS JOIN LATERAL unnest(m.seen_by) AS s(id)
JOIN public.profiles p ON p.id = s.id
WHERE NOT EXISTS (SELECT 1 FROM public.unit_chat_reads)
GROUP BY 1, 2;

CREATE OR REPLACE FUNCTION public.mark_unit_chat_seen(target_unit_key TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT private.can_use_chat_unit(target_unit_key) THEN
    RETURN 0;
  END IF;
  INSERT INTO public.unit_chat_reads (unit_key, user_id) VALUES (target_unit_key, auth.uid())
  ON CONFLICT (unit_key, user_id) DO UPDATE SET seen_at = now();
  RETURN 1;
END;
$$;

-- A small answer an open room asks for: did a message change, and who saw the caller's last ones.
-- It keeps a room current when the live connection is missing or dropped messages.
CREATE OR REPLACE FUNCTION public.unit_chat_state(p_unit_key TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.can_use_chat_unit(p_unit_key) THEN
    RAISE EXCEPTION 'Not your unit' USING ERRCODE = '42501';
  END IF;
  RETURN (
    WITH latest AS (
      SELECT m.id, m.sender_id, m.created_at, m.updated_at FROM public.unit_chat_messages m
      WHERE m.unit_key = p_unit_key ORDER BY m.created_at DESC LIMIT 200
    ), own AS (
      SELECT l.id, l.created_at FROM latest l WHERE l.sender_id = auth.uid() ORDER BY l.created_at DESC LIMIT 20
    )
    SELECT jsonb_build_object(
      'marker', (SELECT count(*)::TEXT || ':' || COALESCE(max(l.updated_at)::TEXT, '') FROM latest l),
      'seen', (SELECT COALESCE(jsonb_object_agg(o.id, (SELECT count(*) FROM public.unit_chat_reads r
                 WHERE r.unit_key = p_unit_key AND r.seen_at >= o.created_at AND r.user_id <> auth.uid())), '{}'::JSONB) FROM own o))
  );
END;
$$;
REVOKE ALL ON FUNCTION public.unit_chat_state(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unit_chat_state(TEXT) TO authenticated;

-- 4. Every open page held a live connection for these tables (the plan allows 200), and every change
-- was checked against every open page. The pages now reload them when a notification arrives.
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['profiles', 'work_tasks', 'work_attendance', 'work_leave_requests'] LOOP
    IF EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime DROP TABLE public.%I', t);
    END IF;
  END LOOP;
END;
$$;

-- 5. The structure page lists at most 30 holders of one position and side; "more" has the rest as a number.
CREATE OR REPLACE FUNCTION public.org_chart()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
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
        'department', p.department, 'team', p.team, 'single_seat', p.single_seat) ORDER BY p.sort, p.title)
      FROM public.org_positions p),
    'people', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', h.user_id, 'name', h.name, 'avatar_url', h.avatar_url,
        'position_key', h.position_key, 'branch', h.branch, 'interim', h.interim) ORDER BY h.interim, h.name), '[]'::JSONB)
      FROM held h WHERE h.place <= 30),
    'more', (SELECT COALESCE(jsonb_agg(jsonb_build_object('position_key', h.position_key, 'branch', h.branch, 'count', h.total - 30)), '[]'::JSONB)
      FROM held h WHERE h.place = 31)
  ));
END;
$$;

-- 6. The sign-up list grew with every decision of the month; now all that wait (1,000 at a time) and the last 200 decided.
CREATE OR REPLACE FUNCTION public.list_signup_requests()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (SELECT private.is_current_user_admin()) THEN
    RAISE EXCEPTION 'Only admins can review sign-ups' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'user_id', r.user_id,
      'email', r.email,
      'full_name', r.full_name,
      'requested_at', r.requested_at,
      'status', r.status,
      'decided_at', r.decided_at,
      'email_verified', EXISTS (
        SELECT 1 FROM public.member_verified_emails v WHERE v.user_id = u.id AND v.email = lower(u.email)
      )
    ) ORDER BY (r.status = 'pending') DESC, r.requested_at DESC)
    FROM (
      (SELECT * FROM public.signup_requests w WHERE w.status = 'pending' ORDER BY w.requested_at LIMIT 1000)
      UNION ALL
      (SELECT * FROM public.signup_requests d WHERE d.status <> 'pending' AND d.decided_at > now() - interval '30 days' ORDER BY d.decided_at DESC LIMIT 200)
    ) r
    LEFT JOIN auth.users u ON u.id = r.user_id
  ), '[]'::JSONB);
END;
$$;

-- 7. Old notifications were searched for on every new one; once a day is enough.
CREATE OR REPLACE FUNCTION public.record_user_notifications(
  p_user_ids UUID[], p_kind TEXT, p_title TEXT, p_body TEXT, p_url TEXT, p_tag TEXT,
  p_dedupe_hours INTEGER DEFAULT 0
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  inserted INTEGER;
BEGIN
  INSERT INTO public.user_notifications (user_id, kind, title, body, url, tag)
  SELECT p.id, coalesce(nullif(p_kind, ''), 'general'), left(p_title, 200), left(coalesce(p_body, ''), 1000),
         CASE WHEN p_url LIKE '/%' THEN p_url ELSE '/' END, p_tag
  FROM public.profiles p
  WHERE (p_user_ids IS NULL OR p.id = ANY (p_user_ids))
    AND NOT (coalesce(p_dedupe_hours, 0) > 0 AND EXISTS (
      SELECT 1 FROM public.user_notifications n
      WHERE n.user_id = p.id AND n.tag IS NOT DISTINCT FROM p_tag
        AND n.title = left(p_title, 200) AND n.body = left(coalesce(p_body, ''), 1000)
        AND n.created_at > now() - make_interval(hours => p_dedupe_hours)
    ));
  GET DIAGNOSTICS inserted = ROW_COUNT;
  RETURN inserted;
END;
$$;
SELECT cron.schedule('notification-cleanup', '41 2 * * *', $$DELETE FROM public.user_notifications WHERE created_at < now() - interval '90 days'$$);
