-- SQL checks of who reads which handbook (ADR 0065) on local staging. Rolled back.
BEGIN;
DO $$
DECLARE
  v_who RECORD; v_id UUID; v_seen TEXT; v_wrote INT;
BEGIN
  INSERT INTO public.handbook_versions(key, lang, body) VALUES
    ('operations_data_engineer', 'en', repeat('x', 60)), ('marketing_member', 'en', repeat('x', 60)), ('chairman', 'en', repeat('x', 60));
  INSERT INTO public.department_playbooks(department_id, title, filename, storage_path, file_size_bytes)
  VALUES ('operations', 't', 'a.pdf', 'operations/handbook.pdf', 5), ('marketing', 't', 'a.pdf', 'marketing/handbook.pdf', 5)
  ON CONFLICT (department_id) DO NOTHING;
  INSERT INTO storage.objects(bucket_id, name) VALUES ('department-playbooks', 'operations/handbook.pdf'), ('department-playbooks', 'marketing/handbook.pdf');
  FOR v_who IN SELECT * FROM (VALUES
      ('marketing_head', 'aal2', 'marketing_member operations_data_engineer / 2 2'),
      ('finance_chief', 'aal2', 'marketing_member operations_data_engineer / 2 2'),
      ('marketing_head', 'aal1', ' / 1 0'),
      ('marketing_member', 'aal2', 'marketing_member / 1 1')) w(pos, aal, expected) LOOP
    v_id := gen_random_uuid();
    PERFORM set_config('request.jwt.claims', '', true); -- the test sets up, not the person before
    INSERT INTO auth.users(id, email, email_confirmed_at) VALUES (v_id, v_id || '@example.org', now());
    INSERT INTO public.profiles(id, email) VALUES (v_id, v_id || '@example.org') ON CONFLICT DO NOTHING;
    INSERT INTO public.org_members(user_id, position_key) VALUES (v_id, v_who.pos)
    ON CONFLICT (user_id) DO UPDATE SET position_key = EXCLUDED.position_key;
    INSERT INTO auth.sessions(id, user_id, aal) VALUES (v_id, v_id, v_who.aal);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_id, 'session_id', v_id, 'role', 'authenticated', 'aal', v_who.aal)::TEXT, true);
    PERFORM set_config('request.jwt.claim.sub', v_id::TEXT, true);
    SET LOCAL ROLE authenticated;
    SELECT COALESCE(string_agg(k, ' ' ORDER BY k), '') INTO v_seen
    FROM unnest(ARRAY['operations_data_engineer', 'marketing_member', 'chairman']) k WHERE public.handbook_change(k, 'en') IS NOT NULL;
    v_seen := v_seen || ' / ' || (SELECT count(*) FROM public.department_playbooks) || ' '
      || (SELECT count(*) FROM storage.objects WHERE bucket_id = 'department-playbooks');
    UPDATE public.department_playbooks SET title = 'changed' WHERE department_id = 'operations';
    GET DIAGNOSTICS v_wrote = ROW_COUNT;
    RESET ROLE;
    ASSERT v_seen = v_who.expected, format('%s %s sees: %s', v_who.pos, v_who.aal, v_seen);
    ASSERT v_wrote = 0, 'reading another department is not writing it';
  END LOOP;
END $$;
ROLLBACK;
\echo handbook readers ok
