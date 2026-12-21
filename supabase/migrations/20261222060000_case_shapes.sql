-- Templated archives are refused at upload (ADR 0019). A case's "shape" is five 32-bit keys
-- of its first question and last answer with the numbers masked (r12.caseShape.ts). Two cases
-- that differ only in names and numbers share a key. An archive with a fifth or more of its
-- cases repeating the shape of another case, in it or in an earlier upload, is refused.
-- Measured on all 11,875 archives (21 Dec 2026): 0 of 3,129 good archives since 14 December
-- would be refused, and 98.6% of the ones made from templates.
-- The screens put the keys in r12_summary.shape_keys ({case_id: [k1..k5]}); a trigger moves
-- them here, so they never stay in corpus_uploads. Safe to run twice.

CREATE TABLE IF NOT EXISTS private.corpus_case_shapes (
  upload_id UUID PRIMARY KEY,
  keys INTEGER[] NOT NULL,
  cases INTEGER NOT NULL,
  repeated INTEGER,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_corpus_case_shapes_keys ON private.corpus_case_shapes USING gin (keys);
REVOKE ALL ON private.corpus_case_shapes FROM PUBLIC, anon, authenticated;

-- One row per refused archive: who sends templated work, and how much.
CREATE TABLE IF NOT EXISTS private.case_shape_refusals (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  uploaded_by UUID,
  cases INTEGER NOT NULL,
  repeated INTEGER NOT NULL,
  refused_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
REVOKE ALL ON private.case_shape_refusals FROM PUBLIC, anon, authenticated;

-- {total, repeated, sample: [case ids], like: [corpus_seq]}; p_seen holds the keys of
-- archives of the same batch that are not in the table yet; p_self is left out.
CREATE OR REPLACE FUNCTION private.case_shape_repeats(p_keys JSONB, p_seen INTEGER[] DEFAULT '{}', p_self UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' SET enable_seqscan = off AS $$
DECLARE
  -- The planner overrates how many rows share one of 300 keys and would read the whole table.
  v_all INTEGER[];
  v_out JSONB;
BEGIN
  IF p_keys IS NULL OR jsonb_typeof(p_keys) <> 'object' THEN RETURN NULL; END IF;
  SELECT array_agg(DISTINCT x.k::INTEGER) INTO v_all
  FROM jsonb_each(p_keys) c, jsonb_array_elements_text(c.value) x(k);
  WITH k AS (
    SELECT c.key AS cid, x.k::INTEGER AS k, min(c.key) OVER (PARTITION BY x.k) AS first_cid
    FROM jsonb_each(p_keys) c, jsonb_array_elements_text(c.value) x(k)
  ), hits AS MATERIALIZED (
    SELECT s.upload_id, s.keys FROM private.corpus_case_shapes s
    WHERE s.keys && v_all AND s.upload_id IS DISTINCT FROM p_self
  ), earlier AS MATERIALIZED (
    SELECT DISTINCT u.corpus_seq, h.k
    FROM hits
    JOIN public.corpus_uploads u ON u.id = hits.upload_id AND NOT u.is_trashed AND u.status <> 'failed'
    CROSS JOIN LATERAL unnest(hits.keys) AS h(k)
    JOIN (SELECT DISTINCT k.k FROM k) mine ON mine.k = h.k
  ), rep AS (
    SELECT DISTINCT k.cid FROM k
    WHERE k.first_cid <> k.cid OR k.k = ANY(COALESCE(p_seen, '{}')) OR k.k IN (SELECT e.k FROM earlier e)
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM jsonb_object_keys(p_keys)),
    'repeated', (SELECT count(*) FROM rep),
    'sample', (SELECT COALESCE(jsonb_agg(r.cid), '[]') FROM (SELECT cid FROM rep ORDER BY cid LIMIT 5) r),
    'like', (SELECT COALESCE(jsonb_agg(e.corpus_seq), '[]') FROM (
      SELECT corpus_seq FROM earlier GROUP BY corpus_seq ORDER BY count(*) DESC, corpus_seq LIMIT 3) e)
  ) INTO v_out;
  RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION private.case_shape_repeats(JSONB, INTEGER[], UUID) FROM PUBLIC, anon, authenticated;

-- The refusal shown to the contributor, or NULL when the archive may be stored.
CREATE OR REPLACE FUNCTION private.case_shape_refusal_text(p_repeats JSONB)
RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN (p_repeats->>'total')::INTEGER >= 5
      AND (p_repeats->>'repeated')::INTEGER * 5 >= (p_repeats->>'total')::INTEGER
    THEN format('Templated cases: %s of %s cases repeat the wording of another case with only names or numbers changed (the limit is 20%%), e.g. %s%s. Write each question and answer new, from its own page; a template with new names is not a new case.',
      p_repeats->>'repeated', p_repeats->>'total',
      (SELECT string_agg(s, ', ') FROM jsonb_array_elements_text(p_repeats->'sample') s),
      CASE WHEN jsonb_array_length(p_repeats->'like') > 0 THEN
        '; closest earlier uploads: ' || (SELECT string_agg('corpus_' || lpad(l, 6, '0'), ', ') FROM jsonb_array_elements_text(p_repeats->'like') l)
      ELSE '' END)
  END;
$$;
REVOKE ALL ON FUNCTION private.case_shape_refusal_text(JSONB) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.refuse_case_shapes(p_keys JSONB, p_seen INTEGER[], p_uploader UUID)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_rep JSONB := private.case_shape_repeats(p_keys, p_seen);
  v_text TEXT := private.case_shape_refusal_text(v_rep);
BEGIN
  IF v_text IS NOT NULL THEN
    INSERT INTO private.case_shape_refusals (uploaded_by, cases, repeated)
    VALUES (p_uploader, (v_rep->>'total')::INTEGER, (v_rep->>'repeated')::INTEGER);
  END IF;
  RETURN v_text;
END;
$$;
REVOKE ALL ON FUNCTION private.refuse_case_shapes(JSONB, INTEGER[], UUID) FROM PUBLIC, anon, authenticated;

-- API and CLI uploads ask before they store anything.
CREATE OR REPLACE FUNCTION public.case_shape_refusal(p_keys JSONB, p_uploader UUID)
RETURNS TEXT
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT private.refuse_case_shapes(p_keys, '{}', p_uploader);
$$;
REVOKE ALL ON FUNCTION public.case_shape_refusal(JSONB, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.case_shape_refusal(JSONB, UUID) TO service_role;

CREATE OR REPLACE FUNCTION private.case_shape_key_list(p_keys JSONB)
RETURNS INTEGER[]
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT COALESCE(array_agg(DISTINCT x.k::INTEGER), '{}')
  FROM jsonb_each(CASE WHEN jsonb_typeof(p_keys) = 'object' THEN p_keys ELSE '{}'::JSONB END) c,
       jsonb_array_elements_text(c.value) x(k);
$$;
REVOKE ALL ON FUNCTION private.case_shape_key_list(JSONB) FROM PUBLIC, anon, authenticated;

-- The server screen of a website upload records the keys it computed itself (the browser's may
-- be missing or wrong) and gets the refusal the upload should have met.
CREATE OR REPLACE FUNCTION public.record_case_shapes(p_upload_id UUID, p_keys JSONB)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_rep JSONB := private.case_shape_repeats(p_keys, '{}', p_upload_id);
DECLARE v_known BOOLEAN := EXISTS (SELECT 1 FROM private.corpus_case_shapes s WHERE s.upload_id = p_upload_id AND s.keys = private.case_shape_key_list(p_keys));
BEGIN
  IF v_rep IS NULL OR v_known THEN RETURN NULL; END IF;
  INSERT INTO private.corpus_case_shapes (upload_id, keys, cases, repeated)
  VALUES (p_upload_id, private.case_shape_key_list(p_keys), (v_rep->>'total')::INTEGER, (v_rep->>'repeated')::INTEGER)
  ON CONFLICT (upload_id) DO UPDATE SET keys = EXCLUDED.keys, cases = EXCLUDED.cases, repeated = EXCLUDED.repeated;
  RETURN private.case_shape_refusal_text(v_rep);
END;
$$;
REVOKE ALL ON FUNCTION public.record_case_shapes(UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_case_shapes(UUID, JSONB) TO service_role;

CREATE OR REPLACE FUNCTION private.store_case_shapes()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_rep JSONB;
BEGIN
  v_rep := private.case_shape_repeats(NEW.r12_summary->'shape_keys', '{}', NEW.id);
  IF v_rep IS NOT NULL THEN
    INSERT INTO private.corpus_case_shapes (upload_id, keys, cases, repeated)
    VALUES (NEW.id, private.case_shape_key_list(NEW.r12_summary->'shape_keys'), (v_rep->>'total')::INTEGER, (v_rep->>'repeated')::INTEGER)
    ON CONFLICT (upload_id) DO UPDATE SET keys = EXCLUDED.keys, cases = EXCLUDED.cases, repeated = EXCLUDED.repeated;
  END IF;
  NEW.r12_summary := NEW.r12_summary - 'shape_keys';
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_corpus_uploads_store_shapes ON public.corpus_uploads;
CREATE TRIGGER trg_corpus_uploads_store_shapes
  BEFORE INSERT OR UPDATE OF r12_summary ON public.corpus_uploads
  FOR EACH ROW WHEN (NEW.r12_summary ? 'shape_keys')
  EXECUTE FUNCTION private.store_case_shapes();

CREATE OR REPLACE FUNCTION private.delete_case_shapes()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM private.corpus_case_shapes s USING old_rows o WHERE s.upload_id = o.id;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS trg_corpus_uploads_delete_shapes ON public.corpus_uploads;
CREATE TRIGGER trg_corpus_uploads_delete_shapes
  AFTER DELETE ON public.corpus_uploads REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION private.delete_case_shapes();

-- Website batches: each archive is compared with the stored ones and with those accepted
-- before it in the same batch. Three edits, each on an anchor that must occur exactly once.
DO $do$
DECLARE
  v_def TEXT := pg_get_functiondef('public.submit_corpus_uploads_batch(jsonb)'::regprocedure);
  v_from TEXT[] := ARRAY[
    '  v_seen_case_hashes TEXT[] := ARRAY[]::TEXT[];',
    '    SELECT NULLIF(o.metadata->>''size'', '''')::BIGINT',
    '    v_uid_new := gen_random_uuid();'
  ];
  v_to TEXT[] := ARRAY[
    '  v_seen_case_hashes TEXT[] := ARRAY[]::TEXT[];
  v_seen_shapes INTEGER[] := ARRAY[]::INTEGER[];
  v_shape_reason TEXT;',
    '    v_shape_reason := private.refuse_case_shapes(v_rec.r12_summary->''shape_keys'', v_seen_shapes, v_rec.owner_uid);
    IF v_shape_reason IS NOT NULL THEN
      v_out_statuses := array_append(v_out_statuses, ''skipped_duplicate'');
      v_out_reasons := array_append(v_out_reasons, v_shape_reason);
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

    SELECT NULLIF(o.metadata->>''size'', '''')::BIGINT',
    '    v_seen_shapes := v_seen_shapes || private.case_shape_key_list(v_rec.r12_summary->''shape_keys'');
    v_uid_new := gen_random_uuid();'
  ];
BEGIN
  IF position('refuse_case_shapes' IN v_def) > 0 THEN RETURN; END IF;
  FOR i IN 1 .. 3 LOOP
    IF (length(v_def) - length(replace(v_def, v_from[i], ''))) / length(v_from[i]) <> 1 THEN
      RAISE EXCEPTION 'submit_corpus_uploads_batch: shape anchor % not found exactly once', i;
    END IF;
    v_def := replace(v_def, v_from[i], v_to[i]);
  END LOOP;
  EXECUTE v_def;
END;
$do$;

-- Diagnostics: an open rule rejection older than a day is closed (the contributor was shown
-- the reason), and a new rejection of the same file replaces the earlier one, so the list
-- shows one line per file instead of one per attempt.
CREATE OR REPLACE FUNCTION private.sweep_content_diagnostics()
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.upload_diagnostics d
  SET status = 'resolved',
      resolved_at = now(),
      resolution_note = CASE
        WHEN EXISTS (SELECT 1 FROM public.corpus_uploads c WHERE c.uploaded_by = d.user_id AND c.created_at >= d.last_seen_at)
          THEN 'Auto-resolved: the upload rules refused this ZIP and showed the contributor why; they uploaded successfully afterwards.'
        WHEN d.last_seen_at < now() - interval '1 day'
          THEN 'Auto-resolved: the upload rules refused this ZIP and showed the contributor why; not retried for a day.'
        ELSE 'Auto-resolved: a later attempt of the same file was reported again.'
      END,
      updated_at = now()
  WHERE d.status = 'open'
    AND private.is_content_diagnostic(d.source, d.stage, d.error_code, d.diagnostics)
    AND (
      d.last_seen_at < now() - interval '1 day'
      OR EXISTS (
        SELECT 1 FROM public.corpus_uploads c
        WHERE c.uploaded_by = d.user_id AND c.created_at >= d.last_seen_at
      )
      OR EXISTS (
        SELECT 1 FROM public.upload_diagnostics n
        WHERE n.user_id = d.user_id AND n.file_name = d.file_name AND n.id <> d.id
          AND n.status = 'open'
          AND private.is_content_diagnostic(n.source, n.stage, n.error_code, n.diagnostics)
          AND (n.last_seen_at, n.id) > (d.last_seen_at, d.id)
      )
    );
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION private.sweep_content_diagnostics() FROM PUBLIC, anon, authenticated;
