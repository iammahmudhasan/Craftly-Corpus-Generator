-- SQL checks of one account per person and the sign-in reasons (ADR 0064) on local staging. Rolled back.
BEGIN;
DO $$
DECLARE
  v_a UUID := gen_random_uuid(); v_b UUID := gen_random_uuid(); v_refused INT := 0; v_name TEXT;
BEGIN
  ASSERT private.name_key('Md. Karim  Uddin') = private.name_key('MD karim-uddin');
  ASSERT private.name_key('বাবু') <> private.name_key('ববি'), 'vowel signs stay';
  INSERT INTO auth.users(id, email, raw_user_meta_data) VALUES (v_a, 'karim.one@gmail.com', '{"full_name": "Md. Karim Uddin"}');
  ASSERT (SELECT full_name FROM public.signup_requests WHERE user_id = v_a) = 'Md. Karim Uddin';
  ASSERT public.signup_state('karimone+x@gmail.com') = 'waiting';
  ASSERT public.claim_signup('karimone@gmail.com', 'Somebody Else') = 'used', 'the same mailbox';
  ASSERT public.claim_signup('karimone@gmail.com', 'md karim uddin') = 'used', 'the mailbox is named first';
  ASSERT public.claim_signup('second@example.org', 'MD KARIM UDDIN') = 'name', 'the same name';
  ASSERT public.claim_signup('second@example.org', 'Md Karim Uddin Sarkar') = 'free', 'a fuller name';
  FOREACH v_name IN ARRAY ARRAY['md karim uddin', 'Md.Karim Uddin'] LOOP
    BEGIN
      INSERT INTO auth.users(email, raw_user_meta_data) VALUES ('second@example.org', jsonb_build_object('full_name', v_name));
    EXCEPTION WHEN unique_violation THEN v_refused := v_refused + 1;
    END;
  END LOOP;
  ASSERT v_refused = 2, 'the database refuses the name too';

  UPDATE public.signup_requests SET status = 'rejected' WHERE user_id = v_a;
  ASSERT public.signup_state('karim.one@gmail.com') = 'rejected';
  UPDATE public.signup_requests SET status = 'approved' WHERE user_id = v_a;
  UPDATE auth.users SET banned_until = NULL WHERE id = v_a;
  ASSERT public.signup_state('karim.one@gmail.com') = 'open';

  INSERT INTO public.profiles(id, email, full_name) VALUES (v_a, 'karim.one@gmail.com', 'Md. Karim Uddin') ON CONFLICT DO NOTHING;
  INSERT INTO public.org_members(user_id, dismissed_at) VALUES (v_a, now())
  ON CONFLICT (user_id) DO UPDATE SET dismissed_at = now();
  UPDATE auth.users SET banned_until = '2999-01-01' WHERE id = v_a;
  ASSERT public.signup_state('karim.one@gmail.com') = 'closed', 'a removed account is never called waiting';
  ASSERT public.claim_signup('second@example.org', 'Md Karim Uddin') = 'name', 'removed for good';
  UPDATE public.org_members SET may_reapply = true WHERE user_id = v_a;
  ASSERT public.signup_state('karim.one@gmail.com') = 'reapply';
  ASSERT public.claim_signup('karim.one@gmail.com', 'Md Karim Uddin') = 'free', 'may apply again under the same name';
  INSERT INTO auth.users(id, email, raw_user_meta_data) VALUES (v_b, 'karim.one@gmail.com', '{"full_name": "Md Karim Uddin"}');
  ASSERT public.signup_state('karim.one@gmail.com') = 'waiting';
  ASSERT public.signup_state('nobody@example.org') = 'none';
  ASSERT NOT has_function_privilege('anon', 'public.signup_state(text)', 'EXECUTE') AND NOT has_function_privilege('authenticated', 'public.claim_signup(text,text)', 'EXECUTE');
END $$;
ROLLBACK;
\echo one account ok
