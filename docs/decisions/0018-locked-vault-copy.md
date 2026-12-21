# 0018 — A second copy of every archive that nobody can delete

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

Archives live in one R2 bucket. A leaked key, a bug or a wrong command could delete them, and the
nightly database backup does not hold the files.

## Decision

- Bucket `craftly-corpus-vault` has R2 lock rules: `archives/` and `db-backups/archive/` for good,
  `db-backups/daily/` for 35 days (a lifecycle rule deletes those after 36).
- Cron `r2-vault-sync` runs every five minutes and copies up to 150 archives per run inside R2, so no
  bytes pass through the function. 500 per run hit the edge CPU limit.
- The key carries the SHA-256, so a changed file becomes a new object and never needs an overwrite.
- `corpus_r2_objects.vaulted_at` marks a copied object; a new SHA-256 clears the mark. The health
  check `vault_lag` warns when a copy is more than two hours late.

## Limits

- Storage is paid twice.
- An archive an admin deletes stays in the vault until the lock rule is lifted by hand (runbook,
  section 9).
- Both buckets are in the same Cloudflare account. Someone who can sign in to that account can
  remove the lock rules, so its two-factor sign-in matters.
