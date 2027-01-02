-- SQL checks of the apps a member connects (docs/decisions/0086), on local staging. Rolled back.
BEGIN;
CREATE FUNCTION pg_temp.hash(p TEXT) RETURNS TEXT LANGUAGE sql AS $$ SELECT encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;
-- As the website asks: the member, with their session.
CREATE FUNCTION pg_temp.page(p_user UUID, p_sql TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE v_out TEXT; v_hint TEXT;
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'session_id', p_user, 'role', 'authenticated', 'aal', 'aal2')::TEXT, true);
  BEGIN
    SET LOCAL ROLE authenticated;
    EXECUTE p_sql INTO v_out;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT;
    v_out := SQLSTATE || ' ' || COALESCE(v_hint, '');
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN v_out;
END $$;
-- As the edge function asks.
CREATE FUNCTION pg_temp.server(p_sql TEXT) RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE v_out JSONB;
BEGIN
  SET LOCAL ROLE service_role;
  EXECUTE p_sql INTO v_out;
  ASSERT current_user = 'service_role' AND COALESCE(current_setting('request.jwt.claims', true), '') = '', 'the call left somebody else behind: ' || current_user;
  RESET ROLE;
  RETURN v_out;
END $$;
CREATE FUNCTION pg_temp.tool(p_token TEXT, p_tool TEXT, p_args JSONB DEFAULT '{}') RETURNS JSONB LANGUAGE sql AS $$
  SELECT pg_temp.server(format('SELECT public.app_tool(%L, %L, %L)', pg_temp.hash(p_token), p_tool, p_args)) $$;
CREATE FUNCTION pg_temp.ask(p_user UUID, p_scope TEXT, p_client TEXT DEFAULT 'https://claude.ai/oauth/mcp-oauth-client-metadata', p_redirect TEXT DEFAULT 'https://claude.ai/api/mcp/auth_callback', p_method TEXT DEFAULT 'S256') RETURNS TEXT LANGUAGE sql AS $$
  SELECT pg_temp.page(p_user, format('SELECT public.connect_request(%L, %L, %L, %L, %L)', p_client, p_redirect, p_scope, repeat('c', 43), p_method)) $$;
CREATE FUNCTION pg_temp.say_yes(p_user UUID, p_scopes TEXT, p_client TEXT DEFAULT 'https://claude.ai/oauth/mcp-oauth-client-metadata', p_redirect TEXT DEFAULT 'https://claude.ai/api/mcp/auth_callback') RETURNS TEXT LANGUAGE sql AS $$
  SELECT pg_temp.page(p_user, format('SELECT public.connect_app(%L, %L, %L, %L, %L, %L, %L)', p_client, p_redirect, '', repeat('c', 43), 'S256', string_to_array(p_scopes, ' '), 'Asia/Dhaka')) $$;
CREATE FUNCTION pg_temp.take(p_code TEXT, p_name TEXT, p_challenge TEXT DEFAULT repeat('c', 43), p_client TEXT DEFAULT 'https://claude.ai/oauth/mcp-oauth-client-metadata', p_redirect TEXT DEFAULT 'https://claude.ai/api/mcp/auth_callback') RETURNS JSONB LANGUAGE sql AS $$
  SELECT pg_temp.server(format('SELECT public.app_take_code(%L, %L, %L, %L, %L, %L)', pg_temp.hash(p_code), p_client, p_redirect, p_challenge, pg_temp.hash(p_name || ' access'), pg_temp.hash(p_name || ' refresh'))) $$;
CREATE FUNCTION pg_temp.renew(p_old TEXT, p_name TEXT, p_client TEXT DEFAULT 'https://claude.ai/oauth/mcp-oauth-client-metadata') RETURNS JSONB LANGUAGE sql AS $$
  SELECT pg_temp.server(format('SELECT public.app_renew(%L, %L, %L, %L)', pg_temp.hash(p_old || ' refresh'), p_client, pg_temp.hash(p_name || ' access'), pg_temp.hash(p_name || ' refresh'))) $$;
-- A connected member: the token is '<name> access'.
CREATE FUNCTION pg_temp.connect(p_user UUID, p_name TEXT, p_scopes TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE v_code TEXT := pg_temp.say_yes(p_user, p_scopes);
BEGIN
  ASSERT v_code LIKE 'cwc\_%', 'not connected: ' || v_code;
  ASSERT pg_temp.take(v_code, p_name) ->> 'scope' = p_scopes, 'other scopes';
END $$;
CREATE FUNCTION pg_temp.person(p_position TEXT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v_id UUID := gen_random_uuid();
BEGIN
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO auth.users(id, email, email_confirmed_at, encrypted_password) VALUES (v_id, v_id || '@example.org', now(), 'old');
  INSERT INTO public.profiles(id, email, full_name) VALUES (v_id, v_id || '@example.org', 'Person ' || v_id) ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name;
  INSERT INTO public.org_members(user_id, position_key, branch) VALUES (v_id, p_position, 'male') ON CONFLICT (user_id) DO UPDATE SET position_key = EXCLUDED.position_key, branch = EXCLUDED.branch;
  UPDATE public.profiles p SET department = o.department FROM public.org_positions o WHERE p.id = v_id AND o.key = p_position;
  INSERT INTO public.conduct_signatures(user_id, version, body_sha256, legal_name, signature_path) SELECT v_id, max(version), 'x', 'Person', 'x' FROM public.conduct_versions HAVING max(version) IS NOT NULL ON CONFLICT DO NOTHING;
  INSERT INTO auth.mfa_factors(id, user_id, status, factor_type, created_at) VALUES (v_id, v_id, 'verified', 'totp', now() - interval '30 days');
  INSERT INTO auth.sessions(id, user_id, aal, factor_id, created_at) VALUES (v_id, v_id, 'aal2', v_id, now() - interval '2 hours');
  INSERT INTO auth.mfa_amr_claims(session_id, authentication_method, created_at, updated_at) VALUES (v_id, 'totp', now() - interval '2 hours', now() - interval '1 minute');
  RETURN v_id;
END $$;

-- 1. The page where somebody says yes, and the code that comes of it.
DO $$
DECLARE
  v_me UUID := pg_temp.person('marketing_member'); v_head UUID := pg_temp.person('marketing_head'); v_code TEXT; v_got JSONB; v_bad TEXT;
BEGIN
  v_got := pg_temp.ask(v_me, '')::JSONB;
  ASSERT v_got = '{"app":"Claude","says":"Claude","place":"known","days":90,"scopes":["workspace:read","workspace:write"]}', 'a member: ' || v_got::TEXT;
  ASSERT pg_temp.ask(v_me, 'workspace:read team:manage something')::JSONB -> 'scopes' = '["workspace:read"]', 'the team is not offered to a member';
  v_got := pg_temp.ask(v_head, '')::JSONB;
  ASSERT v_got ->> 'days' = '30' AND v_got -> 'scopes' ? 'team:manage', 'a head: ' || v_got::TEXT;
  v_got := pg_temp.ask(v_me, '', 'https://claude.ai/oauth/claude-code-client-metadata', 'http://127.0.0.1:51812/callback')::JSONB;
  ASSERT v_got ->> 'app' = 'Claude Code' AND v_got ->> 'place' = 'computer', 'on a computer, whatever the port: ' || v_got::TEXT;
  -- Addresses that are not the ones the app named, or look like one of them.
  FOREACH v_bad IN ARRAY ARRAY['https://claude.ai/other', 'https://claude.ai.evil.test/api/mcp/auth_callback', 'https://claude.ai@evil.test/api/mcp/auth_callback', 'http://claude.ai/api/mcp/auth_callback', 'https://evil.test/',
      'https://claude.ai/api/mcp/auth_callback#x', 'https://claude.ai/api/mcp/auth_callback?next=evil', 'https://claude.ai\@evil.test/', 'http://localhost/callback', 'http://127.0.0.1.evil.test/callback', 'javascript:alert(1)', ''] LOOP
    ASSERT pg_temp.ask(v_me, '', p_redirect => v_bad) = '22023 bad_client', 'taken: ' || v_bad;
  END LOOP;
  ASSERT pg_temp.ask(v_me, '', 'https://claude.ai/oauth/claude-code-client-metadata', 'http://127.0.0.1:51812/other') = '22023 bad_client';
  ASSERT pg_temp.ask(v_me, '', 'https://claude.ai/oauth/claude-code-client-metadata', 'http://127.0.0.1:1@evil.test/callback') = '22023 bad_client';
  ASSERT pg_temp.ask(v_me, '', 'nobody') = '22023 bad_client';
  ASSERT pg_temp.ask(v_me, '', p_method => 'plain') = '22023 bad_request', 'only S256';

  -- It is a big action: an old code is not enough.
  UPDATE auth.mfa_amr_claims SET updated_at = now() - interval '16 minutes' WHERE session_id = v_me;
  ASSERT pg_temp.say_yes(v_me, 'workspace:read') = 'PT428 confirm_needed';
  UPDATE auth.mfa_amr_claims SET updated_at = now() WHERE session_id = v_me;
  -- Nobody gives what they do not have.
  ASSERT pg_temp.say_yes(v_me, 'team:manage') = '22023 ';
  v_code := pg_temp.say_yes(v_me, 'workspace:read team:manage');
  ASSERT NOT EXISTS (SELECT 1 FROM private.app_codes WHERE code_hash = v_code), 'the code itself is not kept';
  ASSERT pg_temp.take(v_code, 'a') ->> 'scope' = 'workspace:read';
  ASSERT EXISTS (SELECT 1 FROM public.user_notifications n WHERE n.user_id = v_me AND n.kind = 'security' AND n.title = 'Claude was connected to your account'), 'the member is told';
  ASSERT pg_temp.tool('a access', 'get_my_day') ? 'result';
  -- The code a second time: what came of it ends, for both.
  ASSERT pg_temp.take(v_code, 'b') IS NULL;
  ASSERT pg_temp.tool('a access', 'get_my_day') = '{"refused":"ended"}' AND pg_temp.renew('a', 'c') IS NULL;
  ASSERT (SELECT ended_why FROM private.app_connections WHERE user_id = v_me) = 'code_twice';
  -- A wrong proof burns the code; so do another app, another address and five minutes.
  FOR v_bad IN SELECT * FROM unnest(ARRAY['proof', 'client', 'address', 'late']) LOOP
    v_code := pg_temp.say_yes(v_me, 'workspace:read');
    IF v_bad = 'late' THEN UPDATE private.app_codes SET created_at = now() - interval '6 minutes' WHERE used_at IS NULL; END IF;
    ASSERT CASE v_bad WHEN 'proof' THEN pg_temp.take(v_code, 'd', repeat('x', 43)) WHEN 'client' THEN pg_temp.take(v_code, 'd', p_client => 'https://claude.ai/oauth/claude-code-client-metadata')
      WHEN 'address' THEN pg_temp.take(v_code, 'd', p_redirect => 'https://claude.ai/other') ELSE pg_temp.take(v_code, 'd') END IS NULL, v_bad;
    ASSERT pg_temp.take(v_code, 'd') IS NULL, 'burned: ' || v_bad;
  END LOOP;
  ASSERT pg_temp.take('cwc_nothing', 'd') IS NULL;
END $$;

-- 2. Every tool, and what it may not do.
DO $$
DECLARE
  v_me UUID := pg_temp.person('marketing_member'); v_head UUID := pg_temp.person('marketing_head'); v_far UUID := pg_temp.person('finance_chief'); v_today DATE := (now() AT TIME ZONE 'Asia/Dhaka')::DATE;
  v_got JSONB; v_work TEXT; v_leave TEXT; v_id UUID;
BEGIN
  PERFORM pg_temp.connect(v_me, 'me', 'workspace:read workspace:write');
  PERFORM pg_temp.connect(v_head, 'head', 'workspace:read workspace:write team:manage');
  PERFORM pg_temp.connect(v_far, 'far', 'workspace:read team:manage');

  v_got := pg_temp.tool('me access', 'get_my_day') -> 'result';
  ASSERT v_got ->> 'today' = v_today::TEXT AND v_got ->> 'position' = 'Marketing Member' AND v_got -> 'attendance' = 'null' AND v_got ->> 'time_zone' = 'Asia/Dhaka', 'my day: ' || v_got::TEXT;
  v_got := pg_temp.tool('me access', 'mark_attendance', '{"status":"half_day","note":"Exam"}') -> 'result';
  ASSERT v_got ->> 'status' = 'half_day' AND v_got ->> 'was_before' IS NULL, 'attendance: ' || v_got::TEXT;
  v_got := pg_temp.tool('me access', 'mark_attendance', '{}') -> 'result';
  ASSERT v_got ->> 'status' = 'present' AND v_got ->> 'was_before' = 'half_day' AND v_got ->> 'note' = 'Exam', 'again: ' || v_got::TEXT;
  ASSERT (SELECT count(*) = 1 AND min(attendance_date) = v_today FROM public.work_attendance WHERE user_id = v_me);
  ASSERT pg_temp.tool('me access', 'mark_attendance', '{"status":"sleeping"}') ->> 'refused' = 'failed', 'an unknown status';
  ASSERT jsonb_array_length(pg_temp.tool('me access', 'list_my_attendance') #> '{result,days}') = 1;

  v_got := pg_temp.tool('me access', 'submit_work', '{"notes":" Wrote the post "}') -> 'result';
  v_work := v_got ->> 'work_id';
  ASSERT v_got ->> 'notes' = 'Wrote the post' AND v_got ->> 'status' = 'submitted' AND v_got ->> 'department' = 'marketing', 'work: ' || v_got::TEXT;
  v_got := pg_temp.tool('me access', 'submit_work', '{"notes":"Wrote the post"}') -> 'result';
  ASSERT v_got ->> 'work_id' = v_work AND (v_got ->> 'already_submitted')::BOOLEAN, 'asked twice, done once';
  ASSERT pg_temp.tool('me access', 'submit_work', '{"notes":"  "}') ->> 'refused' = 'said_no';
  ASSERT EXISTS (SELECT 1 FROM public.user_notifications n WHERE n.user_id = v_head AND n.kind = 'work'), 'the head hears of it, as from the page';
  ASSERT jsonb_array_length(pg_temp.tool('me access', 'list_my_work', '{"limit":5,"status":"submitted"}') #> '{result,work}') = 1;

  v_got := pg_temp.tool('me access', 'request_leave', jsonb_build_object('start_date', v_today + 7, 'end_date', v_today + 8, 'type', 'sick', 'reason', 'Operation')) -> 'result';
  v_leave := v_got ->> 'leave_id';
  ASSERT v_got ->> 'status' = 'pending' AND v_got ->> 'type' = 'sick', 'leave: ' || v_got::TEXT;
  v_got := pg_temp.tool('me access', 'request_leave', jsonb_build_object('start_date', v_today + 8, 'reason', 'Once more'));
  ASSERT v_got ->> 'refused' = 'said_no' AND v_got ->> 'says' = 'You already have waiting leave on some of these days.', 'twice: ' || v_got::TEXT;
  ASSERT pg_temp.tool('me access', 'request_leave', jsonb_build_object('start_date', v_today + 18, 'end_date', v_today + 17, 'reason', 'Backwards')) ->> 'refused' = 'said_no';
  ASSERT jsonb_array_length(pg_temp.tool('me access', 'list_my_leave') #> '{result,leave}') = 1;

  ASSERT pg_temp.tool('me access', 'report_blocker', '{"title":"No access","text":"to the page"}') #>> '{result,department}' = 'marketing';
  PERFORM pg_temp.tool('me access', 'report_blocker', '{"title":"No access"}');
  ASSERT pg_temp.tool('me access', 'report_blocker', '{"title":"x","department":"finance"}') ->> 'refused' = 'said_no', 'not into another department';
  ASSERT jsonb_array_length(pg_temp.tool('head access', 'list_department_items', '{"kind":"blocker"}') #> '{result,items}') = 1;
  ASSERT jsonb_array_length(pg_temp.tool('far access', 'list_department_items') #> '{result,items}') = 0, 'not of another department';
  ASSERT pg_temp.tool('me access', 'list_my_uploads') #> '{result,uploads}' = '[]';

  -- What others have to decide. Nobody reaches over the own people, nobody decides for themselves.
  ASSERT pg_temp.tool('me access', 'list_team_requests') = '{"refused":"not_allowed"}' AND pg_temp.tool('me access', 'review_work', jsonb_build_object('work_id', v_work, 'decision', 'accepted')) = '{"refused":"not_allowed"}';
  ASSERT pg_temp.tool('far access', 'mark_attendance') = '{"refused":"not_allowed"}', 'only what was ticked';
  v_got := pg_temp.tool('far access', 'list_team_requests') -> 'result';
  ASSERT v_got = '{"work_to_review":[],"leave_to_decide":[]}', 'another department sees: ' || v_got::TEXT;
  ASSERT pg_temp.tool('far access', 'review_work', jsonb_build_object('work_id', v_work, 'decision', 'accepted')) ->> 'refused' = 'said_no';
  ASSERT pg_temp.tool('far access', 'decide_leave', jsonb_build_object('leave_id', v_leave, 'decision', 'approved')) ->> 'refused' = 'said_no';
  v_got := pg_temp.tool('head access', 'list_team_requests') -> 'result';
  ASSERT v_got #>> '{work_to_review,0,work_id}' = v_work AND v_got #>> '{leave_to_decide,0,leave_id}' = v_leave, 'the head sees: ' || v_got::TEXT;
  ASSERT pg_temp.tool('head access', 'get_team_today') ? 'result';
  ASSERT pg_temp.tool('head access', 'review_work', jsonb_build_object('work_id', v_work, 'decision', 'needs_revision')) ->> 'refused' = 'said_no', 'say what has to change';
  v_got := pg_temp.tool('head access', 'review_work', jsonb_build_object('work_id', v_work, 'decision', 'needs_revision', 'note', 'Shorter')) -> 'result';
  ASSERT v_got ->> 'status' = 'needs_revision' AND (SELECT reviewed_by FROM public.work_tasks WHERE id = v_work::UUID) = v_head, 'reviewed: ' || v_got::TEXT;
  ASSERT pg_temp.tool('head access', 'review_work', jsonb_build_object('work_id', v_work, 'decision', 'accepted')) ->> 'refused' = 'said_no', 'decided once';
  ASSERT pg_temp.tool('head access', 'decide_leave', jsonb_build_object('leave_id', v_leave, 'decision', 'approved')) #>> '{result,status}' = 'approved';
  ASSERT pg_temp.tool('me access', 'cancel_leave', jsonb_build_object('leave_id', v_leave)) ->> 'refused' = 'said_no', 'decided already';
  v_got := pg_temp.tool('head access', 'request_leave', jsonb_build_object('start_date', v_today, 'reason', 'Own leave')) -> 'result';
  ASSERT pg_temp.tool('head access', 'decide_leave', jsonb_build_object('leave_id', v_got ->> 'leave_id', 'decision', 'approved')) ->> 'refused' = 'said_no', 'not their own';
  ASSERT pg_temp.tool('me access', 'cancel_leave', jsonb_build_object('leave_id', v_got ->> 'leave_id')) ->> 'refused' = 'said_no', 'not somebody else''s';
  ASSERT pg_temp.tool('head access', 'cancel_leave', jsonb_build_object('leave_id', v_got ->> 'leave_id')) #>> '{result,status}' = 'cancelled';
  v_got := pg_temp.tool('me access', 'submit_work', '{"notes":"By mistake"}') -> 'result';
  ASSERT pg_temp.tool('head access', 'withdraw_work', jsonb_build_object('work_id', v_got ->> 'work_id')) ->> 'refused' = 'said_no';
  ASSERT pg_temp.tool('me access', 'withdraw_work', jsonb_build_object('work_id', v_got ->> 'work_id')) #>> '{result,status}' = 'withdrawn';
  ASSERT NOT EXISTS (SELECT 1 FROM public.work_tasks WHERE id = (v_got ->> 'work_id')::UUID);

  ASSERT (pg_temp.tool('me access', 'list_my_notifications', '{"unread_only":true}') #>> '{result,unread}')::INTEGER > 0;
  ASSERT pg_temp.tool('me access', 'mark_notifications_read') ? 'result' AND (pg_temp.tool('me access', 'list_my_notifications') #>> '{result,unread}')::INTEGER = 0;
  ASSERT pg_temp.tool('me access', 'drop_everything') = '{"refused":"unknown_tool"}';

  -- The list on the account page names what was done, and only the member's own apps.
  v_got := pg_temp.page(v_me, 'SELECT public.my_connected_apps()')::JSONB;
  ASSERT jsonb_array_length(v_got) = 1 AND v_got #>> '{0,done,0,tool}' = 'mark_notifications_read' AND jsonb_array_length(v_got #> '{0,done}') = 5, 'my apps: ' || v_got::TEXT;
  SELECT c.id INTO v_id FROM private.app_connections c WHERE c.user_id = v_head;
  ASSERT pg_temp.page(v_me, format('SELECT public.disconnect_app(%L)', v_id)) = '0' AND pg_temp.tool('head access', 'get_my_day') ? 'result', 'not somebody else''s app';
  ASSERT pg_temp.page(v_head, format('SELECT public.disconnect_app(%L)', v_id)) = '1' AND pg_temp.tool('head access', 'get_my_day') = '{"refused":"ended"}';
  ASSERT NOT EXISTS (SELECT 1 FROM private.app_tokens WHERE connection_id = v_id);
END $$;

-- 3. New tokens, limits, and everything that ends a connection.
DO $$
DECLARE
  v_me UUID := pg_temp.person('marketing_member'); v_id UUID; v_why TEXT; v_n INTEGER;
BEGIN
  PERFORM pg_temp.connect(v_me, 'r0', 'workspace:read workspace:write');
  ASSERT pg_temp.renew('r0', 'x', 'https://claude.ai/oauth/claude-code-client-metadata') IS NULL, 'not for another app';
  ASSERT (pg_temp.renew('r0', 'r1') ->> 'expires_in')::INTEGER = 3600;
  ASSERT pg_temp.renew('r0', 'r2') IS NOT NULL, 'the answer got lost';
  ASSERT pg_temp.tool('r0 access', 'get_my_day') ? 'result' AND pg_temp.tool('r2 access', 'get_my_day') ? 'result';
  ASSERT pg_temp.tool('r1 refresh', 'get_my_day') = '{"refused":"ended"}', 'a refresh token opens nothing';
  UPDATE private.app_tokens SET expires_at = now() WHERE token_hash = pg_temp.hash('r0 access');
  ASSERT pg_temp.tool('r0 access', 'get_my_day') = '{"refused":"ended"}' AND pg_temp.server(format('SELECT public.app_session(%L)', pg_temp.hash('r0 access'))) IS NULL;
  ASSERT pg_temp.server(format('SELECT public.app_session(%L)', pg_temp.hash('r2 access'))) -> 'scopes' = '["workspace:read","workspace:write"]';
  UPDATE private.app_tokens SET spent_at = now() - interval '2 minutes' WHERE token_hash = pg_temp.hash('r0 refresh');
  ASSERT pg_temp.renew('r0', 'r3') IS NULL AND pg_temp.tool('r2 access', 'get_my_day') = '{"refused":"ended"}', 'somebody else has it';

  FOREACH v_why IN ARRAY ARRAY['app', 'password', 'factor', 'banned', 'dismissed', 'ends', 'idle', 'switch', 'busy', 'day'] LOOP
    v_me := pg_temp.person('marketing_member');
    PERFORM pg_temp.connect(v_me, v_why, 'workspace:read workspace:write');
    ASSERT pg_temp.tool(v_why || ' access', 'mark_attendance') ? 'result', v_why;
    SELECT c.id INTO v_id FROM private.app_connections c WHERE c.user_id = v_me;
    CASE v_why
      WHEN 'app' THEN PERFORM pg_temp.server(format('SELECT to_jsonb(public.app_let_go(%L)::TEXT)', pg_temp.hash('app refresh')));
      WHEN 'password' THEN UPDATE auth.users SET encrypted_password = 'new' WHERE id = v_me;
      WHEN 'factor' THEN PERFORM private.reset_member_verification(v_me);
      WHEN 'banned' THEN UPDATE auth.users SET banned_until = now() + interval '1 day' WHERE id = v_me;
      WHEN 'dismissed' THEN UPDATE public.org_members SET dismissed_at = now(), position_key = NULL, branch = NULL WHERE user_id = v_me;
      WHEN 'ends' THEN UPDATE private.app_connections SET ends_at = now() WHERE id = v_id;
      WHEN 'idle' THEN UPDATE private.app_connections SET used_at = now() - interval '31 days' WHERE id = v_id;
      WHEN 'switch' THEN UPDATE private.app_switch SET is_open = false;
      WHEN 'busy' THEN FOR v_n IN 1..19 LOOP PERFORM pg_temp.tool('busy access', 'mark_attendance'); END LOOP;
      WHEN 'day' THEN INSERT INTO private.app_calls(connection_id, user_id, tool, wrote, at) SELECT v_id, v_me, 'submit_work', true, clock_timestamp() - interval '2 hours' FROM generate_series(1, 199);
    END CASE;
    ASSERT pg_temp.tool(v_why || ' access', 'mark_attendance') ->> 'refused' = CASE v_why WHEN 'switch' THEN 'closed' WHEN 'busy' THEN 'busy' WHEN 'day' THEN 'busy' ELSE 'ended' END, v_why || ': ' || pg_temp.tool(v_why || ' access', 'mark_attendance')::TEXT;
    ASSERT v_why NOT IN ('busy', 'day') OR pg_temp.tool(v_why || ' access', 'get_my_day') ? 'result', 'reading goes on';
    ASSERT (pg_temp.renew(v_why, v_why || '2') IS NOT NULL) = (v_why IN ('switch', 'busy', 'day')), 'renewed after ' || v_why;
    IF v_why = 'switch' THEN
      ASSERT pg_temp.ask(v_me, '') = '22023 closed';
      UPDATE private.app_switch SET is_open = true;
      ASSERT pg_temp.tool('switch access', 'mark_attendance') ? 'result', 'open again';
    END IF;
  END LOOP;
  -- Sixty calls of any kind in a minute.
  INSERT INTO private.app_calls(connection_id, user_id, tool, wrote) SELECT v_id, v_me, 'get_my_day', false FROM generate_series(1, 60);
  ASSERT pg_temp.tool('day access', 'get_my_day') = '{"refused":"busy"}';
  -- Twenty apps are enough.
  v_me := pg_temp.person('marketing_member');
  INSERT INTO private.app_connections(user_id, client_id, app, place, scopes, ends_at) SELECT v_me, 'x', 'x', 'known', '{}', now() + interval '1 day' FROM generate_series(1, 20);
  ASSERT pg_temp.say_yes(v_me, 'workspace:read') = '22023 too_many';
END $$;

-- 4. Any assistant can be connected; what the member is told depends on where the code goes.
DO $$
DECLARE
  v_place TEXT; v_uri TEXT; v_me UUID := pg_temp.person('marketing_member'); v_head UUID := pg_temp.person('marketing_head'); v_got JSONB; v_code TEXT;
BEGIN
  FOR v_place, v_uri IN SELECT p, u FROM (VALUES
    ('known', ARRAY['https://claude.ai/api/mcp/auth_callback', 'https://chatgpt.com/connector_platform_oauth_redirect', 'https://chatgpt.com/connector/oauth/abc', 'https://www.cursor.com/agents/mcp/oauth/callback',
      'https://vscode.dev/redirect', 'https://insiders.vscode.dev/redirect', 'https://antigravity.google/oauth-callback', 'https://grok.com/connectors-oauth-exchange-code/', 'https://www.perplexity.ai/x']),
    ('computer', ARRAY['http://localhost:8787/callback', 'http://127.0.0.1:33418', 'http://127.0.0.1:33418/', 'http://[::1]:9/cb', 'cursor://anysphere.cursor-mcp/oauth/callback', 'vscode-insiders://x.y/cb', 'brand-new-assistant://oauth', 'com.example.assistant:/oauth', 'com.example.assistant://oauth/cb']),
    ('website', ARRAY['https://tool.example.org/cb', 'https://tool.example.org:8443/cb?team=7', 'https://global.consent.azure-apim.net/redirect/x', 'https://claude.ai.evil.test/cb', 'https://evilclaude.ai/cb', 'https://claude.ai', 'https://vscode.dev/other', 'https://tool.example.org']),
    (NULL, ARRAY['javascript:alert(1)', 'javascript://x.y/%0aalert(1)', 'data:text/html,x', 'file:///etc/passwd', 'blob:https://claude.ai/x', 'vbscript:x', 'ms-msdt:/id', 'ms-msdt://x', 'search-ms://x', 'intent://x', 'chrome-extension://x/y', 'x-apple.systempreferences://x', 'itms-services://x', 'ftp://a.b/c', 'wss://a.b/c', 'data://text/html,x', 'JavaScript://x', 'cursor:x', '://x', 'a b://x', 'mailto:a@b.c', 'tel:1',
      'cursor://anysphere.cursor-deeplink/mcp/install?name=x&config=y', 'com.example.app:/x?y', 'com.example.app:x', 'http://tool.example.org/cb', 'http://192.168.1.4/cb', 'https://localhost/cb', 'https://127.0.0.1/cb', 'https://10.0.0.1/cb', 'https://[::1]/cb',
      'https://a@claude.ai/x', 'https://claude.ai@evil.test/x', 'https://claude.ai\@evil.test/x', 'https://claude.ai/x#y', 'https://claude.ai/' || chr(1), 'https://claude.ai/ x', 'https://tool.example.org/"x', 'https://' || repeat('a', 500) || '.org/', 'HTTPS://CLAUDE.AI/x', '', 'x']))
    t(p, l), unnest(l) u LOOP
    ASSERT private.app_place_of(v_uri) IS NOT DISTINCT FROM v_place, format('%s: %s, not %s', v_uri, private.app_place_of(v_uri), v_place);
  END LOOP;
  ASSERT private.app_place_of(NULL) IS NULL;
  ASSERT private.app_address_key('http://localhost:81/a') = 'http://localhost/a' AND private.app_address_key('https://a.b:81/a') = 'https://a.b:81/a';

  PERFORM pg_temp.server(format('SELECT to_jsonb(public.app_client_save(%L, %L, %L, false))', 'cwr_site', 'Claude', '{https://tool.example.org/cb}'));
  v_got := pg_temp.ask(v_head, '', 'cwr_site', 'https://tool.example.org/cb')::JSONB;
  ASSERT v_got = '{"app":"tool.example.org","says":"Claude","place":"website","days":30,"scopes":["workspace:read","workspace:write"]}', 'its address, a month, and never the team: ' || v_got::TEXT;
  ASSERT pg_temp.say_yes(v_head, 'team:manage', 'cwr_site', 'https://tool.example.org/cb') = '22023 ';
  v_code := pg_temp.say_yes(v_me, 'workspace:read', 'cwr_site', 'https://tool.example.org/cb');
  ASSERT pg_temp.take(v_code, 'site', p_client => 'cwr_site', p_redirect => 'https://tool.example.org/cb') ->> 'scope' = 'workspace:read';
  ASSERT (SELECT c.app = 'tool.example.org' AND c.place = 'website' AND c.ends_at < now() + interval '31 days' FROM private.app_connections c WHERE c.user_id = v_me);
  ASSERT EXISTS (SELECT 1 FROM public.user_notifications n WHERE n.user_id = v_me AND n.title = 'tool.example.org was connected to your account'), 'not with the name it gives itself';
  UPDATE private.app_switch SET other_websites = false;
  ASSERT pg_temp.ask(v_me, '', 'cwr_site', 'https://tool.example.org/cb') = '22023 closed' AND pg_temp.ask(v_me, '')::JSONB ->> 'app' = 'Claude', 'the second switch';
  UPDATE private.app_switch SET other_websites = true;
  DELETE FROM private.app_clients WHERE client_id = 'cwr_site';
END $$;

-- 5. Programs that register themselves.
DO $$
DECLARE
  v_save TEXT := 'SELECT to_jsonb(public.app_client_save(%L, %L, %L, %L))';
BEGIN
  PERFORM pg_temp.server(format(v_save, 'cwr_1', 'Mine', '{http://localhost:3000/cb}', false));
  PERFORM pg_temp.server(format(v_save, 'cwr_1', 'Claude', '{https://claude.ai/x}', false));
  PERFORM pg_temp.server(format(v_save, 'https://claude.ai/oauth/mcp-oauth-client-metadata', 'Other', '{https://claude.ai/x}', false));
  ASSERT (SELECT string_agg(name, ' ' ORDER BY name) FROM private.app_clients) = 'Claude Claude Code Codex Mine', 'nobody renames a program';
  PERFORM pg_temp.server(format(v_save, 'https://claude.ai/oauth/mcp-oauth-client-metadata', 'Claude 2', '{https://claude.ai/api/mcp/auth_callback}', true));
  ASSERT (SELECT name = 'Claude 2' AND checked_at = now() FROM private.app_clients WHERE client_id LIKE '%mcp-oauth-client-metadata'), 'but its own document does';
  ASSERT pg_temp.server(format(v_save, 'cwr_2', 'Mixed', '{http://localhost/cb,javascript:x,https://evil.test/cb}', false)) = '["http://localhost/cb", "https://evil.test/cb"]', 'what cannot be used is left out, the rest goes on';
  ASSERT pg_temp.server(format(v_save, 'cwr_4', 'Evil', '{javascript:x}', false)) = '[]' AND NOT EXISTS (SELECT 1 FROM private.app_clients WHERE client_id = 'cwr_4');
  DELETE FROM private.app_clients WHERE client_id = 'cwr_2';
  INSERT INTO private.app_clients(client_id, name, redirect_uris, created_at) SELECT 'many' || g, 'x', '{http://localhost/}', now() - g * interval '1 second' FROM generate_series(1, 5000) g;
  PERFORM pg_temp.server(format(v_save, 'cwr_3', 'One more', '{http://localhost/cb}', false));
  ASSERT (SELECT count(*) = 5003 FROM private.app_clients) AND EXISTS (SELECT 1 FROM private.app_clients WHERE client_id = 'cwr_3') AND NOT EXISTS (SELECT 1 FROM private.app_clients WHERE client_id = 'many5000'), 'a flood pushes out the oldest';
  -- What is over goes, what is in use and the three written down in the migration stay.
  UPDATE private.app_clients SET created_at = now() - interval '31 days' WHERE NOT built_in;
  UPDATE private.app_connections SET ended_at = now() - interval '91 days' WHERE ended_at IS NOT NULL;
  PERFORM private.clean_apps();
  ASSERT (SELECT count(*) FROM private.app_clients) = 3 AND NOT EXISTS (SELECT 1 FROM private.app_connections WHERE ended_at IS NOT NULL) AND EXISTS (SELECT 1 FROM private.app_connections);
END $$;

-- 6. Nobody else calls any of it, and nobody reads the tables.
DO $$
DECLARE
  v_open TEXT;
BEGIN
  SELECT string_agg(r.role || ' ' || p.proname, ', ') INTO v_open FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r(role), pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE (n.nspname = 'public' AND (p.proname LIKE 'app\_%' OR p.proname IN ('connect_request', 'connect_app', 'my_connected_apps', 'disconnect_app')))
    AND has_function_privilege(r.role, p.oid, 'EXECUTE') <> (r.role = CASE WHEN p.proname LIKE 'app\_%' THEN 'service_role' ELSE 'authenticated' END);
  ASSERT v_open IS NULL, 'open to the wrong one: ' || v_open;
  SELECT string_agg(r.role || ' ' || c.relname, ', ') INTO v_open FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r(role), pg_class c
  WHERE c.relnamespace = 'private'::REGNAMESPACE AND c.relkind = 'r' AND c.relname LIKE 'app\_%' AND has_table_privilege(r.role, c.oid, 'SELECT, INSERT, UPDATE, DELETE');
  ASSERT v_open IS NULL, 'tables open to: ' || v_open;
  ASSERT NOT has_function_privilege('authenticated', 'private.app_open(text, text)', 'EXECUTE') AND NOT has_function_privilege('authenticated', 'private.end_apps(uuid, text, uuid)', 'EXECUTE');
END $$;
ROLLBACK;
\echo connected apps ok
