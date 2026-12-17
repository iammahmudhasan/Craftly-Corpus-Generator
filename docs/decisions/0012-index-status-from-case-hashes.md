# 0012 — Index status from the case-hash index

- **Status:** Accepted
- **Date:** 2026-12-18
- **Follows:** [0009](0009-fast-intake-lookups.md)

## Context

`corpus_reconciliation_state.index_status` gates three endpoints in `corpus-upload`: the
generation plan (`GET`), the API ZIP upload and the signed CLI upload. Each answers
`503 index_incomplete` unless the status is `ready`.

`run_corpus_storage_and_index_audit` called an upload unindexed when the legacy V21 index
(`corpus_index_batches`) had no row for it. That index took its last archive on 2026-12-10;
R12 commits do not write to it. By 2026-12-17, 5,414 live uploads (all 3,761 R12 archives and
1,653 legacy ones) were missing from it, so the status stayed `stale` and the three endpoints
always answered 503.

Intake duplicate checks use `corpus_case_hashes`, which every commit writes in the same
transaction. All 5,592 live uploads that carry case hashes are in it.

## Decision

Migration `20261218003000_case_hash_index_audit`: an upload is unindexed when it carries case
hashes (`v21_case_raw_hashes`) that `corpus_case_hashes` does not hold. All other drift rules stay
as they were: missing storage objects (`partial`), uploads without a serial, and legacy index rows
whose upload is gone (`stale`).

## Consequences

- The status is `ready` again and the gated endpoints work. A real gap in the duplicate index
  still turns it `stale` (checked by deleting one upload's hashes in a rolled-back test).
- `corpus_index_batches` and `corpus_index_cases` still feed the coverage snapshot and legacy
  duplicate checks. They are frozen, not retired; retiring them is a separate decision.
