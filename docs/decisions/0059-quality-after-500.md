# 0059 — What 500 new archives showed, and what the checker now says about it

Date: 1 January 2027. Status: in force.

A contributor compared 30 of their archives with earlier ones and proposed eight rules. We measured
the newest 500 archives (30,776 cases, 30 December to 1 January) against 300 of 22–30 December.

| | newest 500 | 300 before |
| --- | --- | --- |
| real pages | 70.7% | 59.8% |
| Wikipedia among real pages | 55.7% | 70.0% |
| Bangla answers with Bangla digits only | 80.5% | 40.8% |
| quotes cut in mid-sentence | 0.6% | 1.2% |
| `resume` answers under 80 characters | 16.2% | 24.6% |
| exhibits that repeat another one | 32.9% | 26.6% |
| questions with an ending used ten times or more | 10.5% | 6.1% |
| tool lead-ins that are distinct | 81.3% | 88.9% |
| archives with a page our cleaner had damaged | 174 of 500 | 72 of 300 |

So the archives got better, except for repeated pages and repeated phrases; the largest fault was our
own (ADR 0057). The differences between contributors are larger than those between the weeks.

- The eight proposals agree with the measurements, except one. We do not ask for length as such: a
  rule on characters is met by padding. The checker points at answers under 80 characters, and the
  prompt says what such an answer leaves out.
- These are `BETTER` lines and prompt section R11, not reasons to refuse a ZIP. A hard quota on
  Wikipedia or phrases would refuse good work and teach people to get round it. The templated-work
  gate (ADR 0019) stays the hard limit.
- The checker learns rules the website already had: a quoted page is real, `answer_span.quote` is
  the page text, sealed answers, and how much `doc.read` returns. `finish` computes `answer_span`
  offsets from the quote. The mark in the manifest says which gate ran (`gate`: `full` or `short`).
- `normalizeDupKey` compares an object answer by its contents. Before, every object answer read
  "[object Object]", and two different ones were refused as duplicates.

Checks: `static-suite/test_corpus_check.py`, `scripts/lib/attribution.checks.mjs`.
