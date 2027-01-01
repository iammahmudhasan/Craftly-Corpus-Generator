-- A batch_id is a label its author typed, not an identity (ADR 0060). Two chats often give two
-- different batches the same one ("r125-pilot-60-01"), and the second was refused as a duplicate.
-- Duplicates are decided by content alone: the file, the files inside it, the cases, and the
-- wording of the cases (ADR 0019). The same holds for case ids ("srq-01") in the case index.
-- Each edit is on an anchor that must occur exactly once. Safe to run twice.

DO $do$
DECLARE
  v_edit RECORD;
  v_def TEXT;
BEGIN
  FOR v_edit IN
    SELECT * FROM (VALUES
      (1, 'public.check_corpus_duplicates_batch(jsonb)',
       $a$        WHEN i.v21_batch_id IS NOT NULL AND i.v21_batch_id = ANY(v_matched_upload_v21_batches) THEN 'v21_batch_id'
$a$, ''),
      (2, 'public.check_corpus_duplicates_batch(jsonb)',
       $a$        WHEN i.v21_batch_id IS NOT NULL AND i.v21_batch_id = ANY(v_matched_idx_batches) THEN 'indexed_batch_id'
$a$, ''),
      (3, 'public.check_corpus_duplicates_batch(jsonb)',
       $a$  IF COALESCE(array_length(v_all_v21_batches, 1), 0) > 0 THEN
    SELECT COALESCE(array_agg(DISTINCT u.v21_batch_id), ARRAY[]::TEXT[])
    INTO v_matched_upload_v21_batches
    FROM public.corpus_uploads u
    WHERE u.v21_batch_id = ANY(v_all_v21_batches)
      AND u.is_trashed = false
      AND u.status <> 'failed';

    SELECT COALESCE(array_agg(DISTINCT b.batch_id), ARRAY[]::TEXT[])
    INTO v_matched_idx_batches
    FROM public.corpus_index_batches b
    WHERE b.batch_id = ANY(v_all_v21_batches)
      AND b.indexed_active = true;
  END IF;

$a$, ''),
      (4, 'public.submit_corpus_uploads_batch(jsonb)',
       $a$    IF v_rec.v21_batch_id IS NOT NULL AND v_rec.v21_batch_id = ANY(v_seen_v21_batches) THEN
      v_out_statuses := array_append(v_out_statuses, 'skipped_duplicate');
      v_out_reasons := array_append(v_out_reasons, 'Duplicate batch ID in submission');
      v_out_upload_ids := array_append(v_out_upload_ids, NULL::UUID);
      v_out_seqs := array_append(v_out_seqs, NULL::INTEGER);
      CONTINUE;
    END IF;

$a$, ''),
      (5, 'public.submit_corpus_uploads_batch(jsonb)',
       $a$      ELSIF v_ins_v21_batches[i] IS NOT NULL AND v_ins_v21_batches[i] = ANY(v_late_v21_batches) THEN
        v_late_reason := 'Already uploaded (duplicate batch ID)';
$a$, ''),
      (6, 'public.submit_corpus_uploads_batch(jsonb)',
       $a$    IF COALESCE(array_length(v_seen_v21_batches, 1), 0) > 0 THEN
      SELECT COALESCE(array_agg(DISTINCT u.v21_batch_id), ARRAY[]::TEXT[]) INTO v_late_v21_batches
      FROM public.corpus_uploads u WHERE u.v21_batch_id = ANY(v_seen_v21_batches) AND NOT u.is_trashed AND u.status <> 'failed';
    END IF;
$a$, ''),
      -- The trigger behind every insert.
      (7, 'public.assert_corpus_upload_not_duplicate(uuid,text,text,text,text[])',
       $a$  IF p_v21_batch_id IS NOT NULL AND length(trim(p_v21_batch_id)) > 0 AND EXISTS (
    SELECT 1 FROM public.corpus_uploads u
    WHERE u.v21_batch_id = p_v21_batch_id AND u.is_trashed = false AND u.status <> 'failed' AND u.id <> p_id
  ) THEN
    RAISE EXCEPTION 'duplicate_corpus_v21_batch_id: Duplicate batch ID already uploaded'
      USING ERRCODE = '23505';
  END IF;

$a$, ''),
      -- API and CLI commits: a taken case id is stored as "<id>@<batch>", which is never taken.
      (8, 'public.commit_screened_corpus_batch(jsonb)',
       $a$    WHERE c.cid = v_case->>'cid'
       OR c.raw_sha256 = v_case->>'raw_sha256'$a$,
       $a$    WHERE c.raw_sha256 = v_case->>'raw_sha256'$a$),
      (9, 'public.commit_screened_corpus_batch(jsonb)',
       $a$    VALUES (
      v_case->>'cid',
      v_batch_id,$a$,
       $a$    VALUES (
      CASE WHEN EXISTS (SELECT 1 FROM public.corpus_index_cases t WHERE t.cid = v_case->>'cid')
        THEN (v_case->>'cid') || '@' || v_batch_id ELSE v_case->>'cid' END,
      v_batch_id,$a$)
    ) AS e(n, fn, old_text, new_text) ORDER BY n
  LOOP
    v_def := pg_get_functiondef(v_edit.fn::regprocedure);
    IF position(v_edit.old_text IN v_def) = 0
       AND (v_edit.new_text = '' OR position(v_edit.new_text IN v_def) > 0) AND position('ADR 0060' IN v_def) > 0 THEN
      CONTINUE;
    END IF;
    IF (length(v_def) - length(replace(v_def, v_edit.old_text, ''))) / length(v_edit.old_text) <> 1 THEN
      RAISE EXCEPTION 'batch label: anchor % not found exactly once in %', v_edit.n, v_edit.fn;
    END IF;
    v_def := replace(v_def, v_edit.old_text, v_edit.new_text);
    -- The mark that lets a second run pass.
    IF position('ADR 0060' IN v_def) = 0 THEN
      v_def := regexp_replace(v_def, E'\nBEGIN\n', E'\nBEGIN\n  -- Content decides what is a duplicate, never a batch_id or a case id (ADR 0060).\n');
    END IF;
    EXECUTE v_def;
  END LOOP;
END;
$do$;
