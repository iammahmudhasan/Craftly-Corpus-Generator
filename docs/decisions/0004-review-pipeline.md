# 0004 — Review pipeline: blind queue, double review, gold cases, adjudication, feedback

- **Status:** Accepted
- **Date:** 2026-12-17
- **Builds on:** [0003](0003-admin-case-review.md)

## Context

The first version of case review (0003) let admins score sampled cases. It could not answer
three questions: **how reliable are the reviews?** (one reviewer per case, no way to measure
agreement or accuracy), **what is the final verdict of a case?** (no single record to filter
training data on), and **does the contributor learn anything?** (reviews were admin-only and the
author never saw them). The queue also showed the author's name, tier and self-reported verdict,
which biases the reviewer, and two admins could open the same archive at once.

## Decision

### Work is handed out per case and claimed

- `review_assignments` holds one row per case and reviewer task: `kind` is `sample`, `double`
  (second opinion) or `gold` (known answer). Status: `open`, `claimed`, `submitted`, `skipped`
  or `expired`.
- `next_review_task()` (admin only) returns, in order:
  1. your own unfinished claims (resume after closing the page);
  2. about one task in ten, a **gold case** you did not create, source or write;
  3. an **open second review** of someone else's case (`FOR UPDATE SKIP LOCKED`);
  4. a **new archive** from the contributor furthest behind their sample rate (tiers as in 0003).
- For a new archive the browser picks a stable random sample (2–3 cases) and calls
  `claim_review_cases()`. It takes an advisory lock per archive and raises `archive_taken` if
  another admin got there first. Claims last **45 minutes**. An expired second review goes back
  to the pool; other expired claims are released.
- `skip_review_archive()` releases your claims and never offers that archive to you again
  (`review_skips`); unreadable archives are skipped automatically.

### The queue is blind

`next_review_task()` returns no author name or id. The UI also hides the contributor's tier and
the case's self-reported verdict. Second reviews and gold cases look the same as any assigned case.

### The review form

- Six criteria scored 1–5 with a written **anchor for every score**
  (`src/features/review/review.rubric.ts`), plus per-task "check first" guidance.
- **Defect tags** (16, `private.case_review_error_tags()`, mirrored in `review.constants.ts`).
  At least one tag and a note are required unless the verdict is Approve.
- **Flagged passages:** select text in a message or the expected answer to attach the exact
  quote (≤ 500 chars, ≤ 20 per review, optional note). Stored in `case_reviews.highlights`.
- **Time spent**, counted only while the tab is visible, stored in `seconds_spent`.
- `submit_case_review(p_assignment_id, …)` checks the claim belongs to you. Re-submitting edits
  your review; every previous version is kept in `case_review_history` by a trigger.
- About one submitted sample in ten opens a `double` assignment for a different admin.

### One final verdict per case

`case_quality` (one row per case) is recomputed after every review and adjudication:

| Situation | Status | Final verdict |
| --- | --- | --- |
| Adjudicated | `adjudicated` | the adjudicator's |
| One review | `reviewed` | that review's |
| Two or more reviews, same verdict, overall within 1.0 | `agreed` | the shared verdict; overall averaged |
| Otherwise | `disputed` | none until adjudicated |

`list_disputed_cases()` shows disputes with reviewers as "Reviewer 1 / 2"; `adjudicate_case()`
records the final decision with a required reason (`case_adjudications`). Contributor tiers and
`contributor_review_stats()` now count final verdicts, so a case reviewed twice counts once.

### Measuring reviewers

- **Gold cases** (`review_gold_cases`): an admin turns any review into one (`make_gold_case()`);
  its verdict and tags become the expected answer. A gold attempt passes when the verdict matches
  and, unless the expected verdict is Approve, at least one expected tag is chosen.
- `review_quality_summary()`: double-review pairs, observed agreement, **Cohen's kappa** on
  verdicts, mean overall difference, open disputes and second reviews; per reviewer: reviews,
  median seconds, reviews under 20 seconds, gold pass rate and pair agreement.

### Feedback to contributors

- `my_case_feedback()` returns the signed-in author's reviewed cases: final verdict and score,
  tags, notes (adjudication first) and flagged passages. Reviewers stay anonymous. Disputed cases
  show "Under review" with no notes or tags.
- `acknowledge_case_feedback()` marks feedback read; a changed final verdict makes it unread again.
- The **Review results** card on the Data Generation page shows counts, the most common defects and
  each case. It is hidden until the contributor has a reviewed case.
- `archive_review_flags()` (admin) lists archives with a rejected case, two or more cases needing
  a fix, or at least half of the reviewed cases defective.

### Data and security

Migrations `20261217120000_review_pipeline.sql` and `20261217130000_review_feedback.sql`
(`schema.sql` sections 24 and 25). Every new table has RLS on, admin-only `SELECT` (authors also
read their own `case_quality` rows), and no direct writes: everything goes through
`SECURITY DEFINER` functions with `search_path = ''`. `next_review_archive()` and the old
`submit_case_review()` signature are dropped.

### Code

`src/features/review/`: `review.*` (queue), `reviewAdmin.*` (disputes, gold, reviewer quality,
flags), `reviewFeedback.*` (contributor card), `review.rubric.ts` (anchors and guidance).
Admin tabs: Queue, Disputes, Reviewer quality, Contributors.

## Consequences

- Training can filter on `case_quality.final_verdict` and `final_overall`; disputed cases have no
  final verdict and should be left out until adjudicated.
- Kappa is labelled "too few pairs" below 20 double-reviewed cases.
- With two admins, the adjudicator may also have reviewed the case; the database only forbids
  adjudicating your own archive.
- Checks: `scripts/lib/review.checks.mjs` (run by `npm run test:sync`) covers the form rules,
  assignment matching, highlights, the feedback summary, schema/migration parity, the blind
  queue, RLS on every new table, and SQL/TypeScript defect-tag parity.
