-- SQL checks of the Engineering & Research department (docs/decisions/0087), on local staging. Rolled back.
-- Everything a department does: a CEO places its chief and head, somebody asks to join, the chief gives the position.
BEGIN;
CREATE FUNCTION pg_temp.be(p UUID) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE v_s UUID; v_factor UUID;
BEGIN
  PERFORM set_config('request.jwt.claims', '', true);
  SELECT id INTO v_factor FROM auth.mfa_factors WHERE user_id = p LIMIT 1;
  INSERT INTO auth.sessions(user_id, aal, factor_id, created_at) VALUES (p, 'aal2', v_factor, now()) RETURNING id INTO v_s;
  INSERT INTO auth.mfa_amr_claims(session_id, authentication_method, created_at, updated_at) VALUES (v_s, 'password', now(), now()), (v_s, 'totp', now(), now());
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', p, 'session_id', v_s, 'role', 'authenticated', 'aal', 'aal2')::TEXT, true);
END $$;
/** Runs it as a signed-in browser. */
CREATE FUNCTION pg_temp.web(p_sql TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE v TEXT;
BEGIN
  SET LOCAL ROLE authenticated; EXECUTE p_sql INTO v; RESET ROLE; RETURN COALESCE(v, 'ok');
EXCEPTION WHEN OTHERS THEN RESET ROLE; RETURN 'refused ' || SQLSTATE || ' ' || SQLERRM;
END $$;

DO $$
DECLARE
  v_boss UUID := gen_random_uuid(); v_cto UUID := gen_random_uuid(); v_head UUID := gen_random_uuid(); v_new UUID := gen_random_uuid(); v_second UUID := gen_random_uuid();
  v_got TEXT; v_ask UUID; c RECORD;
BEGIN
  ASSERT (SELECT count(*) FROM public.org_positions WHERE department = 'engineering_research' AND closed_at IS NULL) = 14;
  ASSERT (SELECT bool_and(single_seat) FROM public.org_positions WHERE department = 'engineering_research' AND level IN ('chief', 'head'));
  ASSERT (SELECT name FROM public.departments WHERE id = 'engineering_research') = 'Engineering & Research';
  -- No list of departments was forgotten, and every rule was checked against the rows that exist.
  FOR c IN SELECT conname, convalidated, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE contype = 'c' AND pg_get_constraintdef(oid) LIKE '%public_relations%' LOOP
    ASSERT c.def LIKE '%engineering_research%' AND c.convalidated, c.conname;
  END LOOP;

  INSERT INTO auth.users(id, email, email_confirmed_at) SELECT x, x || '@example.org', now() FROM unnest(ARRAY[v_boss, v_cto, v_head, v_new, v_second]) x;
  INSERT INTO public.profiles(id, email, full_name) SELECT x, x || '@example.org', 'Probe ' || left(x::TEXT, 8) FROM unnest(ARRAY[v_boss, v_cto, v_head, v_new, v_second]) x ON CONFLICT DO NOTHING;
  INSERT INTO auth.mfa_factors(id, user_id, status, factor_type, created_at) SELECT gen_random_uuid(), x, 'verified', 'totp', now() FROM unnest(ARRAY[v_boss, v_cto, v_head, v_new, v_second]) x;
  INSERT INTO public.org_members(user_id, position_key) VALUES (v_boss, 'chairman') ON CONFLICT (user_id) DO UPDATE SET position_key = EXCLUDED.position_key;
  ALTER TABLE public.profiles DISABLE TRIGGER USER;
  UPDATE public.profiles SET role = 'admin', is_ceo = true, position_title = 'Chairman' WHERE id = v_boss;
  ALTER TABLE public.profiles ENABLE TRIGGER USER;

  -- The CEO gives the two seats; each is free once per side.
  PERFORM pg_temp.be(v_boss);
  v_got := pg_temp.web(format('SELECT public.set_member_position(%L, ''engineering_research_chief'', ''male'')::TEXT', v_cto));
  ASSERT v_got NOT LIKE 'refused%', 'chief: ' || v_got;
  v_got := pg_temp.web(format('SELECT public.set_member_position(%L, ''engineering_research_head'', ''male'')::TEXT', v_head));
  ASSERT v_got NOT LIKE 'refused%', 'head: ' || v_got;
  ASSERT pg_temp.web(format('SELECT public.set_member_position(%L, ''engineering_research_chief'', ''male'')::TEXT', v_second)) LIKE 'refused%', 'one chief per side';
  ASSERT (SELECT department || '/' || position_title FROM public.profiles WHERE id = v_cto) = 'engineering_research/Chief Technology Officer';

  -- Somebody asks; the chief gives a working position, and never the head's.
  PERFORM pg_temp.be(v_new);
  v_got := pg_temp.web('SELECT public.request_department(''engineering_research'', ''I run servers'', false, ''male'')::TEXT');
  ASSERT v_got NOT LIKE 'refused%', 'request: ' || v_got;
  SELECT id INTO v_ask FROM public.department_shift_requests WHERE requester_id = v_new;
  ASSERT private.join_request_leads(v_new, 'engineering_research', 'male', false) @> ARRAY[v_cto, v_head], 'the chief and the head answer';
  PERFORM pg_temp.be(v_cto);
  ASSERT pg_temp.web(format('SELECT public.place_applicant(%L, ''engineering_research_head'', ''male'')::TEXT', v_ask)) LIKE 'refused%';
  v_got := pg_temp.web(format('SELECT public.place_applicant(%L, ''engineering_research_platform_engineer'', ''male'')::TEXT', v_ask));
  ASSERT v_got NOT LIKE 'refused%', 'placing: ' || v_got;
  ASSERT (SELECT status FROM public.department_shift_requests WHERE id = v_ask) <> 'pending';
  ASSERT pg_temp.web(format('SELECT private.leads_member(%L)::TEXT', v_new)) = 'true', 'the chief approves their work and leave';

  -- The pages: the overview, Home, the room of the department and the handbook's key.
  ASSERT pg_temp.web('SELECT public.department_overview(''Asia/Dhaka'')::TEXT') LIKE '%engineering_research%';
  ASSERT pg_temp.web('SELECT public.workspace_today(''Asia/Dhaka'')::TEXT') LIKE '{%';
  PERFORM pg_temp.be(v_new);
  ASSERT pg_temp.web('SELECT public.my_position() ->> ''key''') = 'engineering_research_platform_engineer';
  ASSERT pg_temp.web('SELECT public.my_chat_units()::TEXT') LIKE '%org:dept:engineering_research:male%';
  -- Attendance is written under the new department.
  INSERT INTO public.work_attendance(user_id, user_name, department_id, attendance_date, status) VALUES (v_new, 'Probe', 'engineering_research', current_date, 'present');
  ASSERT (SELECT department_id FROM public.work_attendance WHERE user_id::TEXT = v_new::TEXT) = 'engineering_research';
  PERFORM set_config('request.jwt.claims', '', true);
END $$;
ROLLBACK;
