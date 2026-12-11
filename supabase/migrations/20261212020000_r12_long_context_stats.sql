-- Extend get_corpus_r12_mix_stats() with frontier 32K+ long-context & multi-file repo telemetry.

CREATE OR REPLACE FUNCTION public.get_corpus_r12_mix_stats()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_total_batches BIGINT := 0;
  v_total_cases BIGINT := 0;
  v_multiturn_10plus BIGINT := 0;
  v_tools_with_recovery BIGINT := 0;
  v_noise_cases BIGINT := 0;
  v_noise_late_correction BIGINT := 0;
  v_program_test_cases BIGINT := 0;
  v_long_doc_cases BIGINT := 0;
  v_frontier_32k_cases BIGINT := 0;
  v_multi_exhibit_cases BIGINT := 0;
  v_multi_file_repo_cases BIGINT := 0;
  v_total_tool_turns BIGINT := 0;
  v_reasoned_tool_turns BIGINT := 0;
  v_tool_reasoning_cases BIGINT := 0;
  v_tasks JSONB := '{}'::JSONB;
  v_languages JSONB := '{}'::JSONB;
BEGIN
  IF (SELECT auth.uid()) IS NULL
     AND COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role') THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT
    COUNT(*),
    COALESCE(SUM(COALESCE((u.r12_summary->>'case_count')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'multiturn_10plus')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'tools_with_recovery')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'noise_cases')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'noise_late_correction')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'program_test_cases')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'long_doc_cases')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'frontier_32k_cases')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'multi_exhibit_cases')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'multi_file_repo_cases')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'total_tool_turns')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'reasoned_tool_turns')::BIGINT, 0)), 0),
    COALESCE(SUM(COALESCE((u.r12_summary->>'tool_reasoning_cases')::BIGINT, 0)), 0)
  INTO
    v_total_batches,
    v_total_cases,
    v_multiturn_10plus,
    v_tools_with_recovery,
    v_noise_cases,
    v_noise_late_correction,
    v_program_test_cases,
    v_long_doc_cases,
    v_frontier_32k_cases,
    v_multi_exhibit_cases,
    v_multi_file_repo_cases,
    v_total_tool_turns,
    v_reasoned_tool_turns,
    v_tool_reasoning_cases
  FROM public.corpus_uploads u
  WHERE u.is_trashed = false
    AND u.status <> 'failed'
    AND u.format_version = 'r12.1-zip/1'
    AND u.r12_summary IS NOT NULL;

  SELECT COALESCE(jsonb_object_agg(k, cnt), '{}'::JSONB) INTO v_tasks
  FROM (
    SELECT e.key AS k, SUM((e.value)::BIGINT) AS cnt
    FROM public.corpus_uploads u,
         LATERAL jsonb_each_text(COALESCE(u.r12_summary->'tasks', '{}'::JSONB)) AS e
    WHERE u.is_trashed = false
      AND u.status <> 'failed'
      AND u.format_version = 'r12.1-zip/1'
      AND u.r12_summary IS NOT NULL
    GROUP BY e.key
  ) t;

  SELECT COALESCE(jsonb_object_agg(k, cnt), '{}'::JSONB) INTO v_languages
  FROM (
    SELECT e.key AS k, SUM((e.value)::BIGINT) AS cnt
    FROM public.corpus_uploads u,
         LATERAL jsonb_each_text(COALESCE(u.r12_summary->'languages', '{}'::JSONB)) AS e
    WHERE u.is_trashed = false
      AND u.status <> 'failed'
      AND u.format_version = 'r12.1-zip/1'
      AND u.r12_summary IS NOT NULL
    GROUP BY e.key
  ) l;

  RETURN jsonb_build_object(
    'format_version', 'r12.1-zip/1',
    'total_batches', v_total_batches,
    'total_cases', v_total_cases,
    'tasks', v_tasks,
    'languages', v_languages,
    'multiturn_10plus', v_multiturn_10plus,
    'tools_with_recovery', v_tools_with_recovery,
    'noise_cases', v_noise_cases,
    'noise_late_correction', v_noise_late_correction,
    'program_test_cases', v_program_test_cases,
    'long_doc_cases', v_long_doc_cases,
    'frontier_32k_cases', v_frontier_32k_cases,
    'multi_exhibit_cases', v_multi_exhibit_cases,
    'multi_file_repo_cases', v_multi_file_repo_cases,
    'total_tool_turns', v_total_tool_turns,
    'reasoned_tool_turns', v_reasoned_tool_turns,
    'tool_reasoning_cases', v_tool_reasoning_cases
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_corpus_r12_mix_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_corpus_r12_mix_stats() TO authenticated, service_role;
