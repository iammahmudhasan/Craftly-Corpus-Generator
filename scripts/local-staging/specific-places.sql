-- SQL checks of the 42 positions and their 100 places (docs/decisions/0088), on local staging. Rolled back.
-- First the move: people in the old positions, then the migration itself, then who sits where. After that what a
-- CEO, a chief and a member can do with an area of work.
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
CREATE FUNCTION pg_temp.person(p_name TEXT, p_position TEXT, p_branch TEXT, p_intern BOOLEAN DEFAULT false, p_side TEXT DEFAULT NULL) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID := gen_random_uuid();
BEGIN
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO auth.users(id, email, email_confirmed_at) VALUES (v, v || '@example.org', now());
  INSERT INTO public.profiles(id, email, full_name) VALUES (v, v || '@example.org', p_name) ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name;
  INSERT INTO auth.mfa_factors(id, user_id, status, factor_type, created_at) VALUES (gen_random_uuid(), v, 'verified', 'totp', now());
  IF p_position IS NOT NULL THEN
    INSERT INTO public.org_members(user_id, position_key, branch, intern, side_position_key, single_seat)
    VALUES (v, p_position, p_branch, p_intern, p_side, (SELECT single_seat FROM public.org_positions WHERE key = p_position))
    ON CONFLICT (user_id) DO UPDATE SET position_key = EXCLUDED.position_key, branch = EXCLUDED.branch, intern = EXCLUDED.intern, side_position_key = EXCLUDED.side_position_key, single_seat = EXCLUDED.single_seat;
    UPDATE public.profiles SET department = COALESCE((SELECT department FROM public.org_positions WHERE key = p_position), department) WHERE id = v;
    PERFORM private.write_position_title(v);
  END IF;
  RETURN v;
END $$;

-- 1. As it was: the old positions open, and people in them.
CREATE TEMP TABLE closed_before AS SELECT key FROM public.org_positions WHERE closed_at IS NOT NULL;
DO $$ BEGIN ASSERT (SELECT count(*) FROM closed_before) = 34; END $$;
UPDATE public.org_positions SET closed_at = NULL;
SELECT pg_temp.person('Agent', 'operations_ai_agent_engineer', 'female') AS agent,
       pg_temp.person('Pretrain', 'operations_pre_training_engineer', 'male', true) AS pretrain,
       pg_temp.person('Evaluation', 'operations_ai_evaluation_engineer', 'male', true) AS evaluation,
       pg_temp.person('Same twice', 'marketing_community_manager', 'male', false, 'marketing_developer_relations') AS twice,
       pg_temp.person('Policy aside', 'human_resources_member', 'female', false, 'public_relations_public_affairs_policy') AS aside,
       pg_temp.person('Finance head', 'finance_head', 'male') AS fin,
       pg_temp.person('Stays', 'operations_data_engineer', 'male') AS stays \gset
INSERT INTO public.department_shift_requests(requester_id, requester_name, from_department, to_department, reason) VALUES (:'pretrain', 'Pretrain', 'operations', 'human_resources', 'x');
SELECT updated_at AS stays_at FROM public.org_members WHERE user_id = :'stays' \gset

\ir ../../supabase/migrations/20270104090000_specific_places.sql

CREATE FUNCTION pg_temp.place(p UUID) RETURNS TEXT LANGUAGE sql AS $$
  SELECT concat_ws(' / ', pr.department, pr.position_title, m.position_key, m.area_key, m.side_position_key, m.side_area_key, m.branch, CASE WHEN m.intern THEN 'intern' ELSE 'permanent' END)
  FROM public.org_members m JOIN public.profiles pr ON pr.id = m.user_id WHERE m.user_id = p $$;
CREATE TEMP TABLE got AS SELECT * FROM (VALUES
  (pg_temp.place(:'agent'), 'engineering_research / AI Engineer · Office agents and their limits / engineering_research_ai_engineer / engineering_research_ai_engineer__office_agents / female / permanent'),
  (pg_temp.place(:'pretrain'), 'engineering_research / Intern Machine Learning Engineer · Main model training / engineering_research_machine_learning_engineer / engineering_research_machine_learning_engineer__main_model / male / intern'),
  (pg_temp.place(:'evaluation'), 'engineering_research / Intern AI Evaluation Engineer / engineering_research_ai_evaluation_engineer / male / intern'),
  (pg_temp.place(:'twice'), 'marketing / Community Manager / marketing_community_manager / male / permanent'),
  (pg_temp.place(:'aside'), 'human_resources / Human Resources Member + Intern Government Relations & Partnerships · Government and policy / human_resources_member / public_relations_government_relations_partnerships / public_relations_government_relations_partnerships__government / female / permanent'),
  (pg_temp.place(:'fin'), 'finance / Financial Analyst / finance_financial_analyst / male / permanent'),
  (pg_temp.place(:'stays'), 'operations / Data Engineer / operations_data_engineer / male / permanent'),
  ((SELECT status || ' ' || from_department FROM public.department_shift_requests WHERE requester_id = :'pretrain'), 'pending engineering_research'),
  ((SELECT single_seat::TEXT FROM public.org_members WHERE user_id = :'fin'), 'false'),
  ((SELECT (updated_at = :'stays_at')::TEXT FROM public.org_members WHERE user_id = :'stays'), 'true'),
  ((SELECT string_agg(title, ',') FROM public.user_notifications WHERE user_id = :'agent'), 'Your position is now AI Engineer · Office agents and their limits'),
  ((SELECT count(*)::TEXT FROM public.user_notifications WHERE user_id = :'stays'), '0'),
  ((SELECT string_agg(action || ' ' || detail, ',') FROM public.org_events WHERE member_id = :'agent'), 'placed AI Engineer · Office agents and their limits (female)')
) v(got, expected);

DO $$
DECLARE r RECORD; v_places TEXT;
BEGIN
  FOR r IN SELECT * FROM got LOOP
    ASSERT r.got IS NOT DISTINCT FROM r.expected, format('got %s, expected %s', r.got, r.expected);
  END LOOP;
  ASSERT (SELECT array_agg(key ORDER BY key) FROM public.org_positions WHERE closed_at IS NOT NULL) = (SELECT array_agg(key ORDER BY key) FROM closed_before), 'the same positions are closed again';
  ASSERT NOT EXISTS (SELECT 1 FROM private.org_seats s JOIN public.org_positions p ON p.key = s.position_key WHERE p.closed_at IS NOT NULL), 'nobody is left in a closed position';
  ASSERT (SELECT tgenabled FROM pg_trigger WHERE tgname = 'trg_org_members_settle') = 'O', 'requests are answered again';
  -- The list itself: every position either has areas or is one place; the waiting places ("… Member") and the Security Team do not count.
  SELECT string_agg(department || ' ' || positions || '/' || places, ', ' ORDER BY department) INTO v_places FROM (
    SELECT p.department, count(*) AS positions, sum(GREATEST(1, (SELECT count(*) FROM public.org_areas a WHERE a.position_key = p.key))) AS places
    FROM public.org_positions p WHERE p.closed_at IS NULL AND p.department IS NOT NULL AND p.unit IS NULL AND p.key NOT LIKE '%\_member' GROUP BY 1) d;
  -- Human Resources has a tenth place: a chief on each side.
  ASSERT v_places = 'engineering_research 13/42, finance 3/4, human_resources 6/9, marketing 8/14, operations 7/24, public_relations 5/6', v_places;
  ASSERT NOT EXISTS (SELECT 1 FROM public.org_areas a JOIN public.org_positions p ON p.key = a.position_key WHERE p.closed_at IS NOT NULL OR p.level <> 'staff' OR p.single_seat);
END $$;

-- 2. What people can do with an area.
DO $$
DECLARE
  v_boss UUID := pg_temp.person('Boss', NULL, NULL); v_cto UUID := pg_temp.person('Cto', NULL, NULL); v_ada UUID := pg_temp.person('Ada', NULL, NULL); v_bob UUID := pg_temp.person('Bob', NULL, NULL);
  v_got TEXT; v_ask UUID; v_area TEXT; v_chart JSONB;
  k_ai CONSTANT TEXT := 'engineering_research_ai_engineer'; k_full CONSTANT TEXT := 'engineering_research_full_stack_engineer';
BEGIN
  INSERT INTO public.org_members(user_id, position_key) VALUES (v_boss, 'chairman') ON CONFLICT (user_id) DO UPDATE SET position_key = EXCLUDED.position_key;
  UPDATE public.profiles SET role = 'admin', is_ceo = true, position_title = 'Chairman' WHERE id = v_boss;
  PERFORM pg_temp.be(v_boss);
  v_got := pg_temp.web(format('SELECT public.set_member_position(%L, %L, ''female'', false, true, %L) ->> ''title''', v_ada, k_ai, k_ai || '__assistant'));
  ASSERT v_got = 'Intern AI Engineer · Craftly Alphabet assistant', v_got;
  ASSERT (SELECT title FROM public.user_notifications WHERE user_id = v_ada ORDER BY created_at DESC LIMIT 1) = 'You are now an Intern AI Engineer · Craftly Alphabet assistant';
  ASSERT pg_temp.web(format('SELECT public.set_member_position(%L, %L, ''female'', false, true, %L)', v_ada, k_ai, k_full || '__chat')) LIKE 'refused 22023%area of work%', 'an area of another position';
  ASSERT pg_temp.web(format('SELECT public.set_member_position(%L, ''operations_rl_engineer'', ''male'')', v_bob)) LIKE 'refused 22023%closed%', 'a closed position';
  -- The website of yesterday names no area, and that still works: then it is not chosen yet.
  v_got := pg_temp.web(format('SELECT public.set_member_position(p_user_id => %L, p_position_key => %L, p_branch => ''female'', p_interim => false, p_intern => true) ->> ''title''', v_ada, k_full));
  ASSERT v_got = 'Intern Full-Stack Engineer', v_got;
  ASSERT (SELECT area_key IS NULL FROM public.org_members WHERE user_id = v_ada);
  v_got := pg_temp.web(format('SELECT public.set_member_position(%L, %L, ''female'', false, true, %L) ->> ''title''', v_ada, k_full, k_full || '__chat'));
  ASSERT v_got = 'Intern Full-Stack Engineer · Chat, calls and meetings', v_got;
  ASSERT (SELECT department || ' ' || position_title FROM public.profiles WHERE id = v_ada) = 'engineering_research Intern Full-Stack Engineer · Chat, calls and meetings';

  -- The chart offers what is open, with its areas, and says who holds which.
  v_chart := pg_temp.web('SELECT public.org_chart()')::JSONB;
  ASSERT v_chart -> 'positions' @> jsonb_build_array(jsonb_build_object('key', k_ai)) AND NOT v_chart -> 'positions' @> '[{"key": "operations_rl_engineer"}]';
  ASSERT v_chart -> 'areas' @> jsonb_build_array(jsonb_build_object('position_key', k_ai, 'title', 'Craftly Alphabet assistant'));
  ASSERT v_chart -> 'people' @> jsonb_build_array(jsonb_build_object('id', v_ada, 'area_key', k_full || '__chat'));
  ASSERT pg_temp.web(format('SELECT public.org_person(%L) ->> ''area_key''', v_ada)) = k_full || '__chat';
  -- Searched by her own address: a name of three hex letters can turn up in the random address of somebody else.
  ASSERT pg_temp.web(format('SELECT public.org_people(%L, ''all'', 50, 0) -> ''rows'' -> 0 ->> ''area_key''', v_ada)) = k_full || '__chat';

  -- Growing: an area under a position, and a closed position that comes back as it was.
  v_area := pg_temp.web(format('SELECT public.add_org_area(%L, ''  Voice   and speech '')', k_ai));
  ASSERT (SELECT title FROM public.org_areas WHERE key = v_area) = 'Voice and speech', v_area;
  ASSERT pg_temp.web(format('SELECT public.add_org_area(%L, ''voice and speech'')', k_ai)) LIKE 'refused 23505%';
  ASSERT pg_temp.web('SELECT public.add_org_area(''engineering_research_chief'', ''Anything'')') LIKE 'refused 22023%', 'a chief has no areas';
  ASSERT pg_temp.web('SELECT public.add_org_position(''finance'', ''head of finance'')') = 'finance_head', 'opened again, not made twice';
  ASSERT (SELECT closed_at IS NULL AND level = 'head' FROM public.org_positions WHERE key = 'finance_head');

  -- An internship next to the own position has an area too; other work in it is no new internship.
  v_got := pg_temp.web(format('SELECT public.set_member_position(%L, %L, ''male'', false, false, %L) ->> ''title''', v_bob, k_full, k_full || '__people'));
  ASSERT v_got = 'Full-Stack Engineer · People and work pages', v_got;
  ASSERT pg_temp.web(format('SELECT public.set_member_internship(%L, ''marketing_content_writer'', ''marketing_content_writer__bangla'')', v_bob)) NOT LIKE 'refused%';
  ASSERT pg_temp.web(format('SELECT public.set_member_internship(%L, ''marketing_content_writer'', ''marketing_content_writer__english'')', v_bob)) NOT LIKE 'refused%';
  ASSERT (SELECT position_title FROM public.profiles WHERE id = v_bob) = 'Full-Stack Engineer · People and work pages + Intern Content Writer · English and product writing';
  ASSERT NOT EXISTS (SELECT 1 FROM public.org_events WHERE member_id = v_bob AND action = 'intern_ended');

  -- The chief of the department gives areas too, only in it.
  v_got := pg_temp.web(format('SELECT public.set_member_position(%L, ''engineering_research_chief'', ''male'')', v_cto));
  ASSERT v_got NOT LIKE 'refused%', v_got;
  PERFORM pg_temp.be(v_cto);
  ASSERT pg_temp.web(format('SELECT public.change_staff_position(%L, %L, false, %L)', v_bob, k_full, k_full || '__accounts')) NOT LIKE 'refused%';
  ASSERT (SELECT area_key FROM public.org_members WHERE user_id = v_bob) = k_full || '__accounts';
  ASSERT pg_temp.web('SELECT public.department_people(''engineering_research'', ''Bob'', ''Asia/Dhaka'', 0) -> ''rows'' -> 0 ->> ''title''') = 'Full-Stack Engineer · Sign-in and accounts';
  ASSERT pg_temp.web('SELECT public.department_people(''engineering_research'', ''Bob'', ''Asia/Dhaka'', 0) -> ''rows'' -> 0 -> ''place'' ->> ''area_key''') = k_full || '__accounts';
  ASSERT pg_temp.web(format('SELECT public.change_staff_position(%L, ''marketing_content_writer'', false, ''marketing_content_writer__bangla'')', v_bob)) LIKE 'refused 42501%';
  ASSERT pg_temp.web(format('SELECT public.add_org_area(%L, ''Mine'')', k_ai)) LIKE 'refused 42501%', 'only a CEO adds';

  -- Somebody asks for the department and gets a place in it.
  PERFORM pg_temp.be(v_boss);
  PERFORM pg_temp.web(format('SELECT public.set_member_position(%L, NULL)', v_ada));
  ASSERT (SELECT area_key IS NULL AND position_key IS NULL FROM public.org_members WHERE user_id = v_ada), 'the area goes with the position';
  PERFORM pg_temp.be(v_ada);
  ASSERT pg_temp.web('SELECT public.request_department(''engineering_research'', ''I test things'', false, ''male'')') NOT LIKE 'refused%';
  SELECT id INTO v_ask FROM public.department_shift_requests WHERE requester_id = v_ada AND status = 'pending';
  PERFORM pg_temp.be(v_cto);
  v_got := pg_temp.web(format('SELECT public.place_applicant(%L, ''engineering_research_quality_release_engineer'', ''male'', true, ''engineering_research_quality_release_engineer__website'')', v_ask));
  ASSERT v_got NOT LIKE 'refused%', v_got;
  PERFORM pg_temp.be(v_ada);
  ASSERT pg_temp.web('SELECT concat_ws('' / '', public.my_position() ->> ''title'', public.my_position() ->> ''area'')') = 'Quality & Release Engineer / Website and phone';
  ASSERT pg_temp.web('SELECT concat_ws('' / '', public.my_position() ->> ''has_areas'', public.my_position() ->> ''side_has_areas'')') = 'true / false', 'the handbook knows the position has areas';
  ASSERT pg_temp.web('SELECT count(*)::TEXT FROM public.org_areas') LIKE 'refused 42501%', 'the table itself is closed';

  -- Somebody who is removed keeps no area.
  PERFORM pg_temp.be(v_boss);
  ASSERT pg_temp.web(format('SELECT public.dismiss_member(%L, ''probe'', false)', v_ada)) NOT LIKE 'refused%';
  ASSERT (SELECT area_key IS NULL AND side_area_key IS NULL FROM public.org_members WHERE user_id = v_ada);
  PERFORM set_config('request.jwt.claims', '', true);
END $$;
ROLLBACK;
\echo specific places ok
