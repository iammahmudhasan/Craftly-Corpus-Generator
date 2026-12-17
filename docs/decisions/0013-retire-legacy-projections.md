# 0013 — Retire the legacy V21 projection data

- **Status:** Accepted
- **Date:** 2026-12-18
- **Follows:** [0010](0010-retire-case-keys.md), [0012](0012-index-status-from-case-hashes.md)

## Context

The legacy V21 index took its last archive on 2026-12-10; every upload since then is an R12
web upload. Two parts of it still used most of its space:

| Data | Rows | Size |
| --- | --- | --- |
| `corpus_index_cases.view_json` + `novelty_signals` | 36,044 | ~65 MB stored (~105 MB as JSON) |
| `corpus_role_targets` | 110,468 | 76 MB |

They fed only the in-memory diversity check of the API ZIP and signed CLI paths, which loaded
both tables in full on every commit. Exact duplicates now come from `corpus_case_hashes`:
`legacy_case_hashes_backfill` copied every legacy case hash into it,
`duplicate_check_case_hashes` stopped reading `corpus_index_cases`, and the edge paths no longer
load the tables.

## Decision

Migration `20261218007000_retire_legacy_projections`:

- `commit_screened_corpus_batch` keeps its cid/raw/norm duplicate guard and writes slim
  `corpus_index_cases` rows, but no longer writes `view_json`, `novelty_signals` or role targets,
  and no longer checks role-target conflicts;
- drops `corpus_index_cases.view_json` and `novelty_signals`;
- empties `corpus_role_targets` (the table stays, so old migrations still apply).

`VACUUM FULL public.corpus_index_cases` is run once afterwards, outside a transaction, to return
the space.

Before the change a permanent, restore-tested copy was taken with the backup workflow
(`archive_label` = `legacy-v21`): `db-backups/archive/craftly-2026-12-17-legacy-v21.dump.gpg` in
R2. Its restore test matched 36,044 `corpus_index_cases` and 110,468 `corpus_role_targets` rows.
Retention never deletes `archive/`.

## Consequences

- The database shrinks by roughly 150 MB, well away from the 500 MB plan limit.
- Near-duplicate (diversity) checks on the API and CLI paths compare only within the batch; the
  R12 web path never used the legacy pools.
- The dropped data can be read again only by restoring the archive dump into a scratch database.
