-- 5,000 members with positions and a working year behind them, for workspace-load.sh.
-- Only for the throwaway database of up.sh.
SET session_replication_role = replica;
INSERT INTO auth.users (id, email) SELECT ('00000000-0000-4000-8000-' || lpad(n::TEXT, 12, '0'))::UUID, 'load' || n || '@example.com' FROM generate_series(1, 5000) n;
INSERT INTO public.profiles (id, email, full_name, role, department, position_title, is_ceo)
SELECT ('00000000-0000-4000-8000-' || lpad(n::TEXT, 12, '0'))::UUID, 'load' || n || '@example.com', 'Load Member ' || n,
       CASE WHEN n = 1 THEN 'admin' ELSE 'contributor' END, CASE WHEN n BETWEEN 2 AND 1500 THEN 'marketing' ELSE 'operations' END,
       CASE n WHEN 1 THEN 'CEO' WHEN 2 THEN 'Chief Marketing Officer' ELSE 'Member' END, n = 1
FROM generate_series(1, 5000) n;
-- 1: CEO, 2: chief, 3-1500: marketing staff (both sides), 1501-4000: plain members, the rest wait.
INSERT INTO public.org_members (user_id, position_key, branch, single_seat)
SELECT ('00000000-0000-4000-8000-' || lpad(n::TEXT, 12, '0'))::UUID,
       CASE WHEN n = 1 THEN 'ceo' WHEN n = 2 THEN 'marketing_chief' WHEN n <= 1500 THEN 'marketing_content_writer_copywriter' ELSE 'member' END,
       CASE WHEN n <= 2 OR n % 3 > 0 THEN 'male' ELSE 'female' END, n <= 2
FROM generate_series(1, 4000) n;
INSERT INTO public.work_attendance (user_id, user_name, department_id, attendance_date, status)
SELECT p.id, p.full_name, p.department, current_date - d, 'present' FROM public.profiles p, generate_series(1, 60) d WHERE p.email LIKE 'load%';
INSERT INTO public.work_tasks (submitted_by, submitter_name, department_id, notes, status, created_at)
SELECT p.id, p.full_name, p.department, 'Task ' || d, 'accepted', now() - d * interval '1 day' FROM public.profiles p, generate_series(1, 20) d WHERE p.email LIKE 'load%';
INSERT INTO public.work_leave_requests (requester_id, requester_name, department_id, leave_type, start_date, end_date, reason, status, created_at)
SELECT p.id, p.full_name, p.department, 'casual', current_date, current_date, 'x', 'approved', now() - d * interval '9 days' FROM public.profiles p, generate_series(1, 4) d WHERE p.email LIKE 'load%';
INSERT INTO public.unit_chat_messages (unit_key, unit_title, sender_id, sender_name, sender_role_title, body, seen_by, created_at)
SELECT 'org:dept:marketing:male', 'x', '00000000-0000-4000-8000-000000000002', 'Chief', 'x', 'Message ' || n, ARRAY(SELECT id FROM public.profiles LIMIT 500), now() - n * interval '1 minute'
FROM generate_series(1, 3000) n;
-- 1,000 groups of 20 people: everybody is in a few, each with 100 messages.
INSERT INTO public.chats (id, kind, name, created_by) SELECT ('00000000-0000-4000-9000-' || lpad(n::TEXT, 12, '0'))::UUID, 'group', 'Group ' || n, '00000000-0000-4000-8000-000000000002' FROM generate_series(1, 1000) n;
INSERT INTO public.chat_people (chat_id, user_id) SELECT ('00000000-0000-4000-9000-' || lpad(n::TEXT, 12, '0'))::UUID, ('00000000-0000-4000-8000-' || lpad(((n * 5 + k * 251) % 5000 + 1)::TEXT, 12, '0'))::UUID FROM generate_series(1, 1000) n, generate_series(1, 20) k;
INSERT INTO public.unit_chat_messages (unit_key, sender_id, sender_name, body, created_at)
SELECT 'chat:00000000-0000-4000-9000-' || lpad(n::TEXT, 12, '0'), '00000000-0000-4000-8000-000000000002', 'Chief', 'Message ' || k, now() - k * interval '1 hour' FROM generate_series(1, 1000) n, generate_series(1, 100) k;
INSERT INTO public.user_notifications (user_id, kind, title, created_at)
SELECT p.id, 'work', 'Note ' || d, now() - d * interval '2 days' FROM public.profiles p, generate_series(1, 20) d WHERE p.email LIKE 'load%';
INSERT INTO public.signup_requests (user_id, email, full_name, status) SELECT id, email, full_name, 'pending' FROM public.profiles WHERE email LIKE 'load%' ORDER BY id DESC LIMIT 1000;
SET session_replication_role = DEFAULT;
ANALYZE;

-- Encrypted chat (docs/decisions/0036): keys for everyone, a year of weekly keys in one large room, one key in each group.
INSERT INTO public.chat_identities (id, user_id, public_keys)
SELECT gen_random_uuid(), p.id, repeat('A', 4268) FROM public.profiles p ON CONFLICT DO NOTHING;
WITH units AS (
  SELECT 'org:dept:marketing:male' AS unit_key, generate_series(1, 52) AS seq
  UNION ALL SELECT 'chat:' || c.id, 1 FROM public.chats c
), made AS (
  INSERT INTO public.chat_epochs (id, unit_key, seq, made_by, proof, signature)
  SELECT md5(u.unit_key || u.seq)::uuid, u.unit_key, u.seq, (SELECT i.id FROM public.chat_identities i ORDER BY i.id LIMIT 1), repeat('A', 44), repeat('A', 4500) FROM units u
  RETURNING id, unit_key
)
INSERT INTO public.chat_epoch_keys (epoch_id, identity_id, sealed)
SELECT m.id, i.id, repeat('A', 1576) FROM made m
CROSS JOIN LATERAL private.chat_unit_people(m.unit_key) p JOIN public.chat_identities i ON i.user_id = p;
ANALYZE public.chat_identities, public.chat_epochs, public.chat_epoch_keys;
