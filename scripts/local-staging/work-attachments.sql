-- What may be attached to work (docs/decisions/0083), on local staging. Rolled back.
BEGIN;
DO $$
DECLARE
  v_me UUID := gen_random_uuid(); v_other UUID := gen_random_uuid(); v_name TEXT; v_took TEXT := '';
BEGIN
  INSERT INTO auth.users(id, email) SELECT x, x || '@example.org' FROM unnest(ARRAY[v_me, v_other]) x;
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO auth.sessions(user_id, aal) VALUES (v_me, 'aal2');
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_me, 'session_id', (SELECT id FROM auth.sessions WHERE user_id = v_me), 'role', 'authenticated', 'aal', 'aal2')::TEXT, true);
  SET LOCAL ROLE authenticated;
  FOREACH v_name IN ARRAY ARRAY[v_me || '/t/report.pdf', v_me || '/t/REPORT.PDF', v_me || '/t/.docx', v_me || '/t/part.step', v_me || '/t/a.py',
    v_me || '/t/a.exe', v_me || '/t/a.pdf.exe', v_me || '/t/a.js', v_me || '/t/a.html', v_me || '/t/a.svg', v_me || '/t/a.ps1', v_me || '/t/a.lnk', v_me || '/t/a.docm', v_me || '/t/a', v_me || '/t/pdf', v_me || '/t/a.pdf ', v_me || E'/t/a.pdf\n', v_me || '/../a.pdf', v_other || '/t/a.pdf'] LOOP
    BEGIN
      INSERT INTO storage.objects(bucket_id, name) VALUES ('work-attachments', v_name);
      v_took := v_took || ' ' || split_part(v_name, '/', 3);
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
  RESET ROLE;
  ASSERT v_took = ' report.pdf REPORT.PDF .docx part.step a.py', 'taken:' || v_took;
  ASSERT (SELECT 'application/octet-stream' = ANY (allowed_mime_types) AND NOT allowed_mime_types && ARRAY['text/html', 'image/svg+xml', 'text/javascript', 'application/xhtml+xml', 'text/xml', 'application/xml'] FROM storage.buckets WHERE id = 'work-attachments');
END $$;
ROLLBACK;
\echo work attachments ok
