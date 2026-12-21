-- A second copy of every archive in a locked R2 bucket (craftly-corpus-vault).
-- The bucket's lock rule stops deletes and overwrites, also with a leaked R2 key. The
-- scheduled edge job (action vault_sync) copies each archive there once, inside R2, checks
-- it, and marks it here. The watchdog warns when a copy is more than two hours late.
-- Safe to run twice.

ALTER TABLE public.corpus_r2_objects ADD COLUMN IF NOT EXISTS vaulted_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_corpus_r2_objects_unvaulted
  ON public.corpus_r2_objects (stored_at) WHERE vaulted_at IS NULL;

-- New bytes under an old name need a vault copy of their own.
CREATE OR REPLACE FUNCTION private.reset_vault_mark()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.sha256 IS DISTINCT FROM OLD.sha256 THEN NEW.vaulted_at := NULL; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS corpus_r2_objects_reset_vault_mark ON public.corpus_r2_objects;
CREATE TRIGGER corpus_r2_objects_reset_vault_mark
  BEFORE UPDATE OF sha256 ON public.corpus_r2_objects
  FOR EACH ROW EXECUTE FUNCTION private.reset_vault_mark();

CREATE OR REPLACE FUNCTION public.list_r2_vault_candidates(p_limit INTEGER DEFAULT 500)
RETURNS TABLE (name TEXT, size_bytes BIGINT, sha256 TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT r.name, r.size_bytes, r.sha256
  FROM public.corpus_r2_objects r
  WHERE r.vaulted_at IS NULL
  ORDER BY r.stored_at
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 500), 1), 1000);
$$;
REVOKE ALL ON FUNCTION public.list_r2_vault_candidates(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_r2_vault_candidates(INTEGER) TO service_role;

-- p_items: [{name, sha256}]; the hash must still be the one that was copied.
CREATE OR REPLACE FUNCTION public.mark_r2_objects_vaulted(p_items JSONB)
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_n INTEGER;
BEGIN
  -- Rows are locked in name order, so two runs at once wait instead of deadlocking.
  PERFORM 1 FROM public.corpus_r2_objects r
  WHERE r.name IN (SELECT i->>'name' FROM jsonb_array_elements(p_items) i) ORDER BY r.name FOR UPDATE;
  UPDATE public.corpus_r2_objects r SET vaulted_at = now()
  FROM jsonb_to_recordset(p_items) AS i(name TEXT, sha256 TEXT)
  WHERE r.name = i.name AND r.sha256 = i.sha256 AND r.vaulted_at IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_r2_objects_vaulted(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_r2_objects_vaulted(JSONB) TO service_role;

-- Watchdog check 12, added to the report in force.
DO $$
DECLARE
  v_def TEXT := pg_get_functiondef('public.get_ops_health_report()'::regprocedure);
  v_anchor CONSTANT TEXT := $a$  RETURN jsonb_build_object('generated_at', now(), 'checks', v_checks);$a$;
  v_new CONSTANT TEXT := $n$  -- 12. Archives without a copy in the locked vault bucket two hours after they reached R2.
  SELECT count(*) INTO v_n FROM public.corpus_r2_objects r
  WHERE r.vaulted_at IS NULL AND r.stored_at < now() - interval '2 hours';
  v_checks := v_checks || jsonb_build_object('id', 'vault_lag',
    'status', CASE WHEN v_n > 0 THEN 'warn' ELSE 'ok' END, 'detail', jsonb_build_object('count', v_n));

$n$;
BEGIN
  IF position('vault_lag' IN v_def) > 0 THEN RETURN; END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'get_ops_health_report: anchor not found exactly once';
  END IF;
  EXECUTE replace(v_def, v_anchor, v_new || v_anchor);
END;
$$;

-- Every five minutes, with the URL and secret of the offload job.
DO $$
DECLARE v_cmd TEXT;
BEGIN
  SELECT command INTO v_cmd FROM cron.job WHERE jobname = 'r2-archive-offload';
  IF v_cmd IS NOT NULL THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'r2-vault-sync';
    PERFORM cron.schedule('r2-vault-sync', '3-59/5 * * * *', replace(v_cmd, 'action=offload_archives_to_r2', 'action=vault_sync'));
  END IF;
END;
$$;
