# 0085 — Archives held back from training as a whole

Status: accepted, January 2027. Builds on [0005](0005-training-selection.md).

380 archives of 11 to 13 December 2026 break a rule about quality in every version the rules had in those days. The rule
was new then, and the page of the uploader did not know it yet. They are whole and safe
([0084](0084-old-uploads-are-checked-too.md)), and they were in the training plan with 8,495 cases. The maintainer decided
on 2 January 2027 that they do not train.

| rule | archives |
| --- | --- |
| tables whose numbers only go up by the same step (`linear_tables`) | 353 |
| long logs made of one repeated line (`log_flood`) | 10 |
| the layout from before r12 (`old_layout`) | 10 |
| a program call in a form that cannot run (`python_form`) | 3 |
| a fix without a failing run before it (`edit_without_failing_run`) | 2 |
| the same lines over and over in a page (`repeated_lines`) | 2 |

- **A list in the database**, `private.training_held_archives`, with the rule each one breaks. The plan leaves such an
  archive out with the reason `held_for_quality`, "Held back for quality" on the Training page.
- **The whole archive**, not only the case that broke the rule: the check stops at the first, so the others were never
  judged. A case of it that a person approved trains, as with every archive that is left out.
- **A copy takes the place of its original**, where the same case is also in an archive that trains (ADR 0067).
- **Nothing else changes**: number, status, file, downloads, counts and the leaderboard stay. Frozen exports stay as they are.
- **Back again**: `UPDATE private.training_held_archives SET released_at = now() WHERE upload_id = …`. The migration never
  holds one again that was released.

This is for archives that were let in and should not train. A new upload that breaks a rule is refused, and one broken case
gets a flag in `private.case_gate_flags`.

Checks: `scripts/local-staging/training-held.sql`, `scripts/lib/training.checks.mjs`.
