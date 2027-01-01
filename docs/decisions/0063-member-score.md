# 0063 — A score for the corpora of each member, seen by the CEOs

Date: 1 January 2027. Status: in force.

The leaderboard counts archives, so it rewards whoever repeats one case many times. The CEOs asked to
see whose corpora are good and whose are augmented: one case written again with other names and numbers.

- The leaderboard has a second view, **Score**, for CEOs (`profiles.is_ceo`, which the Chairman has too).
  `member_quality_board` refuses everybody else, also admins, and asks for the second sign-in step.
- **The 100 points:** 50 for cases that repeat no other case, 30 for cases whose pages, tool results and
  numbers were replayed without a failure, 20 for cases without a known fault. An open row of
  `case_gate_flags` is a fault, except pages our own cleaner changed (ADR 0057).
- **Augmented** is a member with 20% or more repeated cases, the limit of the upload gate (ADR 0019);
  from 5% it is "partly". Repeated means the same wording with names and numbers left out.
- Archives in the format before R12 are counted, not scored. Below 300 cases the page says "too few to judge".

What it does not say: whether an answer is right or well written. Only people can, and no case has been
reviewed yet. A template whose sentences are reworded each time is not found. The replay check is new, so
early archives lose its points through no fault of their authors. Do not decide about a person from the
number alone; open the cases first.

Checks: `scripts/lib/member-quality.checks.mjs`, `scripts/local-staging/member-quality.sql`.
