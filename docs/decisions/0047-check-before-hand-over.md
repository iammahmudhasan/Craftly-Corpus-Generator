# 0047: The prompt carries its own check, and a refusal names every problem

Status: accepted, 23 December 2026.

## Why uploads failed

Members make a batch in a chat with an AI and upload it on the website. On 21 to 23 December most of those ZIPs were refused. The
conversations were fine; the form was not: a field written as a string in one of the last cases, a field missing from
`library/index.json`, an old hash, a number no tool had printed. Two things of ours made it worse:

- O8 told the AI to run `intake_check.py`, which only somebody with this repository has. So nothing was checked before hand-over.
- The website stopped at the first problem of the manifest, of the library and of each case, and showed four. A member fixed one,
  uploaded, and met the next.

## Decision

- Section O10 ends the prompt: what the ZIP holds, the mistakes that failed uploads, and `corpus_check.py`, which the AI runs before
  it hands the ZIP over. `finish` fills in what is computed (offsets, receipts, hashes); it never writes wording, sources or reviews.
- `static-suite/corpus_check.py` is the source. `python3 -I static-suite/build_corpus_check.py` puts it into both prompt copies and
  writes `public/corpus_check.py`, which also holds the whole Python gate. Run it after changing any `static-suite/r12_*.py` that the
  validator imports; `test_corpus_check.py` fails when a copy is out of date.
- The website validator collects the problems of the manifest, the library and all cases (up to 300). **Copy all problems for your AI**
  on a refused file gives them in one paste. The server still stops at the first one: it only guards.
- The AI hands over the ZIP without asking (24 December). O10 first told it to wait until a person had read every case; members got
  a list of 60 cases and a question instead of a file. `finish` now writes `review` itself, with the reviewer `craftly-auto-check`,
  where there is none or only the name of the prompt's examples. The record says what is true: a program checked the case. A person
  reviews in the workspace (`case_reviews`), which is what the training selection reads; the archive's field never counted there.
- The upload does the same (1 January 2027). A member's 108 ZIPs, sent with an API key, were all refused because no case had a
  review, although `finish` would have written one. The browser, the server and the CLI now write the `craftly-auto-check` record
  where `review` is missing, empty or names nobody, and turn Bangla digits of its date into English ones (`r12.reviewRecord.ts`,
  its edge copy, `r12_review_record.py`). What a person stated is never changed: a verdict other than `approved`, and a named
  reviewer without a date, are still refused. The legacy backfill keeps marking old cases as unreviewed.
- `BETTER` lines are advice from the audit of archives 11876 to 11991 and never block.
- Saved real pages are no longer refused for their own tables, repeated lines or a vendor name in the library, nor for mailing-list
  addresses (`python-dev@python.org`) and the reserved `example.com` domains.

## What the audit found (116 archives, 6,070 cases)

228 cases in 84 archives would be refused when the replay check starts to refuse on 27 December; 210 of them state a number that nothing
showed. 23% of the search cases quote half a sentence, 59% of the pages are invented, and three in four filled `conflicts` name no
conflict, because the prompt asked for a share of 80%. O10 and R9 now say so.
