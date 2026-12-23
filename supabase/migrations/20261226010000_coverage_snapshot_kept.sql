-- The coverage snapshot may be some minutes old (docs/decisions/0042).
--
-- Every upload shows it. It was thrown away with every publication, so while many people uploaded, nearly each
-- upload computed it again, several at the same time. It is advice in the answer to an upload, never a gate.
ALTER TABLE private.corpus_coverage_snapshot_cache ADD COLUMN IF NOT EXISTS outdated BOOLEAN NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION private.clear_corpus_coverage_snapshot_cache()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE private.corpus_coverage_snapshot_cache c SET outdated = true WHERE NOT c.outdated;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.clear_corpus_coverage_snapshot_cache() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_corpus_coverage_snapshot(
  p_limit INTEGER DEFAULT 12,
  p_after_family TEXT DEFAULT '',
  p_after_domain TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_key TEXT := concat_ws('|', LEAST(GREATEST(COALESCE(p_limit, 12), 1), 200), COALESCE(p_after_family, ''), COALESCE(p_after_domain, ''));
  v_kept private.corpus_coverage_snapshot_cache%ROWTYPE;
  v_snapshot JSONB;
BEGIN
  SELECT * INTO v_kept FROM private.corpus_coverage_snapshot_cache c
  WHERE c.cache_key = v_key AND c.computed_at > now() - interval '6 hours';
  IF v_kept.snapshot IS NOT NULL AND (NOT v_kept.outdated OR v_kept.computed_at > now() - interval '3 minutes') THEN
    RETURN v_kept.snapshot;
  END IF;
  -- One at a time; the others take the one there is.
  IF NOT pg_try_advisory_xact_lock(hashtextextended('corpus_coverage_snapshot:' || v_key, 0)) AND v_kept.snapshot IS NOT NULL THEN
    RETURN v_kept.snapshot;
  END IF;

  v_snapshot := private.compute_corpus_coverage_snapshot(p_limit, p_after_family, p_after_domain);
  INSERT INTO private.corpus_coverage_snapshot_cache AS c (cache_key, snapshot, computed_at, outdated)
  VALUES (v_key, v_snapshot, now(), false)
  ON CONFLICT (cache_key) DO UPDATE SET snapshot = EXCLUDED.snapshot, computed_at = EXCLUDED.computed_at, outdated = false;
  RETURN v_snapshot;
END;
$$;
REVOKE ALL ON FUNCTION public.get_corpus_coverage_snapshot(INTEGER, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_corpus_coverage_snapshot(INTEGER, TEXT, TEXT) TO service_role;
