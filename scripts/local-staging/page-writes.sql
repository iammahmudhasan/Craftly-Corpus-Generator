-- SQL checks of what a signed-in browser may write by itself (docs/decisions/0077), on local staging. Rolled back.
BEGIN;
CREATE FUNCTION pg_temp.try(p_sql TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
  SET LOCAL ROLE authenticated;
  EXECUTE p_sql;
  RESET ROLE;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN SQLSTATE;
END $$;

DO $$
DECLARE
  v_boss UUID := gen_random_uuid(); v_session UUID; v_key UUID; v_upload UUID; v_got TEXT; v_endpoint TEXT;
  v_rights TEXT := '';
  -- A table that is missing here was opened without need, or its page is new: then add it, with a reason in the ADR.
  v_known TEXT := 'corpus_uploads: UPDATE (status, training_queued_at, training_queued_by, training_status)
department_playbooks: INSERT, UPDATE
department_resources: DELETE, INSERT, UPDATE
profiles: INSERT, UPDATE
push_subscriptions: DELETE
unit_chat_messages: DELETE, INSERT (body, files, id, mentions, reply_preview, reply_to_id, sender_avatar_url, sender_id, sender_name, sender_role_title, unit_key, unit_title)
upload_diagnostics: DELETE, INSERT, UPDATE
work_attendance: INSERT, UPDATE
work_leave_requests: INSERT, UPDATE
work_tasks: DELETE, INSERT, UPDATE';
BEGIN
  -- 1. What a row rule and a right together allow.
  SELECT string_agg(t.name || ': ' || t.may, E'\n' ORDER BY t.name) INTO v_rights FROM (
    SELECT c.relname::TEXT AS name, string_agg(r.cmd || CASE WHEN has_table_privilege('authenticated', c.oid, r.cmd) THEN '' ELSE
        ' (' || (SELECT string_agg(a.attname, ', ' ORDER BY a.attname) FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
          AND has_column_privilege('authenticated', c.oid, a.attnum, r.cmd)) || ')' END, ', ' ORDER BY r.cmd) AS may
    FROM pg_class c CROSS JOIN (VALUES ('INSERT'), ('UPDATE'), ('DELETE')) r(cmd)
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
      AND (has_table_privilege('authenticated', c.oid, r.cmd) OR (r.cmd <> 'DELETE' AND has_any_column_privilege('authenticated', c.oid, r.cmd)))
      AND (NOT c.relrowsecurity OR EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname AND p.cmd IN (r.cmd, 'ALL')))
    GROUP BY c.relname) t;
  ASSERT v_rights = v_known, E'a browser may write:\n' || v_rights;
  SELECT string_agg(c.relname, ', ') INTO v_got FROM pg_class c
  WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
    AND (has_table_privilege('authenticated', c.oid, 'SELECT') OR has_table_privilege('anon', c.oid, 'SELECT'));
  ASSERT v_got IS NULL, 'tables without row rules: ' || v_got;

  -- 2. An admin whose code is three days old turns an old API key into a new one.
  INSERT INTO auth.users(id, email, email_confirmed_at) VALUES (v_boss, v_boss || '@example.org', now());
  INSERT INTO public.profiles(id, email) VALUES (v_boss, v_boss || '@example.org') ON CONFLICT DO NOTHING;
  INSERT INTO public.org_members(user_id, position_key) VALUES (v_boss, 'chairman') ON CONFLICT (user_id) DO UPDATE SET position_key = EXCLUDED.position_key;
  ALTER TABLE public.profiles DISABLE TRIGGER USER;
  UPDATE public.profiles SET role = 'admin', is_ceo = true, position_title = 'Chairman' WHERE id = v_boss;
  ALTER TABLE public.profiles ENABLE TRIGGER USER;
  INSERT INTO auth.sessions(user_id, aal, created_at) VALUES (v_boss, 'aal2', now() - interval '3 days') RETURNING id INTO v_session;
  INSERT INTO auth.mfa_amr_claims(session_id, authentication_method, created_at, updated_at) VALUES (v_session, 'totp', now() - interval '3 days', now() - interval '3 days');
  INSERT INTO public.cli_api_keys(name, key_prefix, key_hash, created_by, is_active, created_at) VALUES ('old', 'cfk_old', 'old', v_boss, false, now() - interval '200 days') RETURNING id INTO v_key;
  INSERT INTO storage.objects(bucket_id, name, metadata) VALUES ('corpus-archives', v_boss || '/probe.zip', '{"size": 1}');
  INSERT INTO public.corpus_uploads(batch_id, uploaded_by, original_filename, storage_path, file_size_bytes, dataset_name, model_version)
    VALUES (gen_random_uuid(), v_boss, 'a.zip', v_boss || '/probe.zip', 1, 'd', 'm') RETURNING id INTO v_upload;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_boss, 'session_id', v_session, 'role', 'authenticated', 'aal', 'aal2')::TEXT, true);
  ASSERT pg_temp.try('SELECT 1 / count(*) FROM public.cli_api_keys') = 'ok', 'the list of keys stays readable';
  FOREACH v_got IN ARRAY ARRAY['key_hash = ''new''', 'is_active = true', 'scope = ''admin''', 'created_at = now() + interval ''5 years'''] LOOP
    ASSERT pg_temp.try('UPDATE public.cli_api_keys SET ' || v_got) = '42501', 'a browser changes a key: ' || v_got;
  END LOOP;
  ASSERT pg_temp.try('DELETE FROM public.cli_api_keys') = '42501';
  -- Also through a later function that writes for them; switching a key off needs no code.
  GRANT UPDATE ON public.cli_api_keys TO authenticated;
  CREATE POLICY probe ON public.cli_api_keys FOR UPDATE TO authenticated USING (true);
  ASSERT pg_temp.try('UPDATE public.cli_api_keys SET key_hash = ''new''') = 'PT428';
  ASSERT pg_temp.try('UPDATE public.cli_api_keys SET created_at = now()') = 'PT428';
  ASSERT pg_temp.try('UPDATE public.cli_api_keys SET is_active = false') = 'ok';

  -- 3. An upload: the two states of its page, and nothing else.
  ASSERT pg_temp.try(format('UPDATE public.corpus_uploads SET status = ''failed'', training_status = ''none'', training_queued_at = NULL, training_queued_by = NULL WHERE id = %L', v_upload)) = 'ok';
  ASSERT (SELECT u.status FROM public.corpus_uploads u WHERE u.id = v_upload) = 'failed', 'the page can still set an upload aside';
  FOREACH v_got IN ARRAY ARRAY['uploaded_by = NULL', 'sha256 = ''x''', 'storage_path = ''x''', 'quality_status = ''quality_passed''', 'is_trashed = true', 'corpus_seq = 1'] LOOP
    ASSERT pg_temp.try('UPDATE public.corpus_uploads SET ' || v_got) = '42501', 'a browser changes an upload: ' || v_got;
  END LOOP;

  -- 4. Notifications go to the push services of browsers only.
  FOREACH v_endpoint IN ARRAY ARRAY['https://fcm.googleapis.com/fcm/send/a:b', 'https://jmt17.google.com/fcm/send/a', 'https://updates.push.services.mozilla.com/wpush/v2/a',
    'https://wns2-pn1p.notify.windows.com/w/?token=a', 'https://web.push.apple.com/a'] LOOP
    ASSERT pg_temp.try(format('SELECT public.upsert_push_subscription(%L, %L, %L)', v_endpoint, repeat('a', 87), repeat('b', 22))) = 'ok', v_endpoint;
  END LOOP;
  FOREACH v_endpoint IN ARRAY ARRAY['https://example.org/fcm.googleapis.com/', 'https://fcm.googleapis.com.example.org/a', 'https://fcm.googleapis.com@example.org/a', 'https://example.org#.googleapis.com/',
    'https://example.org?.google.com/', 'http://fcm.googleapis.com/a', 'https://169.254.169.254/a', 'https://notgoogle.com/a', 'https://fcm.googleapis.com:8080/a', 'https://localhost/a'] LOOP
    ASSERT pg_temp.try(format('SELECT public.upsert_push_subscription(%L, %L, %L)', v_endpoint, repeat('a', 87), repeat('b', 22))) = '22023', v_endpoint;
  END LOOP;
END $$;
ROLLBACK;
\echo page writes ok
