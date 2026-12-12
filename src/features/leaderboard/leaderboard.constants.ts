/** SessionStorage key suppressing redundant table queries when the relation is absent. */
export const MISSING_TABLE_CACHE_KEY = 'craftly_lb_missing_table_until';

/** SessionStorage key suppressing redundant Edge fallback calls when missing. */
export const MISSING_EDGE_CACHE_KEY = 'craftly_lb_missing_edge_until';

/** Duration to cache negative capability checks before re-probing. */
export const CAPABILITY_NEGATIVE_TTL_MS = 3 * 60 * 1000;

/** Canonical Supabase table backing live team leaderboard rows. */
export const LEADERBOARD_STATS_TABLE = 'corpus_leaderboard_stats';

/** Query parameter used for the contributor-safe Edge leaderboard endpoint. */
export const LEADERBOARD_EDGE_ACTION = 'action=leaderboard';
