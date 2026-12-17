# 0006 — Creation quality: defect trends, exemplars, focus areas

- **Status:** Accepted
- **Date:** 2026-12-17
- **Builds on:** [0004](0004-review-pipeline.md), [0005](0005-training-selection.md)

## Context

Review (0004) and training selection (0005) catch bad cases after they are written. Dropping
them costs contributor time and corpus size. The cheaper fix is upstream: show contributors what
good looks like, tell them what they personally get wrong, and show admins which defects the
generator prompt keeps producing.

## Decision

All of it lives in the `review` module (`src/features/review/reviewCoaching.*`,
`review.guidance.ts`), because it reads review results and the review module already imports
`training`; a separate module would create a cycle.

### SQL (migration `20261217170000_creation_quality.sql`, `schema.sql` section 27)

| Object | Who | What |
| --- | --- | --- |
| `case_exemplars` | RLS: admins read; everyone else only through the function below | Anonymous snapshot of a case (`content` jsonb, at most 400 KB), task, language, score, note |
| `private.exemplar_min_overall()` | — | 4.5; equals `EXEMPLAR_MIN_OVERALL` in `review.constants.ts` (sync check) |
| `list_exemplar_candidates()` | admin | Human-approved cases with final score ≥ 4.5, not yet featured |
| `feature_exemplar(upload, case, content, note)` | admin | Re-checks the score; content must be the same case and have messages |
| `set_exemplar_active(id, active)` | admin | Hide or show without deleting |
| `list_case_exemplars(task)` | any signed-in user | Active exemplars; never returns the upload or the author |
| `defect_trends(weeks)` | admin | Reviewed vs defective cases and tag counts, by week, task and contributor |

The snapshot is taken in the browser (`exemplarContent`: exhibits cut to 6,000 characters,
self-reported verdict removed) so contributors never need access to the author's archive.

### UI

- **Admin → Case Review → Coaching:** defect trends with a suggested prompt rule per tag
  (`DEFECT_GUIDANCE`), and the exemplar curation list (preview the case, add a note, feature).
- **Contributor → Training:** `UploadFeedbackNotice` above the upload area while they have unread
  needs-fix or rejected results; **Focus areas** (top tags with how to fix them) inside Review
  results; `ExemplarLibraryCard` with example cases filtered by task.

The upload notice is advice only. The server does not block uploads, because a contributor may
already have fixed the problem in the next archive.

## Consequences

- `DEFECT_GUIDANCE` must cover exactly the tags in `private.case_review_error_tags()`; the sync
  check fails otherwise.
- Defect trends only become meaningful once real reviews exist; until then the tab shows empty states.
- Prompt changes suggested by trends still go through the normal prompt release flow
  (`scripts/prompt-release.mjs`).
