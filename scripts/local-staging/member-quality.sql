-- SQL checks of the CEO score (ADR 0063) on the local staging database. Everything is rolled back.
BEGIN;
DO $$
DECLARE
  v_ceo UUID := gen_random_uuid(); v_member UUID := gen_random_uuid(); v_row JSONB; v_who UUID; v_aal TEXT; v_refused INT := 0; v_up UUID;
BEGIN
  INSERT INTO auth.users(id, email) VALUES (v_ceo, 'score-ceo@example.org'), (v_member, 'score-member@example.org');
  INSERT INTO public.profiles(id, email) VALUES (v_ceo, 'score-ceo@example.org'), (v_member, 'score-member@example.org') ON CONFLICT DO NOTHING;
  PERFORM set_config('craftly.bypass_storage_check', 'on', true);
  ALTER TABLE public.profiles DISABLE TRIGGER USER;
  UPDATE public.profiles SET is_ceo = true, role = 'admin' WHERE id = v_ceo;
  UPDATE public.profiles SET is_ceo = false, role = 'admin', full_name = 'Some One' WHERE id = v_member;
  ALTER TABLE public.profiles ENABLE TRIGGER USER;
  INSERT INTO public.corpus_uploads(batch_id, uploaded_by, original_filename, storage_path, file_size_bytes, sha256, format_version, r12_summary)
  VALUES (gen_random_uuid(), v_member, 'a.zip', v_member || '/a.zip', 300000, repeat('1', 64), 'r12.1-zip/1', '{"case_count": 10, "replay": {"checked_cases": 10, "failed_cases": 1}}') RETURNING id INTO v_up;
  INSERT INTO private.corpus_case_shapes(upload_id, keys, cases, repeated) VALUES (v_up, '{1}', 10, 4)
  ON CONFLICT (upload_id) DO UPDATE SET cases = 10, repeated = 4;
  INSERT INTO private.case_gate_flags(upload_id, case_id, rule, verdict, source)
  VALUES (v_up, 'c1', 'quote_not_in_source', 'needs_fix', 'test'), (v_up, 'c1', 'number_not_on_screen', 'needs_fix', 'test'), (v_up, 'c2', 'source_page_altered', 'needs_fix', 'test');

  -- An admin who is no CEO, and a CEO without the second step, are refused.
  FOR v_who, v_aal IN VALUES (v_member, 'aal2'), (v_ceo, 'aal1') LOOP
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_who, 'role', 'authenticated', 'aal', v_aal)::TEXT, true);
    PERFORM set_config('request.jwt.claim.sub', v_who::TEXT, true);
    BEGIN
      PERFORM public.member_quality_board();
    EXCEPTION WHEN insufficient_privilege THEN v_refused := v_refused + 1;
    END;
  END LOOP;
  ASSERT v_refused = 2, format('%s of 2 refused', v_refused);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_ceo, 'role', 'authenticated', 'aal', 'aal2')::TEXT, true);
  PERFORM set_config('request.jwt.claim.sub', v_ceo::TEXT, true);
  SELECT x INTO v_row FROM jsonb_array_elements(public.member_quality_board()) x WHERE x->>'user_id' = v_member::TEXT;
  ASSERT (v_row->>'repeated', v_row->>'compared', v_row->>'augmented_archives', v_row->>'checked', v_row->>'failed', v_row->>'flagged') = ('4', '10', '1', '10', '1', '1'), v_row::TEXT;
  ASSERT NOT has_function_privilege('anon', 'public.member_quality_board()', 'EXECUTE'), 'signed-out callers have no access';
END;
$$;
ROLLBACK;
\echo member quality ok
