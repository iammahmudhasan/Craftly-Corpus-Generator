-- Single-pass Postgres aggregation for GET /functions/v1/corpus-upload coverage snapshot
-- avoiding 30k+ row transfers into Edge Function memory and avoiding temp-table DDL locks.

CREATE OR REPLACE FUNCTION public.get_corpus_coverage_snapshot(
  p_limit INT DEFAULT 12,
  p_after_family TEXT DEFAULT '',
  p_after_domain TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH params AS (
    SELECT
      LEAST(GREATEST(COALESCE(p_limit, 12), 1), 200) AS lim,
      COALESCE(p_after_family, '') AS after_family,
      COALESCE(p_after_domain, '') AS after_domain
  ),
  batch_stats AS (
    SELECT COUNT(*)::bigint AS archives
    FROM public.corpus_index_batches
    WHERE indexed_active = true
  ),
  case_stats AS (
    SELECT
      COUNT(*)::bigint AS case_records,
      COUNT(*) FILTER (WHERE is_root)::bigint AS independent_records
    FROM public.corpus_index_cases
  ),
  unique_roots AS (
    SELECT DISTINCT ON (c.norm_sha256)
      c.norm_sha256,
      COALESCE(c.track, 'unknown') AS track,
      COALESCE(c.language, 'unknown') AS language,
      COALESCE(c.difficulty, 'unknown') AS difficulty,
      COALESCE(c.family, 'unknown') AS family,
      COALESCE(c.domain, 'unknown') AS domain,
      ARRAY(SELECT DISTINCT k FROM jsonb_array_elements_text(COALESCE(c.keywords, '[]'::jsonb)) AS k) AS keywords
    FROM public.corpus_index_cases c
    WHERE c.is_root = true
    ORDER BY c.norm_sha256, c.cid
  ),
  root_totals AS (
    SELECT COUNT(*)::bigint AS distinct_primary_cases FROM unique_roots
  ),
  track_agg AS (
    SELECT COALESCE(jsonb_object_agg(track, cnt), '{}'::jsonb) AS val
    FROM (SELECT track, COUNT(*)::int AS cnt FROM unique_roots GROUP BY track) s
  ),
  lang_agg AS (
    SELECT COALESCE(jsonb_object_agg(language, cnt), '{}'::jsonb) AS val
    FROM (SELECT language, COUNT(*)::int AS cnt FROM unique_roots GROUP BY language) s
  ),
  diff_agg AS (
    SELECT COALESCE(jsonb_object_agg(difficulty, cnt), '{}'::jsonb) AS val
    FROM (SELECT difficulty, COUNT(*)::int AS cnt FROM unique_roots GROUP BY difficulty) s
  ),
  kw_agg AS (
    SELECT COALESCE(jsonb_object_agg(kw, cnt), '{}'::jsonb) AS val
    FROM (
      SELECT kw, COUNT(*)::int AS cnt
      FROM unique_roots r, LATERAL unnest(r.keywords) AS kw
      GROUP BY kw
    ) s
  ),
  fam_counts AS (
    SELECT family AS name, COUNT(*)::int AS roots FROM unique_roots GROUP BY family
  ),
  fam_after AS (
    SELECT fc.name, fc.roots
    FROM fam_counts fc, params p
    WHERE fc.name > p.after_family
    ORDER BY fc.name COLLATE "C" ASC
    LIMIT (SELECT lim + 1 FROM params)
  ),
  fam_page AS (
    SELECT name, roots FROM fam_after LIMIT (SELECT lim FROM params)
  ),
  dom_counts AS (
    SELECT domain AS name, COUNT(*)::int AS roots FROM unique_roots GROUP BY domain
  ),
  dom_after AS (
    SELECT dc.name, dc.roots
    FROM dom_counts dc, params p
    WHERE dc.name > p.after_domain
    ORDER BY dc.name COLLATE "C" ASC
    LIMIT (SELECT lim + 1 FROM params)
  ),
  dom_page AS (
    SELECT name, roots FROM dom_after LIMIT (SELECT lim FROM params)
  ),
  target_eval AS (
    SELECT
      t.id,
      t.where_clause AS "where",
      t.min_roots::int AS minimum,
      (
        SELECT COUNT(*)::int
        FROM unique_roots r
        WHERE (t.where_clause->>'keyword' IS NULL OR (t.where_clause->>'keyword') = ANY(r.keywords))
          AND (t.where_clause->>'track' IS NULL OR r.track = (t.where_clause->>'track'))
          AND (t.where_clause->>'language' IS NULL OR r.language = (t.where_clause->>'language'))
          AND (t.where_clause->>'difficulty' IS NULL OR r.difficulty = (t.where_clause->>'difficulty'))
          AND (t.where_clause->>'family' IS NULL OR r.family = (t.where_clause->>'family'))
          AND (t.where_clause->>'domain' IS NULL OR r.domain = (t.where_clause->>'domain'))
      ) AS observed
    FROM public.corpus_coverage_targets t
  ),
  gap_rows AS (
    SELECT
      id,
      "where",
      minimum,
      observed,
      (minimum - observed) AS additional_roots
    FROM target_eval
    WHERE observed < minimum
  ),
  top_gaps AS (
    SELECT *
    FROM gap_rows
    ORDER BY (observed::double precision / GREATEST(minimum, 1)) ASC, additional_roots DESC, id COLLATE "C" ASC
    LIMIT (SELECT lim FROM params)
  )
  SELECT jsonb_build_object(
    'basis', 'indexed TRAIN archive inventory; unique normalized primary cases',
    'archives', (SELECT archives FROM batch_stats),
    'case_records', (SELECT case_records FROM case_stats),
    'independent_records', (SELECT independent_records FROM case_stats),
    'distinct_primary_cases', (SELECT distinct_primary_cases FROM root_totals),
    'linked_variants', (SELECT case_records - independent_records FROM case_stats),
    'by_track', (SELECT val FROM track_agg),
    'by_language', (SELECT val FROM lang_agg),
    'by_difficulty', (SELECT val FROM diff_agg),
    'families', jsonb_build_object(
      'items', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', name, 'roots', roots) ORDER BY name COLLATE "C") FROM fam_page), '[]'::jsonb),
      'distinct_labels', (SELECT COUNT(*)::int FROM fam_counts),
      'next_after', CASE WHEN (SELECT COUNT(*) FROM fam_after) > (SELECT lim FROM params) THEN (SELECT name FROM fam_page ORDER BY name COLLATE "C" DESC LIMIT 1) ELSE NULL END
    ),
    'domains', jsonb_build_object(
      'items', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', name, 'roots', roots) ORDER BY name COLLATE "C") FROM dom_page), '[]'::jsonb),
      'distinct_labels', (SELECT COUNT(*)::int FROM dom_counts),
      'next_after', CASE WHEN (SELECT COUNT(*) FROM dom_after) > (SELECT lim FROM params) THEN (SELECT name FROM dom_page ORDER BY name COLLATE "C" DESC LIMIT 1) ELSE NULL END
    ),
    'keyword_root_counts', (SELECT val FROM kw_agg),
    'under_target_groups', (SELECT COUNT(*)::int FROM gap_rows),
    'suggested_gaps', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', id,
          'where', "where",
          'minimum', minimum,
          'observed', observed,
          'additional_roots', additional_roots
        )
        ORDER BY (observed::double precision / GREATEST(minimum, 1)) ASC, additional_roots DESC, id COLLATE "C" ASC
      )
      FROM top_gaps
    ), '[]'::jsonb),
    'policy', 'operator_targets',
    'guidance', 'Select an under-target group and design a new decision, evidence pattern or solution method. Submit the ZIP for a fresh check.'
  );
$$;

REVOKE ALL ON FUNCTION public.get_corpus_coverage_snapshot(INT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_corpus_coverage_snapshot(INT, TEXT, TEXT) TO service_role;
