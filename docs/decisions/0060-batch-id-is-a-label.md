# 0060 — A batch_id is a label, not an identity

Status: accepted (2027-01-01)

## Problem

A ZIP whose `manifest.json` carried a `batch_id` that some earlier ZIP already had was refused as
"Already uploaded (duplicate batch ID)", even when every case in it was new. The `batch_id` is text
that an AI or its author makes up, often something short like `pilot-60-01`. With thousands of
archives stored, such a clash only becomes more likely. The API and CLI path had the same fault a
second time: a case id (`srq-01`) that another archive used refused the whole ZIP.

## Decision

Only content decides what is a duplicate:

| Check | Refuses |
| --- | --- |
| SHA-256 of the ZIP | the same file |
| hash of the files inside | the same archive packed again |
| hash of each case | an archive that holds a case the corpus already has |
| shape keys (ADR 0019) | a batch of 5 or more cases where 20% repeat the wording of other cases |

- Website: `classifyIncomingFilesByHash`, `check_corpus_duplicates_batch`,
  `submit_corpus_uploads_batch` and the insert trigger (`assert_corpus_upload_not_duplicate`) no
  longer look at `batch_id`. `corpus_uploads.v21_batch_id` may hold one value many times.
- API and signed CLI upload: `corpus_index_batches.batch_id` is a primary key, so a second archive
  with a known label is indexed as `<batch_id>-<first 8 of its SHA-256>` (`ownBatchKey`). Sending
  the same file again still answers `already_indexed`. A case id that is taken is indexed as
  `<case_id>@<batch>`. The ZIP itself is not changed.
- Recovery of staged files matches on content only.

Migration `20270101010000_batch_id_is_a_label.sql`; checks in `scripts/lib/batch-label.checks.mjs`
and `scripts/local-staging/batch-label.sql` (110 different files with one `batch_id`, all stored).

## Templated work stays refused, but is said earlier

The case that led here looked like a duplicate problem and was not: of about a hundred ZIPs, nearly
all were refused by the templated-work gate. That gate stays. What changes:

- The downloadable checker (`public/corpus_check.py`) measures it before the upload, with the same
  keys as the website (`shape_keys` in `static-suite/corpus_check.py`, one fixture for both). It names the pairs.
- `python corpus_check.py FOLDER` (or several ZIPs) checks every ZIP and compares each with the ones
  before it, because a template spread over many ZIPs is refused as well. Only the server can
  compare with the uploads of other members.
- A refused ZIP gets the **Copy … for your AI** button, and the refusal shows in upload diagnostics
  as a rule rejection (`templated_cases`), so an admin sees it.
