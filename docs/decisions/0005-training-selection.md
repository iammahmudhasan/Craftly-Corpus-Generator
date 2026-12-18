# 0005 — Training selection: quality policy, frozen exports, weighted SFT

- **Status:** Accepted
- **Date:** 2026-12-17
- **Builds on:** [0004](0004-review-pipeline.md)

## Context

Review (0003, 0004) produces a final verdict per case in `case_quality`, but only a small sample
of cases is ever reviewed. Training needs one decision for **every** archive: keep it or not, which
reviewed cases to drop, and how much to trust the unreviewed rest. The decision must be
reproducible: a training run has to be repeatable after more reviews arrive.

## Decision

### One rule, in SQL

`private.training_archive_plan(policy)` (migration `20261217150000_training_selection.sql`,
`schema.sql` section 26) is the only place the rule lives. The website, the CLI and
`static-suite/r12_quality_manifest.py` only read its output.

**Policy** (`private.training_policy()` fills defaults and validates; the same defaults are in
`src/features/training/training.constants.ts`, and a sync check keeps them equal):

| Field | Default | Meaning |
| --- | --- | --- |
| `min_overall` | 3.5 | A reviewed case is kept only if its final verdict is Approved and its final score is at least this |
| `formats` | `r12` | `r12` = r12.1-zip/1; `legacy` = older v22 archives (not read by `r12_sft_export.py`) |
| `unreviewed_tiers` | new, standard, trusted | Contributor tiers whose unreviewed cases are kept |
| `tier_weights` | trusted 1.0, standard 0.8, new 0.6, at_risk 0.3 | Sample weight for unreviewed cases |
| `exclude_flagged` | true | Drop the unreviewed cases of archives flagged by review (same rule as `archive_review_flags()`) |

**Per archive:** excluded (format not selected, flagged, or tier not selected) or included with
the tier's weight for unreviewed cases. **Per reviewed case:** kept with weight
`final_overall / 5` when approved and at least `min_overall`; otherwise dropped with a reason
(`rejected`, `needs_fix`, `disputed`, `below_min_overall`). Human-approved cases are kept even
when their archive is excluded.

### Preview and frozen exports

- `training_selection_preview(policy)` (admin) returns totals: archives in and out by reason,
  estimated cases, human-approved cases, reviewed cases dropped by reason, by tier and by format.
  Case counts come from `r12_summary.case_count` or the length of `v21_case_raw_hashes`; legacy
  archives without either are reported as "unknown count".
- `create_training_export(name, policy)` (admin) freezes the plan into `training_exports` (policy
  and summary) and `training_export_items` (one row per archive that contributes anything:
  serial, storage path, SHA-256, format, tier, `unreviewed_weight`, and every reviewed case's
  decision). Later reviews do not change an export. Both tables are admin-read-only.

### Using an export

- **Website:** Case Review → **Training set** tab: policy form, live preview, "Freeze export", and
  "Manifest" to download the export as JSON.
- **CLI** (`corpus-cli`, admin API key): `action=training_exports` lists exports;
  `action=training_manifest&export_id=<id>&after_seq=<n>&limit=<≤500>&urls=1&ttl=<s>` pages
  through an export by serial, optionally with signed download URLs. Code:
  `supabase/functions/corpus-cli/training.ts`.
- **Training:** `python static-suite/r12_sft_export.py zips/ --out-dir out/ --quality-manifest
  manifest.json`. Archives are matched by the SHA-256 of the ZIP bytes; an archive not in the
  export is skipped; each kept row gets `weight` and `quality` (e.g. `human_approved`,
  `unreviewed_trusted`). `r12_quality_manifest.py pages*.json -o manifest.json` merges CLI pages.
  The summary reports `archives_not_in_export` and `dropped_by_quality`.
- **Older archives:** `r12_legacy_backfill.py` and `r12_case_prune.py` prepare local copies
  (metadata backfill, then dropping only the cases that fail `r12_validator`). Their
  `provenance.json` (file name → SHA-256 of the original ZIP, kept outside the archives so it
  cannot be forged by a contributor) lets `r12_sft_export.py` match the copies to the export.
- **Training mode:** the exporters (`r12_sft_export.py`, `r12_rlvr.py`, `r12_dpo_export.py`)
  and both prepare tools call `validate_r12_zip_bytes(..., training_mode=True)`. Per-case checks,
  train/evaluation leakage and variant families stay; upload batch-composition rules are skipped;
  `review.verdict = unreviewed_legacy` (written by `r12_legacy_backfill.py --mark-unreviewed-legacy`
  for old archives no one reviewed) is accepted. The upload gate never uses training mode.

## Consequences

- With no reviews yet, every contributor is `new`, so the default keeps every r12.1 archive at
  weight 0.6. Weights spread out as reviews accumulate.
- A trainer that ignores `weight` still gets the filtering; weighting is optional.
- Checks: `scripts/lib/training.checks.mjs` (via `npm run test:sync`) covers the model, schema
  parity, admin-only access, SQL/TypeScript default parity and that the CLI does not re-implement
  the rule. `static-suite/test_r12_quality_manifest.py` covers the manifest and the SFT export.
