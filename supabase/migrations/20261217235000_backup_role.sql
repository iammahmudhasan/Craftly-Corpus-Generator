-- Read-only login for the nightly backup (.github/workflows/db-backup.yml).
--
-- craftly_backup can read every table (pg_read_all_data, BYPASSRLS so pg_dump
-- sees all rows) and nothing else: its sessions are read-only by default and it
-- holds no write grant. Its password is random, generated here and kept in
-- vault as 'backup_role_password'; it never appears in this file or in logs of
-- the top-level statement. The owner copies it into the GitHub secret
-- BACKUP_DB_URL (see docs/runbooks/db-backup.md).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'craftly_backup') THEN
    CREATE ROLE craftly_backup NOLOGIN;
  END IF;
END;
$$;

GRANT pg_read_all_data TO craftly_backup;
-- New roles are created without SUPERUSER, CREATEDB, CREATEROLE and REPLICATION.
ALTER ROLE craftly_backup BYPASSRLS CONNECTION LIMIT 3;
ALTER ROLE craftly_backup SET default_transaction_read_only = on;
ALTER ROLE craftly_backup SET statement_timeout = '20min';
ALTER ROLE craftly_backup SET idle_in_transaction_session_timeout = '5min';

DO $$
DECLARE
  v_password TEXT;
BEGIN
  SELECT decrypted_secret INTO v_password
  FROM vault.decrypted_secrets
  WHERE name = 'backup_role_password';

  IF v_password IS NULL THEN
    v_password := encode(extensions.gen_random_bytes(24), 'hex');
    PERFORM vault.create_secret(
      v_password,
      'backup_role_password',
      'Login password of craftly_backup, the read-only role of the nightly pg_dump'
    );
  END IF;

  EXECUTE format('ALTER ROLE craftly_backup WITH LOGIN PASSWORD %L', v_password);
END;
$$;
