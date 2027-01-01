# 0057 — A page keeps its own words

Date: 1 January 2027. Status: in force.

## What went wrong

Every upload passes a cleaner that takes AI credits ("written by Gemini") out of the data. It also
looked for the names alone, everywhere, pages included. "Claude Monet", "Jean-Claude", "magnum opus"
and "GPT-3" in a real source became "Craftly's Development Team". Of 500 archives uploaded from
30 December to 1 January, 174 hold at least one page changed this way.

It also moved the text of the page. `answer_span` offsets were not moved with it, so an archive that
passed `corpus_check.py` was refused on the website: "must quote the exhibit text word for word".

## What holds now

- Files under `exhibits/` and `library/` are never cleaned. Only their form is repaired (line
  endings, NFC, invisible characters).
- In a case, these stay as they are: exhibits, quotes, `answer_span`, tool calls, tool results and
  the user's messages.
- In the author's own words, a credit and "as an AI language model" are removed. A name that is also
  an ordinary word or a person's name (Claude, Gemini, opus, sonnet, haiku, astra, ওপাস) counts only
  with a vendor, a model line or a version. "created by Claude Monet" is a person.
- When the pages, the tool results or the user speak of such a name, the case may speak of it too.
- The browser and the server run one source (`r12.attribution.ts`, copied by
  `scripts/lib/r12-replay-copies.mjs`). Python follows it, and one fixture tests all three.

Refusals of archives the checker had passed, fixed at the same time:

- an `answer_span` whose page moved is pointed at its quote again, when the quote stands there once;
- when the digits of an exact answer are rewritten, `check.expected` is rewritten with them;
- a page the author invented needs no licence (`source_url` is filled in by the website itself);
- `doc.read` may return up to 12,000 characters, because the replay rule asks for the exact page.

## What we do not do

Stored archives are not rewritten: the original words are gone from them. Their pages have a
`source_url`, so they can be fetched again when they are chosen for training.

Checks: `scripts/lib/attribution.checks.mjs`, `static-suite/test_attribution.py`.

## Addition, 1 January 2027: digits

The digit repair turned "opened in 2015" into "opened in ২০১৫" inside a quoted sentence of a Bangla
answer, and the upload was then refused because the quote no longer matched. Words a case quotes from
its pages (`answer_span`, `passages`, `citations`, `noise`) keep their digits and do not count as
mixed digits; a bare number is still prose. A `claim.statement` follows the message it restates.

## Addition, 1 January 2027: shared pages and rounding

- A case may name a shared page by `doc_id` alone. Some rules read the source from
  `library/index.json`, the replay and the intake contract did not, and refused the page as not real.
  The upload now copies `source_url`, `licence` and `retrieved_at` from the library into the exhibit
  (`r12.libraryFields.ts`), before any rule reads the case.
- The Python `round()` worked on 17 digits and said 28.13 where the website and the exact replay say
  28.12. It uses 15 digits now, as the website does.

## Addition, 1 January 2027: the team is not a tool

Some AIs write "Developed by Craftly's Development Team" in `tools_used`, in the manifest and in every
case, and the whole ZIP was refused for it. The upload now records `unrecorded-tool` there: it says that
the tool is not known and names none. Real tools beside it stay. `corpus_check.py` reports the entry, so
the AI that still knows the tool writes its name before it hands the ZIP over.
