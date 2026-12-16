# 0003 — Admin case review (human QA with rubric scores)

- **Status:** Accepted; the queue, review form and statistics were replaced by [0004](0004-review-pipeline.md)
- **Date:** 2026-12-17

## Context

On 2026-12-16 none of the 9,250 uploaded archives (68,868 cases) had been checked by a person.
The upload gate checks structure and grounding, but the `review` block inside each case is written
by the contributor's own pipeline: archive #9208 had 29 of 30 cases signed `craftly-qa-01` (the
example name from the generator prompt), and a `needs_fix` case was relabelled `approved` with
the fix still pending. A review that the author writes cannot be trusted.

## Decision

**Admins review sampled cases inside the website; contributors cannot see or use it.**

- **Data:** `public.case_reviews` (migration `20261217090000_case_reviews.sql`, `schema.sql`
  section 23). One row per (archive, case, reviewer) with six integer scores (1–5), the average
  (`overall`), a verdict (`approved` / `needs_fix` / `rejected`) and notes.
- **Who:** every function checks `private.is_current_user_admin()`. Rows are readable by admins
  only; nobody can write the table directly. Writes go through `submit_case_review()`.
- **Trust:** the reviewer is `auth.uid()`, never a name from the case JSON. A check constraint
  and the RPC both forbid reviewing your own archive. A verdict other than `approved` needs notes.
- **Rubric:** correctness, grounding, naturalness, language quality, difficulty, training value
  (`private.case_review_criteria()`; mirrored for display in `src/features/review/review.constants.ts`).
- **Sampling:** `private.contributor_review_quality()` gives each contributor a tier:
  - `new`: fewer than 10 reviewed cases; 20% of their archives sampled.
  - `at_risk`: average below 3.0 or more than 20% rejected; 25% sampled.
  - `trusted`: average 4.2 or above and at most 5% rejected; 5% sampled.
  - `standard`: everyone else; 10% sampled.

  `next_review_archive(p_skip)` (dropped in 0004; replaced by `next_review_task()`) picked the contributor furthest behind their rate. It then picked
  one of their unreviewed archives at random, never the caller's own. The website opens that
  archive with a 60-second signed URL, unzips it in the browser, and shows a stable random
  sample: 3 cases for `new` / `at_risk`, 2 otherwise. Both archive formats are read: r12.1
  `cases.jsonl` and v22 `CASES.jsonl`.
- **Board:** `contributor_review_stats()` lists contributors lowest score first, with tier,
  sample rate, approve/fix/reject counts and coverage. The latest reviews are listed below it.
- **UI:** `src/features/review/` (Review queue and Contributor quality tabs). The `review` nav
  item is `adminOnly`: the desktop sidebar and the phone Profile hub hide it from contributors.
  A contributor who opens `#review` sees an "Admins only" card, and the database refuses them
  anyway.

## Consequences

- Reviews do not change an archive's training or quality status yet. They feed scores and
  tiers; 0004 adds the per-case final verdict (`case_quality`) that training can filter on.
- An archive counts as reviewed once any of its cases has a review, so leaving mid-archive moves
  the queue on to another archive.
- Checks: `scripts/lib/review.checks.mjs`, run by `npm run test:sync`. It covers parsing of both
  formats, sampling, form rules, and the SQL guarantees, including schema/migration parity.
