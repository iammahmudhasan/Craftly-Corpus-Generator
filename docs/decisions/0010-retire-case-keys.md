# 0010 — Retire the write-only case-key table

- **Status:** Accepted
- **Date:** 2026-12-17
- **Follows:** [0009](0009-fast-intake-lookups.md)

## Context

0009 found that the database (855 MB) is larger than the instance's memory, and the free plan
allows 500 MB. One table held most of it:

| Table | Rows | Size |
| --- | --- | --- |
| `corpus_index_keys` | 1,690,734 | 548 MB (heap 196 MB, primary key 245 MB, `key` index 87 MB, `cid` index 20 MB) |
| `corpus_index_cases` | 36,044 | 113 MB |
| `corpus_role_targets` | 110,468 | 76 MB |
| `corpus_uploads` | 9,648 | 52 MB |

`corpus_index_keys` stores derived `(key, cid)` pairs. Only `commit_screened_corpus_batch` touched
it, with `INSERT … ON CONFLICT DO NOTHING`. No function, view, policy, edge function, client or
Python code reads it. Since the statistics reset on 2026-11-19, its index scans equal its inserts
(the conflict checks), and the `key` index was never scanned. Nothing references the table; it
only references `corpus_index_cases`.

## Decision

Migration `20261217230000_retire_case_keys`:

- `commit_screened_corpus_batch` no longer writes keys. Payloads that still carry `keys` remain
  valid; the field is ignored. The rest of the function is unchanged.
- `corpus_index_keys` is emptied with `TRUNCATE` (no `CASCADE`). The table, its primary key and its
  grants stay.
- The `key` and `cid` secondary indexes are dropped.

Corpus rows (`corpus_uploads`), the stored archives, and the duplicate-check tables
(`corpus_case_hashes`, `corpus_index_cases`, `corpus_role_targets`) are not changed. The keys can
be recomputed from the archives if a reader is ever needed.

## Consequences

- About 548 MB is freed, which brings the database under the 500 MB free-plan limit.
- More of the hot indexes stay in memory, so fewer first queries are slow.
- Legacy commits do fewer inserts per case.
- `scripts/lib/recovery.checks.mjs` checks that the commit RPC no longer writes keys and that the
  truncate does not cascade.
