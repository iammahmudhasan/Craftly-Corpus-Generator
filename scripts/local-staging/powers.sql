-- SQL checks of who may use the powerful functions, on local staging. Rolled back.
-- Each call below changes the company, the corpus or the reviews, or reads what only its leaders may
-- read. A plain member, somebody waiting for a position, a CEO or admin whose session has only the
-- password (aal1), and a signed-out caller must all be refused, with the permission error and not by luck.
BEGIN;
DO $$
DECLARE
  v_calls TEXT[] := ARRAY[
    'add_org_position(''marketing'', ''Probe'')',
    'add_org_area(''marketing_content_writer'', ''Probe'')',
    'adjudicate_case(%1$L, ''c'', ''approved'', 5, ''n'')',
    'archive_review_flags()',
    'claim_review_cases(%1$L, ARRAY[''c''])',
    'conduct_people()',
    'contributor_review_stats()',
    'create_training_export(''probe'')',
    'decide_signup_request(%1$L, ''approve'')',
    'decide_signup_requests(ARRAY[%1$L]::uuid[], ''approve'')',
    'defect_trends()',
    'dismiss_member(%1$L, ''probe'')',
    'feature_exemplar(%1$L, ''c'', ''{}'')',
    'gate_flags_for_review(%1$L)',
    'list_case_gate_flags()',
    'list_disputed_cases()',
    'list_exemplar_candidates()',
    'list_gold_cases()',
    'list_signup_requests()',
    'make_gold_case(%1$L)',
    'member_quality_board()',
    'next_review_task()',
    'open_member_identity(%1$L)',
    'org_member_history(%1$L)',
    'org_people()',
    'org_person(%1$L)',
    'publish_conduct(''t'', repeat(''b'', 400))',
    'reinstate_member(%1$L)',
    'review_priority_plan()',
    'review_quality_summary()',
    'save_handbook(''chairman'', ''en'', repeat(''b'', 400), 0)',
    'save_text_draft(''conduct'', ''t'', ''b'', 0)',
    'set_exemplar_active(%1$L, true)',
    'set_gold_case_active(%1$L, true)',
    'set_member_internship(%1$L, ''marketing_member'')',
    'set_member_position(%1$L, ''interim_ceo'')',
    'set_member_reapply(%1$L, true)',
    'skip_review_archive(%1$L)',
    'submit_case_review(%1$L, ''{}'', ''approved'')',
    'text_draft(''conduct'')',
    'training_selection_preview()',
    'change_staff_position(%1$L, ''marketing_member'')',
    'place_applicant(%1$L, ''marketing_member'')',
    'decline_department_request(%1$L)'
  ];
  v_who RECORD; v_call TEXT; v_other UUID := gen_random_uuid(); v_id UUID; v_code TEXT; v_text TEXT; v_open TEXT := '';
BEGIN
  INSERT INTO auth.users(id, email, email_confirmed_at) VALUES (v_other, v_other || '@example.org', now());
  INSERT INTO public.profiles(id, email) VALUES (v_other, v_other || '@example.org') ON CONFLICT DO NOTHING;
  INSERT INTO public.handbook_versions(key, lang, body) VALUES ('chairman', 'en', repeat('x', 60));
  INSERT INTO public.text_drafts(doc, title, body) VALUES ('conduct', 't', 'b');
  FOR v_who IN SELECT * FROM (VALUES
      ('a member', 'authenticated', 'aal2', 'marketing_member', 'contributor'),
      ('somebody waiting', 'authenticated', 'aal2', NULL, 'contributor'),
      ('the Chairman with a password only', 'authenticated', 'aal1', 'chairman', 'admin'),
      ('nobody', 'anon', 'aal1', NULL, NULL)) w(name, role, aal, pos, prole) LOOP
    v_id := gen_random_uuid();
    PERFORM set_config('request.jwt.claims', '', true); -- the test sets up, not the person before
    IF v_who.role = 'authenticated' THEN
      INSERT INTO auth.users(id, email, email_confirmed_at) VALUES (v_id, v_id || '@example.org', now());
      INSERT INTO public.profiles(id, email) VALUES (v_id, v_id || '@example.org') ON CONFLICT DO NOTHING;
      IF v_who.pos IS NOT NULL THEN
        INSERT INTO public.org_members(user_id, position_key) VALUES (v_id, v_who.pos)
        ON CONFLICT (user_id) DO UPDATE SET position_key = EXCLUDED.position_key;
      END IF;
      PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_id, 'role', v_who.role, 'aal', v_who.aal)::TEXT, true);
      PERFORM set_config('request.jwt.claim.sub', v_id::TEXT, true);
    ELSE
      PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
      PERFORM set_config('request.jwt.claim.sub', '', true);
    END IF;
    FOREACH v_call IN ARRAY v_calls LOOP
      v_code := 'ok'; v_text := '';
      BEGIN
        EXECUTE format('SET LOCAL ROLE %I', v_who.role);
        EXECUTE 'SELECT * FROM public.' || format(v_call, v_other);
      EXCEPTION WHEN OTHERS THEN
        v_code := SQLSTATE; v_text := SQLERRM;
      END;
      RESET ROLE;
      IF v_code <> '42501' THEN
        v_open := v_open || format(E'\n  %s: %s -> %s %s', v_who.name, split_part(v_call, '(', 1), v_code, v_text);
      END IF;
    END LOOP;
    -- These two answer everybody, with nothing for those who may not read it.
    IF v_who.role = 'authenticated' THEN
      SET LOCAL ROLE authenticated;
      v_text := public.handbook_history('chairman', 'en')::TEXT || public.text_draft_docs()::TEXT;
      RESET ROLE;
      IF v_text <> '[]{}' THEN v_open := v_open || format(E'\n  %s reads drafts or versions: %s', v_who.name, v_text); END IF;
    END IF;
  END LOOP;
  ASSERT v_open = '', 'not refused with the permission error:' || v_open;
END $$;
ROLLBACK;
\echo powers ok
