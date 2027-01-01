# 0061 — Plan sixty situations before writing sixty cases

Date: 1 January 2027. Status: in force.

About 400 ZIPs were refused by the templated-work gate (ADR 0019), and their authors learned it only
on upload. We measured the newest 490 archives: 357 cases repeat the wording of another case in the
same ZIP, and 348 of them belong to the four calculation behaviours. The AI took one situation and
asked it again with other numbers. The prompt forbade this in one point of section R10, far from the
steps the AI follows, and the checker inside the prompt did not measure it.

- Section O10 now has **Plan first**: a table with one row per case (who asks, with what in hand, what
  is unknown, how it is worked out), what makes two rows the same, examples, and writing in groups of
  ten with the checker run after each.
- `static-suite/corpus_check.py` computes the website's shape keys itself (`shape_keys`,
  `worded_alike`, `templated`), so the copy inside the prompt finds templated work too. 20% or more
  is a problem, as on the website; below that every pair gets a `BETTER` line, except a twin that
  names its original in `variant_of`.
- The gate and its limit are unchanged. Only the server can compare with the ZIPs of other members.

Checks: `static-suite/test_case_shape.py` (keys shared with the website through
`static-suite/fixtures/case_shape_cases.json`). Measure again after about 500 new archives.
