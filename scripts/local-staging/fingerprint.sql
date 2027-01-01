-- One line for every column, function, policy, index, constraint and trigger of our two schemas.
-- Only reads the catalogue. Two databases that should be the same give the same lines (docs/decisions/0071):
--   psql <local staging> -At -f scripts/local-staging/fingerprint.sql > local.txt
--   psql <other database> -At -f scripts/local-staging/fingerprint.sql > other.txt
--   diff local.txt other.txt
-- Supabase keeps one function of its own on its platform: public.rls_auto_enable().
WITH ours AS (SELECT oid, nspname FROM pg_namespace WHERE nspname IN ('public', 'private')),
lines AS (
  SELECT format('column %s.%s.%s %s null=%s %s', table_schema, table_name, column_name, udt_name, is_nullable, left(column_default, 80)) AS line
    FROM information_schema.columns WHERE table_schema IN ('public', 'private')
  UNION ALL
  SELECT format('function %s.%s(%s) %s definer=%s %s anon=%s member=%s', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid),
           md5(regexp_replace(p.prosrc, '\s+', ' ', 'g')), p.prosecdef, p.proconfig,
           has_function_privilege('anon', p.oid, 'execute'), has_function_privilege('authenticated', p.oid, 'execute'))
    FROM pg_proc p JOIN ours n ON n.oid = p.pronamespace
   WHERE NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
  UNION ALL
  SELECT format('policy %s.%s %s %s %s %s', schemaname, tablename, policyname, cmd, roles, md5(regexp_replace(coalesce(qual, '') || '#' || coalesce(with_check, ''), '\s+', ' ', 'g')))
    FROM pg_policies WHERE schemaname IN ('public', 'private')
  UNION ALL
  SELECT format('index %s.%s %s', schemaname, indexname, md5(regexp_replace(indexdef, '\s+', ' ', 'g'))) FROM pg_indexes WHERE schemaname IN ('public', 'private')
  UNION ALL
  SELECT format('constraint %s %s checked=%s %s', c.conrelid::regclass, c.conname, c.convalidated, md5(pg_get_constraintdef(c.oid)))
    FROM pg_constraint c JOIN ours n ON n.oid = c.connamespace WHERE c.contype <> 'n'
  UNION ALL
  SELECT format('trigger %s %s %s', t.tgrelid::regclass, t.tgname, t.tgenabled)
    FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN ours n ON n.oid = c.relnamespace WHERE NOT t.tgisinternal
  UNION ALL
  SELECT format('in front of every request: %s', (SELECT c FROM pg_roles r, unnest(r.rolconfig) c WHERE r.rolname = 'authenticator' AND c LIKE 'pgrst.db_pre_request=%'))
  UNION ALL
  SELECT format('rows %s.%s protected=%s', n.nspname, c.relname, c.relrowsecurity) FROM pg_class c JOIN ours n ON n.oid = c.relnamespace WHERE c.relkind = 'r'
)
SELECT line FROM lines ORDER BY line COLLATE "C";
