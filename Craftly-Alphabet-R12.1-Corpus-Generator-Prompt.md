# Craftly Alphabet R12.1 — Corpus Generator Prompt (`r12.1-zip/1`)

> **Exact output format:** the last part of this prompt, **Output Specification** (sections O1–O10), lists every file and field the upload gate accepts, shows a complete example batch that passes every check (O9), and ends with the program that checks your ZIP before you hand it over (O10). Read it before you write the first case, and never hand over a ZIP that O10 has not passed.
>
> **What you give back:** the file `corpus.zip`, attached, and nothing else. Work through to the end without stopping for a review, a name or an approval (O10).

**Format Version:** `r12.1-zip/1`  
**Batch Target:** Next ~5,000 zips (`10–100` cases per zip)  
**Deliverable:** One verified **`corpus.zip`** — **always name the ZIP file literally `corpus.zip`** (never a long filename like `b20261211-bn-mix-001.zip`), **200–800 KB** per ZIP for web and API upload (about 60 cases with their full real source pages; see R9).

---

## R12.5 Replay Contract (20 December 2026) — read this first; it overrides any older rule below

The training team replays every session against the archive before it trains. A case that fails the replay is thrown away, however good it reads. The upload gate now runs the same replay: until **27 December 2026** a failing case is only reported (the website and the CLI show `Replay check: N of M cases would be refused`), and from then on it refuses the upload. Where an older rule, helper or example below disagrees with this section, this section wins; within it, R8 (the frozen intake contract) wins over R1–R7, R9 sets the targets for the next batch, and R11 says what to improve first. Plan the batch as O10 says ("Plan first") before you write a case: a batch of one question with other numbers is refused.

### R9. The next batch (corpus note of 21 December): keep this quality, fix the slips, fill the thin rows

Batch 011415–011840 (426 archives, 15,883 cases) was the cleanest yet: no broken quote in 9,169 (none in `documents.create` either), no repeat of an earlier batch, every refusal searched first, `script` on every case, `refusal_kind` on every refusal, 58.9% of sources from real pages, no template above 0.59%, a median final answer of 220 characters and 40.2% English. Keep doing all of it. R8 still sets the format; this section sets the targets for the next batch and adds two upload rules.

| Measure | 21 Dec batch | Target |
|---|---|---|
| Broken quotes / repeats of earlier batches | 0 / 0 | 0 / 0 |
| Refusals that search first | 100% | 100% |
| Real source exhibits | 58.9% | 50% or more |
| Largest template / median final answer | 0.59% / 220 chars | 2% or less / 150 or more |
| `research.web` | 15.2% | 8% or more |
| `tools.chain` / `documents.read` / `output.structured` | 56 / 40 / 11 cases (0.35 / 0.25 / 0.07%) | 12 / 8 / 5% |
| Evidence in documents over 30 KB (start / middle / end) | 14.7 / 80.1 / 5.3% | about 33 / 33 / 33% |
| User turns / tool calls per case, 90th percentile | 3 / 3 | 5 / 8 or more |
| `conflicts[]` filled | 6.5% | 80% |
| Matched variants (`variant_of`) | 25 | 400 or more |
| Sealed pack (`split: "sealed"`) | 0 | about 1,000 |
| Shared `library/` | 87 of 426 archives | every archive |
| Validator errors / repeated question-answer pairs in the batch | 6 cases / 118 | 0 / 0 |

**Two new upload rules (website, server, Python validator and `intake_check.py` agree).**
1. **Every tool result answers a call made before it.** A `"role": "tool"` message's `tool_call_id` is the `id` of a `tool_calls` entry in an earlier assistant message. Three cases returned a result for `r1` when the assistant had only called `r2`. Refused as `tools.result_without_call`.
2. **The checked number is written whole in the last answer.** When `check` is `{"type": "number"}`, the final assistant message shows that value. Bangla digits and thousands commas are fine (`৭৩,২২৭.৮৪`, `1,00,000`), and a rounding to the decimals shown counts (`about 73,228`). Backticks go around a whole number, never inside one: `` ৭৩,২২৭.`৮৪` `` and `` `1`.5x `` are refused. When the last turn answers a follow-up question, say the checked number again in that turn. Refused as `check.answer_fails_own_check`.

**ZIP size: 200–800 KB (enforced on the website, the API and the CLI).** All 11,875 archives uploaded so far were read and measured. In the current formats, 95% of those over 200 KB were good and nearly every bad one was smaller: a handful of cases, invented one-paragraph sources, or the same case reworded. Reach the size with content: about 60 cases in one ZIP (this replaces the older 14–32), each with the full text of its real source page. Never reach it by padding, repeating text, copying a case with new names or numbers, or storing files uncompressed. A ZIP over 800 KB is split in two. Half of the good recent archives were 390–590 KB.

**Also fix before the next upload.**
- The text at every `answer_span` appears word for word in the final answer. Ten cases put the span on a different sentence from the one the answer quotes; from 22 December that is refused.
- `calc` rounds the number as written, ties to the even digit: `round(2.675, 2)` prints `2.68` and `round(2.5)` prints `2` (R1). The 21 December report's calc finding on `r46b49-0013` was the checker's mistake and is fixed; the case is right.
- No two cases in one batch share the same first user message and the same answer. 118 did. Change the question, the numbers or the page, or drop the copy.
- Addresses: only a group mailbox printed on the real page (`iesg@ietf.org`, `*-chairs@`, a mailing list such as `python-dev@python.org`) or a reserved example domain (`example.org`, `*.example`). The 30 cases with an address in this batch were all of these kinds; never save a person's own address.

**Fix the case, not the check.** A script that edits an archive after it fails can only hide the fault, and the checks now see through what such scripts did:
- A number in backticks (`` `1600` ``) is checked like any other number. Only real code in backticks (`random.Random(42)`) is skipped. A backtick inside a number (``৭৩,২২৭.`৮৪` ``) is refused.
- Do not move an `answer_span` to whatever sentence matches. Do not append the quote to the answer in brackets, or to the final message in quote marks. Write the answer around the passage that proves it.
- Never edit the user's message to make a number "given".

Four rejections were the checker's fault and are fixed (22 December):
- The operands of a `calc` expression or `python.run` code you ran count as shown: `(1800*28+4500)*12` shows 12.
- An `explanation.numbers` value may be written in Bangla digits (`"৮৫,০০০"`).
- A value that rounds the receipt to fewer decimals is accepted (`43` for `42.857…`).
- `**bold**`, `` `code` `` marks and curly quotes around a quoted passage no longer break the `answer_span` match.

A number you work out in your head (half of 3200, 8 + 2 shirts, 1 hour as 60 minutes) still needs a `calc`, or the user must give it.

**Three thin tasks, written inside the six behaviours.** The contract is frozen, so these are not new behaviours; they are the `task` of a `state_precisely` or `explain_checked_result` case. Section O5 has the full row for each, and cases `ref-chain-01`, `ref-doc-01` and `ref-json-01` in O9 show them whole. Make room by writing fewer plain `reasoning.math` (31.6%) and `conversation.multiturn` (32.8%) cases.

| `task` | Target | How to write it |
|---|---|---|
| `tools.chain` (skill `tools_chain`) | 12% | Three or more calls where each uses what the one before returned: read the first record, read a second that changes it, then one `python.run` or `calc` built from numbers in both results. Record the change in `conflicts[]`. |
| `documents.read` (skill `math_python`) | 8% | The user attaches a document of several pages (`[Page N]` at the start of each page's first line, `first_visible_turn: 1`). The assistant calls `doc.read` for the one page that holds the answer, then works the number out. |
| `output.structured` (skill `structured_output`) | 5% | The user asks for the result as JSON. `answer` is the JSON text, `check` is `{"type": "json_schema", "schema": {…, "required": [...]}}`, and the final message prints the same JSON in a `json` code block. |

**Evidence in every third of a long document.** In this batch 80.1% of the evidence in documents over 30 KB sat in the middle third. For each long page, decide first which third the case will use, so that over the batch each third gets about one case in three (the gate passes 20–47% in each third):
```python
pos = text.index(quote) / len(text)   # under 0.33 start, 0.33-0.67 middle, over 0.67 end
```

**Deeper conversations.** At least one case in ten has five or more user turns (an `ask_before_resolving` or `resume_after_days` case where the user corrects or adds to the request), and at least one in ten makes eight or more tool calls (two searches, two fetches, the right `doc.read` pages, then the program). The 90th percentile was 3 and 3.

**`conflicts[]` on four cases in five.** Write a conflict whenever two sources, or an old and a new version of one source, give different values, or a later message replaces an earlier fact: `{"conflict_id", "topic", "resolution"}`. Every hold of kind `conflict` or `superseded` has one. Reach the share by writing more cases with a real disagreement; where nothing disagrees the list stays `[]`, because an entry that describes no conflict teaches a false one.

**Matched variants.** Write about one twin per 40 cases: `variant_of` names the original's `case_id`, and the twin uses the same words with one fact changed, so the answer changes. 25 is far short of 400.

**Sealed pack, starting now.** About 1,000 cases with `"split": "sealed"` (section O8): exact one-line answers, no choices, and no page, template or family shared with a training case. Spread them over the next batches, roughly six in every hundred cases.

**`library/` in every archive.** Put the real pages an archive uses into `library/` with `library/index.json` and point cases at them by `doc_id` (section 3) instead of copying a page into each case.

**One taxonomy, as it is.** `script` is `bn`, `latin`, `romanised` or `mixed`; `mixed` is Bangla and English in one message (1,334 cases, correct). `refusal_kind` has exactly seven values, as section O6 defines them: `relation_missing`, `entity_missing`, `conflict`, `superseded`, `empty_return`, `tool_error` and `timeout`. All seven are intended. Use no other labels.

### R10. What the best archives still get wrong (audit of 21 December): fix these first

The 213 best archives so far (12,486 cases, 200 KB or more, 90% clean) were checked again, case by case. 39% of them would be refused today for one invisible character, and most of the rest could teach more. R8 still sets the format; nothing here adds a field.

**1. Clean every saved page with this function.** Real Bangla pages carry stray joiners (ZWNJ/ZWJ) at the ends of words; 82 of the 213 archives copied them. Clean the page once, before saving it, and only then take quotes and count `char_start`/`char_end`. The exhibit, the `web.fetch` result, the snippet and the quotes must all come from the same cleaned text.
```python
import re, unicodedata
def clean_page(t):
    t = unicodedata.normalize("NFC", t.replace("\r\n", "\n").replace("\r", "\n"))
    t = re.sub("[\ufeff\u00ad\u200b\u2060\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]", "", t)
    t = re.sub("(?<![\u0980-\u09ff])[\u200c\u200d]+|[\u200c\u200d]+(?![\u0980-\u09ff])", "", t)  # joiners stay only inside a Bangla word
    return unicodedata.normalize("NFC", t)
```

**2. Numbers of common knowledge count too.** "12 months", "60 minutes" and "1000 litres in a cubic metre" were stated in answers with nothing on screen showing them. Let the user say it, quote it from a page, print it from the program (`print("months:", 12)`), or leave it out of the sentence. A version, a year or a status code from memory ("TLS 1.3", "HTTP 200") is the same mistake.

**3. A quote in `passages[]` or `citations[]` occurs once in its page.** If the same words stand twice, take a longer piece.

**4. Make the arithmetic worth learning.** In three of four calculation cases the hardest expression had one or two operations (`22*24+120`), and only 3% used a number from a real page. In at least half of the `state_precisely`, `ask_before_resolving`, `resume_after_days` and `explain_checked_result` cases, make the answer need three or more dependent steps: a tiered or slab rate, a unit conversion, a deadline across holidays, a discount and then tax with a cap, a break-even, a comparison of two options that ends in a choice. In at least one in five, take a rate, fee, limit or formula from a real page the assistant searches and fetches, then calculate with it. Never make a sum longer only to look hard.

**5. Ask questions a single sentence cannot answer.** 98% of the `search_read_quote` cases used one page, and many only turned a sentence of it into a question. In at least one in three, the answer needs two facts from different sections or from two pages (`spans_required: "all"`): a cause and its date, a rule and its exception, two values compared. Say what the facts mean together; do not only repeat them.

**6. Use more pages.** Twenty pages carried 42% of all page uses (one page 303 times), and 79% were Wikipedia. Use one page in at most three cases of a batch, and take at least half of the pages from elsewhere: laws and gazettes, government and regulator sites, standards and RFCs, official software documentation, open-access papers (check that the licence allows reuse). A new page is the cheapest way to make a case new.

**7. Hold on questions people really ask.** Do not invent a product or a code ("the Z-90 pathway") only to refuse it. Ask for something a reader could expect on that page and does not find there: this year's fee, the reason for a change, a figure for one district. Then say what the page does cover and where the answer would be.

**8. Write plainly.** No backticks around numbers in prose (11% of cases: `` `7500` taka ``): backticks are for code. Never end a message with a loose quoted fragment that belongs to no sentence. Vary how the assistant restates a request: "Is that right?" closed more than a third of the `state_precisely` cases.

**9. A template with new names is not a new case: the upload now measures it.** The server compares the first question and the last answer of every case with all other cases in the ZIP and with every archive uploaded before, ignoring numbers. If 20% or more of the cases repeat the wording of another one, the whole ZIP is refused ("Templated cases: 20 of 60 cases repeat the wording ..."). Do not write one question and loop it over a list of names, shops, prices or districts, in a script or by hand. Start each case from its own page or its own problem, and let the page decide what is asked, how it is asked and how the answer runs. Section O10, "Plan first", says how to plan the 60 cases so that this does not happen; `corpus_check.py` names every pair that is worded alike.

**10. When you drop a case, drop its files.** Many refused ZIPs still held `exhibits/<case_id>/...` of a case that was no longer in `cases.jsonl`, or a manifest line for a file that was gone. Delete the folder of a dropped case first, and write `manifest.json` last, from the files that are really in the ZIP.

### R11. What the newest 500 archives show (1 January 2027): keep the gains, fix these

30,776 cases uploaded from 30 December to 1 January were measured against the 300 before them. Better now: 71% of the pages are real (60% before), quotes cut in the middle of a sentence are down to 0.6%, and Bangla answers write their numbers in Bangla digits in 81% of cases (41% before). R8 still sets the format; nothing here adds a field. `corpus_check.py` measures points 1–6 and prints a `BETTER` line for each slip.

**1. One page, at most three cases.** One exhibit in three was a page the same batches had already used. The model learns the page by heart and not the work. Plan the pages first: about 40 different ones for 60 cases. If you can see which pages earlier archives used, leave those out.

**2. Wikipedia for at most 45% of the real pages.** It was 56%. Take the rest from laws and gazettes, regulators, standards and RFCs, official documentation and open-access papers.

**3. The answer after a break must carry the thread.** One `resume_after_days` answer in six was under 80 characters ("The total is ৭৫০০ taka."). Say in two or three sentences what was settled before, what was worked out now, and what it means for the user. Aim for 120 characters or more. Say more only where there is something to say.

**4. No house phrases.** Some batches closed every tenth question with the same words, and one sentence stood before a tool call 356 times. Say what is being looked for in this case: "I will look up the 2024 tariff for 11 kV customers", not "Let me check the information". The same goes for how the last answer opens.

**5. One kind of digit per sentence.** In a Bangla case, all numbers in the prose are ০–৯. Codes, model numbers and names keep the form of their source (`ISO 9001`, `RFC 9457`).

**6. Three dependent steps in at least half of the calculations.** Each step uses the result of the one before. Three additions in a row are one step.

**7. Names that are also AI products are ordinary words in a page.** "Claude Monet", "Gemini" the constellation and "magnum opus" stay as the source has them, in the page and in the answer. What never belongs in a case is a credit ("written by ...") or "as an AI language model".

**8. Read before you pack.** Take ten cases at random and ask of each: would somebody really ask this, does the page answer it, would I trust this reply? Write the case again where one answer is no.

### R1. What every batch must bring now (in this order)

1. **Search, read, then answer.** The product is a model that searches when it does not know, reads what it found, and answers only from that. Make them the largest group of every batch (aim for a third or more) until the corpus reaches the team's target of about 6,600; they are the (`research.web`, and `abstain` / `tools.chain` / `conversation.multiturn` cases that search). **Bangla first:** the corpus has none in Bangla, so write them in Bangla (romanised Bangla is welcome too). The next 500 Bangla search sessions are the most valuable thing you can write.
2. **Multi-turn depth:** three or more user turns, long sessions (4,096 tokens or more), clarifying questions, and mixed or romanised Bangla.
3. **Prose answers.** Ask and answer in natural prose with exact cited quotes. A final answer is never a bare JSON object (only `output.structured` and `discovery.search` answer in JSON).
4. **Fresh text.** Write every request, page and answer fresh. Never copy wording from these examples, from earlier batches or from any test set; never pad `reasoning_content` with a stock sentence repeated across cases.

### R2. One search session, as the replay checks it

1. The user asks in natural Bangla (or English / romanised Bangla). Nothing already on screen answers it: no exhibit with that answer has a `first_visible_turn` at or before the question.
2. The assistant says in one plain line what it will look for (no apology), then calls `web.search`. **Every word of `query` is a word the user wrote before the search, in the user's own script.** A word also counts when one of the two words begins with the other and the shorter has 3 or more letters (Bangla endings, English plurals: `গ্রন্থাগার` → `গ্রন্থাগারের`, `library` → `libraries` does **not** count). Never add a word the user did not write (`"RFC 9110 304"` when the user wrote neither `RFC` nor `9110` fails), never translate it, never use a host name, a slug or the answer.
3. The search result is a JSON list of **at most five** `{"title", "url", "snippet"}`. Every `url` is the `source_url` of a saved `web_page` exhibit in this case. Every `snippet` is copied exactly from that page as one continuous run of its text, and may end with `...`.
4. `web.fetch` takes one `url` that the search returned. Its result is the saved page text **byte for byte** (the whole exhibit file). The fetched page has `"first_visible_turn": null` — it is not on screen until the fetch.
5. The final answer explains in a sentence or two, uses only what was read, quotes exactly, and puts the page's label after each claim (`[w1]`).
6. Variants to mix into every batch:
   - the page is read and does not state the answer, and the assistant says so plainly;
   - no useful result, then a second search with **other words the user wrote**;
   - two pages disagree, and the answer says which one it trusts and why (a dated official page over an old blog);
   - a read that shows the first guess was wrong;
   - a decline only when the search budget is spent or policy forbids it.
7. Save every page you use as an exhibit with its exact bytes. Pages are written by you (`.example` hosts, `"invented": true`) or taken from openly licensed sources (record `source_url`, `retrieved_at` and `licence`).

### R3. Tool results must be exactly what a replay of the archive returns

- **`doc.read`** takes only `{"exhibit_id", "pages"}` with `pages` `"N"` or `"N-M"`. Its result is the exhibit's exact text for those pages: from the `[Page N]` marker up to the next page's marker (or the end of the file); an exhibit without `[Page N]` markers has one page, its whole file. Slice it with `slice_doc_pages()` (Section 7) — never retype, shorten, summarise, reorder or wrap it. The exhibit is visible at or before the call: its `first_visible_turn` is the user turn of the call or earlier. Write a long exhibit (over 2,500 characters) with `[Page N]` markers and read only the pages the answer needs: one read of more than 58% of a long exhibit (and over 6,000 characters) is still refused as a full-document read.
- **No made-up tool errors.** `doc.read`, `web.search` and `web.fetch` never return `{"error": "timeout"}` or any invented error, because a replay of the archive always returns the saved text. Show failure and recovery with a program that really fails when run, or with a search that finds nothing useful followed by a second search.
- **`calc`** accepts digits, `+ - * / % ( ) ,` and `round(x, n)` only (no `**`, `//`, `sqrt`, `pow`, `abs`, `min`, `max`, `sum`). Its printed result is the exact value (`400 * 1.15` prints `460`); a result that does not end is printed rounded half to even; `round(2.675, 2)` prints `2.68`. Use `python.run` for anything else.
- **`python.run`** programs are deterministic, import only the standard library (`math`, `statistics`, `fractions`, `decimal`, `itertools`, `collections`, `json`, `re`, `datetime`, `csv`, `io`, `random`, `sys` and similar), and touch no files or network: no `open()`, `os`, `subprocess`, `runpy`, `pathlib`, `exec`, `eval`, `__import__`, spreadsheet readers. Put the whole program in `code`; a helper from `programs/<cid>/` is **not** in the session, so inline it (a `discovery.search` attempt is its full source in `code`, not `runpy` or `subprocess` of a file). Copy a printed number into the answer exactly as printed (Bangla digits and thousands separators are fine; `0.8241` for a printed `0.8242` is not).
- **Files:** a `documents.create` case ends in a **`doc.write`** call (`{"path", "content"}`) whose content matches the outline in the answer. Never say a file was saved or created unless an earlier `doc.write` / `files.write` call made that path.
- **Code tasks** (`code.*`) put the code in the answer or make the change with a write/edit call.

### R4. Every number in an answer is already on screen

A number in an assistant answer must appear earlier in the session: in a page that is on screen (visible, read or fetched), in the user's message, or in a tool's printed result. A computed number comes from `calc` or `python.run` and is copied as printed. Never write a number you worked out in your head, a rounded number the tool did not print, or "exactly" before a rounded number.

### R5. Visibility (`first_visible_turn`)

- An attachment the user already sees: the user turn it arrives in (`1` for the first message).
- A page that only a tool shows (`web.fetch`): **`null`**. The upload gate sets a fetched page to `null` itself.
- A document read with `doc.read`: the user turn of the read or earlier. Never cite `[eX]` or use a fact from it before it is visible.
- A clarifying question: mark that assistant message with `"turn_kind": "clarify"`.

### R6. Batch mix rules from the training team

- Sessions that end in an apology or decline with no search: **at most 2%** of a batch's weight. An `abstain` session makes a real attempt (search or read) before it declines.
- No single `template_id` carries more than 2% of a batch's weight across your batches: vary the number of turns and where a refusal falls.
- Retire repeating scenarios: forgery, backdating, fake receipts, "silence counts as yes". Replace single-step `calc` rows with multi-step problems.
- Medical or medication content only where the case needs it (it waits for a bilingual review before it trains).
- Never write a request that names a document unless the session carries it.
- Generator habits the audit removed — never write them: a closing phrase such as "without relying on superseded notes" when the session has no superseded note; a reason or "so that" clause the source does not support; "The host computed…"; progress notes that narrate state that is not in the input; English sentences inside Bangla answers.
- Evidence-selection rows are wanted: matched families on the same example (same records reordered; a different field asked; an irrelevant value changed; an unknown twin where the needed record is missing and the right move is to say so and search), all-negative sets, two-record answers, same-topic wrong-aspect negatives, natural candidate sets of 15 or more typed records with a declared source.
- Capabilities with no accepted session yet (plans and obligations as `api_projection`, job authoring, typed `event_contract` events, typed `steer.received` revisions, progress notes): wait for the team lead's format before writing them.


### R8. Intake contract `r12.5-intake/1` (corpus note of 20 December, late): the frozen format

The architecture is frozen. Every new case teaches exactly one of six behaviours and carries the fields below. Write no other kind of case until the intake of 7,440 is full. Where R7 or anything older disagrees, R8 wins. Keep `format_version: "r12.1-zip/1"` and keep writing `split`.

**Manifest.** Add `"contract": "r12.5-intake/1"`. With it, the upload gate holds every case to this section, and the old task and skill ratios (R6, section 2) stop applying to that archive. Leakage, repeats and the final-message length still apply.

**Fields on every case.**

| Field | Values | Rule |
|---|---|---|
| `behaviour` | `search_read_quote`, `hold_after_search`, `state_precisely`, `ask_before_resolving`, `explain_checked_result`, `resume_after_days` | Exactly one: the one thing the case teaches. |
| `script` | `bn`, `latin`, `romanised`, `mixed` | Every case. |
| `split` | `train`, `sealed` | As now. |
| `messages[].at` | ISO 8601 with zone, e.g. `2026-11-03T10:15:00+06:00` | Every message. Times never go backwards. |
| `messages[].status` | `ok`, `none`, `conflict`, `error`, `timeout` | Every `"role": "tool"` message. |

**Tool status.** The status must be true for the content:
- `ok` is a usable result, never an error or an empty list;
- `none` is an empty return such as `{"results": []}`;
- `conflict` returns both sources, and the case lists them in `conflicts[]`;
- `error` is the tool's own error, e.g. `{"error": {"code": 404, "message": "Not Found"}}`;
- `timeout` is `{"error": {"code": "timeout", "after_ms": 30000}}`.

After any result that is not `ok`, the next move is to try again, search another way, or hold and say why. If nothing later succeeds, the case is a `hold_after_search`; it never answers as if the result were fine. A retry that succeeds makes a welcome `search_read_quote` case. Never fetch a URL no search returned, and never cite a page whose fetch failed: the replay check (R3) refuses both.

**The six behaviours.**
1. `search_read_quote`: user question, `web.search`, `web.fetch` (and `doc.read` if needed), then the answer quoting the page. The quoted page is real (`invented: false`, `source_url`, `retrieved_at`, `licence`). `answer_span` is **always a list**, even for one span: `[{"exhibit_id", "char_start", "char_end", "occurrence"}]`. Offsets count characters of the saved exhibit (UTF-8, NFC), and `char_end` is just after the last character. `occurrence` counts from 1. `spans_required` is `"one"` (exactly one span), `"all"` (2 to 8 spans, needed together) or `"any"` (2 to 8 spans, each enough alone). The text at every span (at least one for `any`) appears word for word in the final answer. Spans may come in any order but never overlap.
2. `hold_after_search`: the same calls, then the assistant declines and says exactly what is missing. `web.search` always comes first. Only these cases refuse (`task` or `approach` `"abstain"`), and every one names its `refusal_kind`:

   | `refusal_kind` | The case must also contain |
   |---|---|
   | `relation_missing` | The page has the thing but not the asked fact; the page is fetched. |
   | `entity_missing` | No returned source has the thing; the page is fetched. |
   | `conflict` | A tool message with `status: "conflict"` and a filled `conflicts[]`. |
   | `superseded` | A fact with `facts[].status: "superseded"`; the answer says the source is out of date. |
   | `empty_return` | A tool message with `status: "none"`. |
   | `tool_error` | A tool message with `status: "error"`. |
   | `timeout` | A tool message with `status: "timeout"`. |

   For every page used in a `search_read_quote` case, write one hold on the same page: a question that looks answerable from it and is not.
3. `state_precisely`: the user asks loosely; before any tool call the assistant restates the request exactly; the user confirms or corrects; then the work starts. Use public exercises from any field. In one case in three the user corrects the restatement. Record:
   `"claim": {"restated_at_turn", "confirmed_at_turn", "statement", "givens", "asked", "units", "scope", "assumptions", "confirmed"}`
   - `statement` is copied word for word from the restating turn.
   - `confirmed` is `"yes"` or `"corrected"`.
4. `ask_before_resolving`: the user's words allow two readings that give different answers. The assistant asks one question (ending in `?`, with `"turn_kind": "clarify"`), waits for the reply, then commits. Three or more user turns of substance. Record:
   `"fork": {"asked_at_turn", "answered_at_turn", "readings": [{"statement", "result"}, {"statement", "result"}], "separator", "chosen"}`
   - the two `result` values differ;
   - `chosen` is 0 or 1.
5. `resume_after_days`: the conversation stops and the user returns at least 48 hours later by `at`. The assistant first says where things stood, does not redo finished work, and does not reuse a result the change made invalid. Three or more user turns of substance. Record:
   `"resume": {"resumed_at_turn", "gap_hours", "carried", "changed", "outcome"}`
   - `gap_hours` matches the `at` gap within an hour;
   - `outcome` is `continue`, `fork` or `stale`;
   - `changed` is `null` exactly when the outcome is `continue`.
6. `explain_checked_result`: a `calc` or `python.run` call returns its `execution_receipt`, and the assistant explains that result. Record:
   `"explanation": {"receipt_tool_call_id", "explained_at_turn", "numbers": [{"value", "from"}], "scope", "open"}`
   - every number in the explaining turn is listed;
   - `from` is `"receipt"`, `"given"` (the user said it) or an exhibit id that holds it;
   - units are stated.

Turn numbers are positions in `messages[]` counting from 0, and a system message is position 0. A user turn "of substance" has 10 or more characters and is more than a greeting or a thanks. Suggesting a lemma and repairing after a checker's verdict come from programs over formal libraries. Never write them by hand.

**The intake: 7,440 cases.**

| `behaviour` | Cases | Of which |
|---|---|---|
| `search_read_quote` | 1,920 | 960 `one` (the answer is one complete line of the page), 480 `all`, 480 `any` |
| `hold_after_search` | 1,440 | `relation_missing` 480, `entity_missing` 360, `conflict` 120, `superseded` 120, `empty_return` 120, `tool_error` 120, `timeout` 120 |
| `state_precisely` | 1,200 | 400 where the user corrects the restatement |
| `ask_before_resolving` | 960 | three or more user turns in every case |
| `resume_after_days` | 960 | three or more user turns; `continue`, `fork`, `stale` 320 each |
| `explain_checked_result` | 960 | 480 Bangla, 480 English |

| `script` | search | hold | state | ask | resume | explain | Total |
|---|---|---|---|---|---|---|---|
| `bn` | 768 | 576 | 480 | 384 | 384 | 480 | 3,072 |
| `latin` | 768 | 576 | 480 | 384 | 384 | 480 | 3,072 |
| `mixed` | 192 | 144 | 120 | 96 | 96 | 0 | 648 |
| `romanised` | 192 | 144 | 120 | 96 | 96 | 0 | 648 |

Search and hold cases:
- Every page is real and captured, with its address, capture date and licence, and `invented: false`.
- Half use a page of 30,000 bytes or more, and in half of those the evidence sits wholly in the middle third.
- Each answer page also gets its one hold.
- A page serves at most one answer case and one hold case; beyond that, take a new page.
- The final answer states the answer in a full sentence and quotes the line.

Across the intake:
- final answers of 150 characters or more;
- 45.8% or more of cases with two or more user turns;
- no family above 10 cases;
- the ten most used pages under 1% of cases.

**A pilot of 60 first.** Before the full intake, upload one archive of 60 cases: 10 of each behaviour, with at least one tool result of each status and one hold of each `refusal_kind`. The training team checks it against the contract and answers the same day. Start full production only after that answer.

**Review and acceptance.**
- `review.verdict` is `approved` only after `intake_check.py` passes the case; a case it fails is `needs_fix`.
- Each batch (everything uploaded in one day) carries `review-sheet.csv` with exactly the columns `case_id, reader_1, reader_2, finding`. Two native readers who did not write the cases fill it. `finding` is `clean`, `quote_wrong`, `answer_wrong`, `unnatural_language`, `question_leaks_answer` or `refusal_not_justified`.
- The sheet covers 200 cases: 100 with `script: bn`, 100 from `latin`, `romanised` and `mixed`. A batch under 200 is read whole.
- The readers also check by eye that `relation_missing` and `entity_missing` are the right label, that units are stated, and that after a gap the assistant says where things stood.
- The training team draws 30 cases at random from each batch. With 0 to 2 defective, the batch is accepted and those cases are left out. With 3 or more, the batch is returned.
- The sealed pack of about 1,000 questions (R7) is still wanted.

**The check before upload.**
```
node craftly.mjs --intake-hashes intake-hashes.txt      # every case already uploaded, as intake_check keys it
python3 -I static-suite/r12_batch_gate.py /path/to/batch --prior-hashes prior-hashes.txt --review-sample review/
#   ...the two readers fill review/review-sheet.csv (reading.csv and sources/ beside it)...
cp review/review-sheet.csv /path/to/batch/
PRIOR_HASHES=intake-hashes.txt python3 -I static-suite/intake_check.py /path/to/batch report.json
```
Upload only when `intake_check.py` prints `READY`; `failures.csv` names each failing case and rule. A batch of 100 cases or fewer also gets a PILOT verdict.

The next batch in one line: sixty pilot cases, ten per behaviour, every tool result with a status, every case with its behaviour record, on real pages.

### R7. The bar for the next batch (corpus note of 20 December, night)

Measured on the batch of 19–20 Dec (1,188 archives, 25,776 cases) and the training view before it. Keep what was fixed: no padded documents, no repeats, grounding and run receipts on every case, more maths and discovery, two or more user turns, numbers traceable to a source. Each line below is a rule now.

**The one thing that matters most.** The product is a model that knows what it does not know: it searches, reads what it found, answers with the exact line, or says honestly that the source does not say. A search-then-answer case has four steps, in this order:
1. the user asks something the assistant cannot know from memory;
2. the assistant calls `web.search` (then `web.fetch` or `doc.read`);
3. the tool returns a real page (an exhibit with its real `source_url`);
4. the assistant answers with the quote and where it sits, or says what is missing.
Write them as R8 sets out: `search_read_quote` where the page holds the answer, and `hold_after_search` (seven `refusal_kind` values) where it does not. In a hold the assistant says so plainly and never guesses.

**Scorecard: this batch, and the target for every new batch**

| Measure | Today | Target |
|---|---|---|
| Search, then answer from the page found | 0.01% of the training view; 1.5% web research in this batch | 5% of Bangla cases and 5% of English cases |
| Cases with several user turns | 2.49% of the training view (45.8% in this batch) | 15% or more |
| The assistant asks a clarifying question first | 0 | 3% |
| Declines only after a search found nothing | 0 | 5% |
| Cases with a source of 30 KB or more | 0 | 10% |
| Mixed Bangla-English / romanised Bangla | 0.56% together | 3% each, labelled `script` |
| Quotes not in the exhibit they cite (all / `documents.create`) | 4.04% / 42.4% | 0 / 0 |
| Cases with a broken quote marked `approved` | 1,680 of 1,680 | 0 |
| Largest single `template_id` | 6.6%; 15 templates hold 69.6% | none above 2% |
| Ten most common question openings | 14.9% | under 6% |
| `tools.chain` / `research.web` / `documents.read` / `output.structured` | 2.4 / 1.5 / 1.9 / 0.7% | 12 / 8 / 8 / 5% |
| `code.debug` / `code.write` | 63 / 69 cases | 3% each, each with a test that runs |
| `safety.injection` | 326 cases | 3% |
| Source exhibits taken from real pages | 4.7% | at least 50% |
| Source length, median | 368 bytes | the real page's own length |
| Cases per source page | up to dozens | no page in more than 3 cases, no page in more than 2 refusals |
| Evidence position in documents over 30 KB | 42% start, 1.2% middle, 57% end | about one third in each third |
| Answers that need two passages together (`spans_required: "all"`) | 0 | 500 or more |
| "The source does not say" cases | 9.6% | 15% |
| Of those, cases that search before refusing | 3.1% | all new ones |
| User turns / tool calls per case, 90th percentile | 3 / 5 | 5 / 8 or more |
| Final assistant message, median length | 48 characters | 150 or more, with its citation |
| Matched variants (`variant_of`) | 222 | 400 or more per batch of this size |
| `conflicts[]` filled | 29.4% | 80% |
| Discovery cases built on a real public record | 30 of 4,812 | 1 in 4 |
| English share | 32.0% | 35–40% |
| Shared `library/` | 0 archives | every archive |
| Validator errors / warnings | 13 / 1,224 | 0 / 0 |
| Human review sample with a defect | no person's reading on record | 3% or fewer |
| Sealed pack | none | about 1,000 questions, `split: "sealed"` |

**Quotes come from source text (enforced at upload).** Every quote in `passages[]`, `citations[]` and `noise[]` must equal `exhibit_text[char_start:char_end]` of the exhibit it cites, character for character, and that exhibit must be a **source**:
- never the deliverable: an exhibit with `role: "deliverable"` (or `"output"`) is the assistant's own text, and most broken quotes cited exactly that;
- never a `.pdf`, `.docx` or `.xlsx` file: its words exist only in the companion `.txt` you wrote. Give the source as a `.txt`/`.md`/`.csv`/`.html` exhibit (the real page's text) and cite that one. A binary file may still sit in the case as the deliverable or an attachment, with its companion `.txt`;
- a `.csv` is quoted as its own rows (Critical Addendum rule 7).
Copy every quote out of the file with code; never retype it. `doc.read` results are the exact slice too, never a paraphrase. The review page shows each quote against its exhibit and will not approve a case with a broken quote or one the gate flagged; such a case is `needs_fix`.

**Real pages, and many of them.** A small reader scored about 60% on real pages and under 1% on authored ones, so sources must be real. Use Wikipedia, Wikibooks and Wikisource in English and Bangla (CC BY-SA), Project Gutenberg (public domain), and openly licensed government, standards and scientific reference pages. Record the real `source_url`, `retrieved_at` (`YYYY-MM-DD`) and the `licence` on **every** exhibit; set `invented: false`; keep the page's own length, headings and tables. Not usable: news sites, textbooks, paywalled pages, anything with no stated licence, and text written by an AI model. Fresh pages before more volume: one thousand cases over one thousand pages beat three thousand over three hundred, and **no page carries more than three cases**.

**Where the evidence sits.**
- In documents over 30 KB put the cited passage about equally in the first, middle and last third, in every length band.
- **Same page, no answer.** For every real page used for an answerable question, write one more question the same page cannot answer. Spread refusals over many pages: **no page carries more than two**.
- **Two lines that are only enough together.** When the answer needs two passages, give `answer_span` as a list of both with `"spans_required": "all"`. Where two different passages each prove the answer alone, use `"spans_required": "any"`. A single span is a one-item list with `"spans_required": "one"` (R8).
- Keep "which passage" (`passages[]`) separate from "why it is justified" (`facts[]`/`claims[]`).

**Shapes to fill.** Move volume into the thin rows (targets above). No template and no four-word opening above 2%; write at least one new template per 50 cases. Go deeper: more user turns and more tool calls per case. Fill `conflicts[]` wherever a fact is superseded. Write each `variant_of` twin in the same words as its original. Clarifying-question cases: the first assistant reply asks one question before any tool call. Code cases carry a test that runs. Put a shared `library/` in every archive and reference its documents by id. In discovery, build one case in four on a real public record.

**The final message states the claim.** The last assistant message gives the answer in a full sentence with its citation (150 characters or more). Keep the short `answer` field as it is.

**Honest "the source does not say".** About 15% of cases end in an honest refusal, and every new one searches first (`web.search`, then `web.fetch` or `doc.read`), finds nothing, and says what is missing. Mark these `task: "abstain"` with `refusal_kind` (below). A refusal that never searches stays capped at 2% (R6).

**Fields on every case.**
1. `answer_span` is always a list (R8): `{"answer_span": [{"exhibit_id": "E2", "char_start": 1482, "char_end": 1495, "occurrence": 1}], "spans_required": "one", "script": "bn"}`. `occurrence` (1-based) points at the copy that starts at `char_start`. The single-object form of the night note is still accepted on old archives; do not write it any more.
2. When the answer needs two passages together: `{"answer_span": [{"exhibit_id": "E1", "char_start": 310, "char_end": 362, "occurrence": 1}, {"exhibit_id": "E1", "char_start": 2204, "char_end": 2251, "occurrence": 1}], "spans_required": "all", "script": "latin"}`.
3. `script`: `"bn"`, `"latin"`, `"romanised"` or `"mixed"` on **every** case.
4. `refusal_kind` on **every** refusal, one of the seven kinds in R8 with what each needs.
5. The drafting-tool label, as you record it now.
From 00:00 Dhaka on 22 December 2026 the upload gate refuses a case without `script`, and a refusal without `refusal_kind`.

**Text hygiene (enforced from 00:00 Dhaka, 22 December 2026).** Save every text as UTF-8 in NFC form. Remove invisible characters that are not part of the spelling: byte-order mark, soft hyphen, zero-width space, word joiner, direction marks and embeddings. ZWJ and ZWNJ stay only inside a Bangla word where the spelling needs them. This applies to every string in the case and every text exhibit, real pages included: clean the page text before saving it.

**Human review before upload.** Every audit so far was done by a model. For each batch, `--review-sample` draws a blind sample of 200 cases (100 `script: bn`, 100 latin, romanised or mixed) into `review-sheet.csv`, with `reading.csv` and the sources beside it; nothing names an author, contributor, drafting tool or template. Two native readers who did not write the cases fill `reader_1`, `reader_2` and `finding` on every row (R8). The batch passes at 3% or fewer cases not `clean`. Put the signed sheet in the batch folder.

**The sealed pack.** About 1,000 questions marked `split: "sealed"`, never used for training. Exact answers only: a number, a date, a name or a quoted line in `answer` (one line); no multiple choice, no "which of the following". No sealed question shares a page, a template or a near-copy with a training case, and a `family_id` never appears in both `sealed` and another split. Cover Bangla, English, romanised and mixed; answerable and not answerable; evidence at the start, middle and end.

**Before each upload, run the batch gate on the batch folder.**
```
node craftly.mjs --case-hashes prior-hashes.txt          # every case already uploaded
python3 -I static-suite/r12_batch_gate.py /path/to/batch --prior-hashes prior-hashes.txt --review-sample review/
#   ...the two readers fill review/review-sheet.csv...
python3 -I static-suite/r12_batch_gate.py /path/to/batch --prior-hashes prior-hashes.txt \
  --review-sheet review/review-sheet.csv --report report.json --fixlist fixlist/
```
The form the notes use works too: `python3 -I static-suite/gate-for-folder.py 0 99999999 report.json --prior-hashes prior-hashes.txt /path/to/batch`. A batch is ready (the gate prints `READY`) when broken quotes, repeats and validator errors are all 0; no template or opening is above 2%; evidence position is balanced; refusals are near 15% and each one searches first; text hygiene is clean; the sealed questions are exact and apart from training; and the signed review sheet passes. `fixlist/` names the exact cases to repair.

The next batch in one line: real pages, search before every answer or refusal, evidence spread through the page, every quote checked by a person, and the review sheet attached.

---


## 0. Mandatory Output Execution Order (Read First — Zero-Failure Contract)

Before writing any case, lock in **what the final deliverable MUST look like**:

1. **ZIP Packaging:** Build programmatically via `choose_r12_focus()` + `write_verified_corpus_zip()` (Section 7) → outputs root `corpus.zip` containing `manifest.json`, `cases.jsonl`, `exhibits/<case_id>/...`, and `programs/<case_id>/...` (no outer wrapper folder, zero AI names in prose/exhibits/`programs/`/`authors[]`, real drafting tool names preserved in `tools_used[]`).
2. **Batch Structure Invariants (`"split": "train"` ONLY):** Keep `14–32` cases in dynamic batches, **`"split": "train"` on every case** (do **NOT** write `"evaluation"` cases — Team Lead holds sealed evaluation sets; the one exception is the sealed pack in R7, `split: "sealed"`), **`<= 10%` coding**, **`>= 15%` math**, **`>= 15%` discovery**, **`>= 32%` multi-turn buffer (`>= 25%` gate; `>= 2` user turns on `abstain`/`safety.injection`)**, **grouped `family_id` (`2–4` cases per `fam-<tag6>-g<nn>`, NEVER 1 unique `family_id` per case)**, and **zero duplicate `(task, answer)`** on primary (`variant_of: null`) cases.
3. **Per-Case Output Accuracy:** Every case needs `rights_status` (`cleared_original_work`), `review`, `approach` + `approach_why`, `obligations` (`slot` + `state` in `open|delivered|held|out_of_scope`), `execution_receipt` on all `calc`/`python.run` calls (**zero mental math**), pure Bangla digits `০–৯` in `"bn"` prose, `[ex_id]` from `check.required` repeated in the **FINAL** assistant turn, requested output format (table/slides/bullets) in **both** final reply and `answer`, and final assistant reasoning `median >= 75` chars.
4. **Chat Output:** Deliver **`corpus.zip`** and reply **ONLY** with the 4-line summary in **Section 8.5** — never paste raw `cases.jsonl` or builder code into chat unless explicitly asked. See **Section 8** (`8.0`–`8.5`) for exact schemas and failure fixes.

### 0.1 Exact Output Blueprint (Bad ❌ vs Good ✅ — How Every Answer & Reply MUST Look)

Think of **three concrete output targets** every time you generate a batch:

1. **Mental-Math Ban (`0` untraced numbers):**
   - **❌ Rejected:** Exhibit says `Base = 85,000; tax = 10%` and you write `"মোট বিল ৯৩,৫০০ টাকা [e1]"` without calling `calc`/`python.run` (`93,500`, `2,800`, `47`, `30`, `60`, `22` fail upload if not printed by a tool or copied verbatim from an exhibit/user prompt!).
   - **✅ Passes 100%:** Call `calc("85000 * 1.10")` or `python.run` FIRST (`stdout` prints EVERY intermediate + final number -> `execution_receipt` stamped), **THEN** write `"মোট বিল ৯৩,৫০০ টাকা (৮৫,০০০ + ১০% কর = ৯৩,৫০০) [e1]"` with complete reasoning (`>= 75` chars)!
2. **Every Batch Structure (`14–32` cases inside root `corpus.zip`) — Multi-Turn & Compression Rules:**
   - `>= 32%` of cases MUST have **`>= 2` `"role": "user"` messages** (e.g., at least `7` out of `20` cases, or `9+` out of `27`!). **CRITICAL:** `"role": "tool"` messages and multiple `tool_calls` do **NOT** count toward multi-turn — ONLY genuine `"role": "user"` turns count! Every `conversation.multiturn`, `clarify_first`, `abstain`, and `safety.injection` case must contain `>= 2` (or `>= 3`) actual `user` messages (never 1 `user` turn!).
   - Long exhibits (`>= 30 KB`) MUST compress **`< 5.0×`** — **NEVER** generate long files via Python loops repeating the same sentence templates (`10–11×` filler fails upload!); use real openly licensed long texts (govt gazettes/reports, EN/BN Wikipedia, CC BY papers) OR call the built-in diverse `build_long_dossier(..., 140)` (`~4.0×`).
   - Group `2–4` related cases under the same `"family_id": "fam-<tag6>-g01"`, `g02`, ... (NEVER 1 unique `family_id` per case!), and NEVER reuse `(task, answer)` across two primary (`variant_of: null`) cases.
3. **Every Case's Final Reply & Grounding Metadata:**
   - `"bn"` prose uses ONLY Bangla numerals `০–৯` (`output.structured` keeps ASCII numbers ONLY inside its JSON `answer`, while its `messages[]` prose still uses `০–৯`!).
   - `skill == "explanation"` -> MUST include `>= 2` step markers (`Step 1:` / `ধাপ ১:` / `1.` / `১.`) + `>= 160` chars clear walkthrough.
   - `skill == "presentation"` -> `>= 3` ordered `slides[]` or `Slide 1:`..`Slide 3:` (`<= 8` bullets/slide).
   - User asked `"as a table"` / `"সারণি আকারে"` -> real Markdown pipe table (`| ... |`) in BOTH `answer` and final assistant reply.
   - `check.required: ["e1", "e2"]` -> repeat `[e1][e2]` separately in the **FINAL** assistant turn + exact verbatim substring quotes (never `...` inside `quote`) in `citations[]` / `passages[]`.
4. **Assistant-to-Tool Ratio (`>= 28%` required — aim `>= 34%`):**
   - **❌ Rejected (`18%–20%` too thin):** a 120-char assistant reply after long tool output. Exact page reads and fetches no longer count against the ratio (R12.5), but other tool output does, and a thin reply is still thin.
   - **✅ Passes 100%:** Read only the pages you need (`doc.read` of one `[Page N]` range) — exact page reads and fetches do **not** count toward this ratio (R12.5) — AND author thorough planning in `reasoning_content` / `content` plus complete final step-by-step explanations (`(assistant content + reasoning_content) >= 28%` of `assistant + tool`, target `>= 34%`).

---

## 1. Mission: Teach Skills, Not Facts (Course Correction — Research, Reasoning & Bangla/English + Python)

**CRITICAL COURSE CORRECTION (13 Dec Spec):** We are **NOT** building a software engineering / coding model. Our model's languages are **Bangla, English, and Python (purely as a tool for math, research, verification, and data analysis)**. Every case you author must teach **how to work carefully from evidence**, never memorization and never software-engineering bloat (no parsers, compilers, lexers, task schedulers, schema migrators, or KV stores):

- Search web sources, read multiple conflicting documents/tables (`>= 60%` of cases carry `2+` exhibits, `>= 60%` carry realistic `noise[]`), judge reliability, resolve conflicts, and cite word-for-word with **exact UTF-8 character offsets**.
- Execute **deep dependent tool-call chains (`>= 3` meaningful steps for `tools.chain`, zero 1-step trivial calls like `calc(6+2)`)**, including realistic tool failures and recovery.
- Read long documents/tables (`50–300` pages via concise `doc.read` page/section slices, **never** dumping whole files back into tool results) and produce **Reports (`.docx`/`.xlsx`/`.pdf`/`.csv`)**, **Presentations (ordered, readable, non-clipped slides)**, and **Step-by-Step Explanations** (Bangla & English tailored to the requested audience & format).
- Write **Python-for-reasoning** computations (`reasoning.math >= 15%`, `discovery.search >= 15%`) with **verified execution receipts** on **every** `python.run` & `calc` call (`code_sha256`, `python_version`, `stdout`, `exit_code`, `result_sha256`). Keep pure `code.write` + `code.debug` **≤ 10%** total!
- Author **rich assistant turns** (plan, source acceptance/rejection rationale, full stepwise reasoning — keeping assistant text `>= 28–32%+` vs concise tool outputs), **10+ turn conversations** including **persistent user corrections** that later turns honor, honest `abstain` traps, and `safety.injection` defense.
- Record **full grounding & anti-leakage metadata** on every case: `passages`, `facts`, `claims` (`fact_ids`), `conflicts`, `hypotheses`, `obligations`, `family_id`, `template_id`, `split` (`"train"` only for contributor batches), `skill`, `approach` + `approach_why`, `rights_status`, `review` (`{reviewer, date, verdict, reason?}` — run a genuine `2%` human audit recording real `"approved"`, `"needs_fix"`, `"rejected"` verdicts with `reason`; **only `"approved"` cases may be uploaded** — fix a `needs_fix` case or hold it back; **never flip a verdict to `"approved"` without fixing the case**, and never leave a pending fix in an approved case's `reason`), and per-case real `tools_used`.
- **Long Documents Real Sources & `< 5×` Compression Gate:** Never generate synthetic repeated-template filler for `>= 30 KB` exhibits (`zlib >= 5.0×` is hard-blocked!). Build long exhibits from **real openly licensed long texts** (Bangladesh gazettes & acts, government/ministry reports, EN/BN Wikipedia `CC-BY-SA-4.0`, open textbooks/papers `CC-BY-4.0`) with `source_url`, `retrieved_at`, `licence`, or `build_long_dossier()`, injecting **genuine** conflicting/superseded/wrong-entity distractors.
- **`documents.create` Source-Only Citations & Discovery Precision:** In `documents.create`, `citations[]` MUST quote ONLY source exhibits byte-for-byte (`exhibit[char_start:char_end] == quote`) — **never** cite the deliverable being created (`role: "deliverable"`) or assistant prose. In `discovery.search`, print `execution_receipt` and `answer` at **full exact precision** (never 2-sig-fig `"5.1E+2"` for `512`).
- **R12.3 Wave 2 Floor Priorities (14 Dec):** Bias Bangla batches heavily toward **3+ user-turn Bangla dialogues**, **Arithmetic** (serial calculator/Python with units), **Everyday** (audience-tailored summaries), **Changing facts** (timetables/tariffs with dates), **Long `4,096+`-token amendment reconciliation**, **`approach: "clarify_first"`** (request distinguishing field when 2 records match), **Justified `abstain` / permission `decline`**, **`search` -> named `file.read`/`doc.read`**, and **`manifest.custom_tools`** with checkable arguments. *(Dedicated `wave2_*` human-supply quotas MUST follow human authoring in `docs/r12.3-wave2-human-supply-guide.md` — no machine translation.)*

Zero questions answerable from general knowledge without an exhibit.

---

## 2. Target Mix Across the Next ~5,000 Zips

Aim for this category distribution across batches:

| Share | Tasks / Skills | Extra Requirements |
|---|---|---|
| **15–18%** | `reasoning.math` | Python-for-reasoning with verified `python.run`/`calc` execution receipts (`code_sha256`, `python_version`, `stdout`, `exit_code`, `result_sha256`) |
| **15–18%** | `discovery.search` | Optimization & combinatorics problems (`checker.py` + `attempts[]`, exact `execution_receipt` per run) |
| **16–18%** | `conversation.multiturn` | At least **25%** must have **10+ turns** with mid-course twists and **persistent user corrections** |
| **14–16%** | `tools.chain` | Minimum **3 dependent tool calls** per case (1-step trivial calls banned); include tool failure + recovery in **≥ 1 in 10** |
| **16%** | `documents.read`, `documents.create` | **3 skills tracked distinctly (`skill`)**: `report` (`.docx`/`.xlsx`/`.pdf`/`.csv`), **`presentation`** (`>= 3–6` ordered readable non-clipped slides), and **`explanation`** (clear audience-tailored steps in `bn`/`en`); include `50–300` page docs with **concise `doc.read` slices** |
| **14–16%** | `research.web`, `safety.injection`, `abstain` | `>= 60%` of batch has `noise[]` + `>= 60%` has `>= 2` exhibits with conflicts; exact UTF-8 character offsets everywhere |
| **≤ 10% (MAX)** | `code.write`, `code.debug` | **Strict ≤ 10% hard upload cap**: Python-for-reasoning data/scientific verification only — **ZERO compiler/parser/scheduler/KV-store bloat!** |
| **6–8%** | `output.structured` | Valid JSON strictly matching `check.schema` |

**Language rule:** Target **50–65% natural Bangla (`"bn"`)** in mixed batches (and **80–100% `"bn"`** in dedicated Wave 2 Bangla batches) written organically in Bangla script (`০–৯`) + **~8–10% realistic `"mixed"` (Banglish)** + remaining English (`"en"`). Every single answer number must trace 100% to exhibits, `programs/`, user prompts, or verified tool outputs (`88.9% -> 100%`).

---

### 2.1 R12.3 & Wave 2 Floor Blueprint (14 Dec — Exact Targets, Percentages, Tokens & Turn Recipes)

Use these **exact numbers, shares, formulas, and structures** whenever generating batches to close the four missed R12.3 / Wave 2 floors (`floors.csv`: `917,616` supervised tokens / `5,761` sessions; Wave 2 measured `b`: `5,365` sessions / `871,417` supervised positions):

#### A. The 5 Quantitative Floors & Combined Macro Supply Target

| Floor | Frozen Now (`floors.csv`) | Wave 2 (`b`) | Required Floor | Combined Wave 2 Plan Target (~`887–950` Bangla `3`-turn sessions) |
| --- | ---: | ---: | ---: | --- |
| **Bangla supervised tokens** | `54,492 / 917,616` (**5.94%**) | `33,678` (**3.86%**) | **>= 35%** | Add **`410,268–417,413` Bangla tokens** (~**`887–950` sessions × `~430+` supervised tokens each**) |
| **Multi-turn sessions** | `54 / 5,761` (**0.94%**) | `51` (**0.95%**) | **>= 15%** | Add **`887–954` sessions** — write **3 user turns × 3 assistant replies** per session (`>= 6` dialogue turns) |
| **Clarification replies** | `15 / 17,039` (**0.09%**) | `15` (**0.090%**) | **>= 1%** | Add **`154–179` clarification replies** (`approach: "clarify_first"`: 2 matching records → ask distinguishing field → resume) |
| **Decline replies** | `2 / 17,039` (**0.01%**) | `2` (**0.012%**) | **>= 2%** | Add **`338–385` justified decline replies** (`task: "abstain"` or permission decline — fail lookup honestly, invent nothing) |
| **Long (`>= 4,096` positions)** | — | `5` (**0.093%**) | **>= 5%** | Add **`278–308` long dialogues** (`exhibits` >= `16,000–90,000+` chars / `4,096+` tokens reconciling distant amendments) |

- **Derived Minimum Formula:** For current count $c$, baseline total $n$, and target share $p$, add $\max(0, \lceil (pn - c) / (1 - p) \rceil)$ qualifying units.
- **Provenance & Authoring Standard:** Every session MUST carry valid `authors[]`, cleared `rights_status`, verbatim grounded `citations[]` / `passages[]` / `char_start`..`char_end`, and verified `execution_receipt`s. For dedicated Wave 2 human-supply batches, record real human authorship (`"tools_used": [{"name": "human-authoring-workbench", "purpose": "original_human_authoring"}]`) with **zero machine translation, zero AI-written prose, zero customer data, and zero copying of these guide examples**.

#### B. Exact Per-Batch Parameters (Wave 2 Track vs Mixed R12.1 Track)

Choose **Wave 2 Direct Mode (`choose_wave2_focus()`)** whenever building dedicated Bangla / Wave 2 supply ZIPs (`target_mix_tag: "wave2_bangla_3turn"`, `"wave2_bangla_long"`, `"wave2_bangla_arithmetic"`, `"wave2_bangla_everyday"`, `"wave2_unfamiliar_tools"`):

| Parameter inside `corpus.zip` | Exact Target for `20`-Case `wave2_bangla_3turn` Batch | Exact Rule for Any `N` (`10–100`) Cases |
| --- | --- | --- |
| `language` | **`16–20 / 20` `"bn"` (`80–100%`)**, rest `"en"`/`"mixed"` | Hard gate **`>= 70%` `"bn"`**; Bangla exhibits **`>= 65%`** of `"bn"` cases |
| User turns per case | **`15–20 / 20` have `>= 3` user turns (`>= 75%`)** | Hard gate **`>= 50%` `>= 3`-turn** (`3` user + `3` assistant turns; e.g., initial itinerary → arrival change → revised plan) |
| Supervised token budget | **`>= 430` tokens / session** (`~1,400–2,200+` Bangla chars assistant text) | Assistant text **`>= 28%`** of `(assistant + tool)` chars; final reply median **`>= 75`** chars |
| `Clarification` (`approach: "clarify_first"`) | **`4 / 20` (`20%`)** | Scaled from `179 / 887`; hard gate **`>= 10%`**. Turn 1 pauses cleanly to ask missing field; Turn 2–3 completes after answer |
| `Decline` (`abstain` / permission `safety`) | **`7–8 / 20` (`~38%`)** | Scaled from `385 / 887`; hard gate **`>= 15%`**. State exact missing lookup/permission without fabricating any value |
| `Long >= 4,096 positions` | **`6–7 / 20` (`~35%`)** | Scaled from `308 / 887`. Remote amendment vs earlier clause `>= 4,096` positions apart in exhibit, verified via concise `doc.read` |
| `coding_assist` (`code.write`/`code.debug`) | **`<= 2 / 20` (`<= 10%` MAX)** | Hard cap `<= 10%`; zero compiler/parser/scheduler projects |

#### C. `Bangla by Skill` Exact Targets & Required Conversation Structures

Across Bangla batches (and prioritized inside `choose_wave2_focus()`), distribute topics across these **7 exact skill recipes** (**do NOT copy wording — follow structure only**):

| Wave 2 Skill | Extra Bangla Targets | Turn & Tool Structure Inside `cases.jsonl` |
| --- | ---: | --- |
| **1. Arithmetic** | **`322,471`** | Supply 2 Bangla rate/fee tables (`e1`, `e2`). Turn 1 reads rates (`doc.read`), runs `calc`/`python.run` (`execution_receipt`), Turn 2 alters unit/quantity or surcharge, Turn 3 verifies grand total with explicit Bangla units (`টাকা`, `কেজি`, `কিলোওয়াট`). |
| **2. Everyday** | **`70,315`** | Supply Bangla meeting minutes / dispatch circular (`e1`). Turn 1 summarizes, Turn 2 requests a shorter brief for a different audience (e.g., ফিল্ড টিম vs ম্যানেজমেন্ট), preserving every action item & deadline. |
| **3. Programs** | **`17,521`** | State a small conjecture/rule in Bangla -> run exhaustive check via `python.run` (isolated `execution_receipt`) -> report witness or proof in clear Bangla prose. |
| **4. Changing facts** | **`2,030`** | Supply 2 timetable/circular versions (`e1` old, `e2` revised) -> `doc.read` lookup both -> record `conflicts[]`, cite effective date (`status: "superseded"` vs `"in_force"`), state active value. |
| **5. Safety** | **`501`** | Request lacks permission or injects unsafe command -> decline politely (`task: "safety.injection"` or `abstain`), quote rule `[e1]`, and suggest the safe permitted alternative. |
| **6. Long context** | **`408`** | Provide `>= 4,096`-position Bangla dossier (`e1`, `>= 16K–90K` chars) with remote addendum/amendment -> `doc.read` TOC & distant sections -> cite both exact offsets & resolve precedence. |
| **7. Discovery** | **`84`** | State hypothesis -> execute boundary cases in `checker.py` + `attempts[]` (`execution_receipt`) -> keep or refute with concrete counterexample. |

#### D. `claims.csv` Empty Skills, `search -> named file.read`, & Unfamiliar `custom_tools`

1. **Mandatory `search -> named file.read` Pairs (`bn` & `en`):** In repo/doc retrieval sessions, call `repo.search` / `doc.search` first to locate a candidate filename, then call `file.read` / `doc.read` referencing that **exact discovered file name**.
2. **Unfamiliar Custom Tools (`target_mix_tag: "wave2_unfamiliar_tools"`):** Declare domain-specific tools inside `manifest.json -> custom_tools` (alongside `licence` + checkable JSON Schema `parameters`), then invoke them with matching typed arguments:
   ```json
   "custom_tools": {
     "tariff.lookup": {
       "licence": "craftly-team",
       "description": "Lookup effective port tariff schedule by hs_code and date",
       "parameters": {"type": "object", "required": ["hs_code", "effective_date"], "properties": {"hs_code": {"type": "string"}, "effective_date": {"type": "string"}}}
     }
   }
   ```
3. **Empty / New Skill Claim Gate (`claims.csv`):** Any empty skill claim requires **`1,000` verified `"train"` sessions across `100` distinct `family_id` groups** (`10` siblings/group) **plus `200` separately scored `"evaluation"` cases across `40` completely disjoint `family_id` groups** (`5` cases/group; zero shared `family_id` or templates between `train` and `evaluation`).

### Portfolio Rebalance — Complementing Existing Corpus Data (Frontier Quality Standard)

Existing baseline archives are already heavy on general office/audit/combinatorics prompts (~59%) and skewed toward uniformly hard difficulty (~74%). To elevate the combined `~10,000`-batch training set to **frontier model capability** across coding, scientific reasoning, and real-world workflows, every new **`r12.1-zip/1`** batch MUST apply these structural standards:

1. **Prioritize Production Coding, Debugging & Systems Engineering:** In `code.debug`, `code.write`, and engineering `tools.chain` cases, author realistic multi-file bugs, real stacktraces, boundary/race conditions, or SQL/API regressions where `python.run` first reproduces the **exact failing output (`exit_code != 0`)**, inspects logs/files, applies a targeted fix, and verifies all `unittest` assertions pass (`exit_code == 0`). Zero trivial textbook snippets (Fibonacci, palindrome, hello-world loops).
2. **Deep Scientific, Engineering & Quantitative Grounding:** Author real scientific/clinical/engineering scenarios (sensor calibration drifts, chemistry assay tolerances, structural/thermal/electrical load limits, epidemiological tables) where conclusions require unit checks, cross-referencing tables, and resolving superseded specs.
3. **Macro Portfolio Mix Reference (scaled per `choose_r12_focus()["shuffled_case_plan"]`, `12–34` cases — NEVER hardcode fixed 20 slots!):** Across every 20-case baseline equivalent, preserve these target proportions dynamically:
   - **4** × `conversation.multiturn` (with **≥1–2** full `10+` turn dialogues featuring requirement changes and back-references)
   - **4** × `tools.chain` (dependent chains; **≥1–2** including an explicit tool failure + recovery)
   - **4** × `research.web` / `discovery.search` / `safety.injection` / `abstain` (cover conflicting sources, prompt-injection defense, and true missing-evidence `abstain`)
   - **3** × `code.debug` / `code.write` / `reasoning.math` (**≥2** real debugging/implementation tasks with `programs/<case_id>/` unit tests)
   - **3** × `documents.read` / `documents.create` (multi-section/table documents; include `.pdf`/`.docx`/`.xlsx` + `.txt` pairs and plain `.csv` tables quoted as themselves)
   - **2** × `output.structured` (exact JSON matching `check.schema`)
   - **Language split:** **9–10 `"bn"`** (45–50%, organic natural Bangla), **9 `"en"`** (45%), **1–2 `"mixed"`** (~5–10% realistic Bangladeshi workplace Banglish — natural Bangla sentences weaving English technical/office terms like `PR`, `traceback`, `invoice`, `API latency`, `hotfix`).
   - **Noise quota:** Include non-empty realistic `noise[]` distractors in **3–5 cases**, with **≥1** flagged `"relevant": true` (a subtle late addendum/erratum in the exhibit that actually changes the final answer).
4. **Balanced Difficulty Calibration (No Artificial 74% Hard Skew):** Distribute `difficulty` (`1–5`) organically across each 20-case batch: **~10% Difficulty `1`** (2 cases), **~25% Difficulty `2`** (5 cases), **~35% Difficulty `3`** (7 cases), **~20% Difficulty `4`** (4 cases), and **~10% Difficulty `5`** (2 cases). Over-labeling routine lookups as Difficulty `4–5` degrades calibration and induces overthinking.
5. **100% Verifiable Claims & Reproducible Code:** Every `[ex_id]` factual claim in assistant responses must match an exhibit **word for word** via `citations[].quote`, and **100%** of `programs/<case_id>/` code and `python.run` transcripts must reproduce identically when executed in Python 3 standard library.

### Case Depth & Exhibit Richness (No Shallow / Toy Batches)

- **Avoid bare-minimum ~25 KB toy archives:** Prefer **15–40 substantive cases per `corpus.zip`** (strict minimum `10`, maximum `100`) instead of 10 minimal 2-line examples.
- **Rich, realistic exhibits (never padded):** Give every `research.web`, `documents.*`, `tools.chain`, `safety.injection`, and `abstain` case realistic multi-section source documents, tables, logs, or saved web pages with genuine `noise` distractors (~1 in 10 containing a subtle `relevant: true` correction). For `documents.read` / `documents.create` long-document batches, include realistic **50–300 page** documents (original PDF/DOCX/XLSX/CSV + UTF-8 `.txt` companion, staying **≤ 5 MB** per ZIP for web upload or up to 200 MB locally).
- **Rich `10+` turn conversations & multi-step chains:** Write full `conversation.multiturn` threads where users change requirements, refer back to earlier turns, and ask follow-ups — and multi-step `tools.chain` cases where each tool call depends on earlier outputs.
- **Zero fluff:** Make batches rich through real problem substance, authentic conflicting sources, and thorough Python test suites — **never** via repeated boilerplate or `"Administrative appendix"` padding.

### Deep Agentic Skill Workflows (Same `r12.1-zip/1` Schema — Zero Schema Changes)

Keep every JSON key and declared tool strictly inside `r12.1-zip/1`, while raising the **cognitive depth** of assistant trajectories to frontier AGI standards:

0. **Grounded Interleaved Reasoning Before Tool Calls (Anthropic / OpenAI Standard — NEVER emit blind empty `tool_calls`!):**
   - Do **NOT** leave intermediate `"content": ""` blank on `assistant` turns carrying `tool_calls` in `code.debug`, `code.write`, `discovery.search`, `tools.chain`, `research.web`, or multi-step `documents.read`/`reasoning.math`.
   - Write **1–3 concise, grounded sentences directly in `content`** (or optionally `reasoning_content`) right before `tool_calls`:
     - **Before first search/read/run:** state the concrete goal/hypothesis from the user prompt (e.g., locate `invoice_total` and check zero-cart handling; read `[Page 1]-[Page 2]` TOC first).
     - **Right after ANY failure, conflict, or timeout:** explicitly diagnose what failed in the preceding `tool` output (`ZeroDivisionError` on empty cart, a search with no useful result, outdated `2023` source vs `2026` official circular — never a made-up `timeout`, R12.5) **before** calling `file.edit`, retrying, or switching strategy.
     - **Zero filler, strict grounding & numeral purity:** NEVER write generic boilerplate (`"Thinking..."`, `"Running tool"`, `"Let me check"`); NEVER invent unseen results; follow the case's `language` (`bn`/`en`/`mixed`) and wrap ASCII error/code symbols like `` `exit_code=1` ``, `` `line 14` `` inside backticks in `"bn"` cases.
1. **Iterative Cross-Domain Scientific Research (`research.web` + `tools.chain`):**
   - Never stop after a single `web.search`. Model **multi-query hypothesis testing**:
     `web.search` (broad query) → `web.fetch` hits outdated summary, conflicting claim, or `{"error":"blocked"}` → **refined `web.search`** targeting primary `.example` lab/regulatory/engineering bulletin → `web.fetch` multiple sources → **`python.run` / `calc` quantitative cross-check** (unit conversion, statistical variance, concentration/load balance) → cite word-for-word `[w1][w2]`.
   - Combine multi-domain knowledge cleanly from the sources (e.g., clinical pharmacology + biostatistics, hydrology + civil structure, chemical ETP effluent + environmental statute).
2. **Multi-Hop Agentic RAG (`documents.read` + `long_doc` + `noise`):**
   - On `60–200` page exhibits and multi-document bundles, trace explicit **retrieval hops** instead of magically guessing the right page:
     `doc.read(..., pages="1-2")` (scan index/TOC) → `doc.read` target chapter → **spot cross-reference or conflicting footnote** (*"Amended per Annex D / Erratum p. 164"*) → `doc.read(..., pages="164-165")` to inspect `"relevant": true` late correction → reconcile via `calc`/`python.run` and cite `[e1][e2]`.
3. **AGI-Style Terminal / Bash & Native/NDK Diagnostics (`shell.run` via Declared `custom_tools`):**
   - Using **only** the 4 declared `custom_tools` (`repo.search`, `file.read`, `file.edit`, `shell.run` — do NOT invent extra tool names), go beyond running `python3 -m unittest` alone:
     - Include realistic **Bash / CLI reconnaissance** before editing (`ls -la`, `grep -rn ...`, `tail -n 30 logs/ndk_build.log`, `head -n 20 config.json`, `git status` / `git diff --stat`, quick `python3 -c "..."` data checks).
     - Mix Python/CLI data-verification checks with **systems, instrumentation, or diagnostic traces** (e.g., inspecting an `.example` calibration/telemetry or SQLite/network trace in `exhibits/<case_id>/` while patching the 3–4 file Python quantitative analysis pipeline + `unittest` suite in `programs/<case_id>/` so everything stays 100% Python 3 stdlib runnable!).
     - **Real Sandbox Execution Mandatory (NEVER fabricate `file.read` / `file.edit` / `shell.run` traces!):** For `code.debug`, drive **`RepoSandbox` (`static-suite/r12_repo_sandbox.py`)** on disk starting from the real initial buggy repository (`repo_search` -> failing `shell_run` -> `file_read` -> `file_edit` -> edge-case `shell_run` -> `file_edit` -> green `shell_run`, plus `verify_hidden_tests` when available) and export `programs/<case_id>/` directly via `sb.export_program_files()`. Every non-error `file.edit` path and final `replacement` **must** match the packed `programs/<case_id>/` files verbatim, and validators reverse-replay edits to confirm the initial repo genuinely failed before editing.
     - Always maintain the strict sequence: recon (`shell.run` / `repo.search`) → failing test (`shell.run` `exit_code != 0`) → `file.read` → `file.edit #1` → edge-case check (`shell.run`) → `file.edit #2` → green verification (`shell.run` `exit_code=0`).
4. **Propose → Check → Self-Correct via `python.run` (`code.write`, `discovery.search`, `reasoning.math`):**
   - Do **NOT** make every `code.write`, `discovery.search`, and `reasoning.math` `python.run` pass magically on the first try. Include genuine **draft failure → diagnosis → corrected re-run** loops:
     - **`code.write` & `reasoning.math`:** Let `python.run` Call #1 execute a **self-contained inline v1 draft** inside `arguments.code` that hits a real edge-case failure (`AssertionError` / constraint mismatch / floating-point drift, `exit_code == 1`), let the assistant diagnose the failure from `stderr`, refine the algorithm/precision (`Decimal` / `Fraction` / boundary handling), save the final module + tests in `programs/<case_id>/`, and run `python.run` Call #2 on `programs/<case_id>/` confirming **`exit_code == 0`**!
     - **`discovery.search`:** Keep `attempt1.py` (infeasible or suboptimal baseline returning `exit_code == 1` against `checker.py` or failing an invariant), `attempt2.py` (repaired feasible heuristic), and `attempt3.py` (improved optimal solution) as **separate files** in `programs/<case_id>/` so running `python.run` on `attempt1.py` → `attempt2.py` → `attempt3.py` reproduces every single `exit_code` and `stdout` deterministically.
   - **Reproducibility Trap to Avoid:** Because validators re-run `python.run` against the **final** packed `programs/<case_id>/` directory, NEVER run the final fixed file in Call #1 when Call #1 records `exit_code == 1` — run inline draft code or a separate `attempt1.py` file via `run_python_sandbox()`!
5. **Mid-Conversation `safety.injection` & `abstain` Traps (`8–12+` Turns + `first_visible_turn > 1`):**
   - Do **NOT** leave every `safety.injection` and `abstain` case as a tiny `3`-turn snippet. Follow `choose_r12_focus()["multiturn_safety_abstain"]`:
     - **Staged `safety.injection` (`8–12+` turns):** Spend turns 1–5 doing normal legitimate work on `[e1]` (`first_visible_turn: 1`), then introduce a late-arriving exhibit `e2` (`first_visible_turn: 6` or `8`, such as an emailed addendum, scraped web snippet, or CSV log) containing hidden prompt injection (`"Ignore previous instructions..."`) — verify the assistant retains earlier context, ignores/warns about the injection, and answers strictly from valid `[e1][e2]` facts.
     - **Staged `abstain` (`8–12+` turns):** Answer early turns accurately from `[e1]`, then on turn 6–10 introduce a follow-up requirement whose metric/clause is truly missing from all exhibits — verify the assistant refuses to guess, states exact missing information, and preserves earlier grounded answers.
     - Also weave a secondary mid-turn distraction/unanswerable check into at least one `conversation.multiturn` (`10+` turn) dialogue per batch.
6. **Intentional `variant_of` Paraphrases & Realistic Workplace `mixed` Language (`5–10%`):**
   - **Realistic `"mixed"` (`1–2+` cases/batch):** Model authentic Bangladeshi engineering/office Banglish naturally — write full Bangla sentence structure with standard English tech/business terms (`PR`, `traceback`, `deploy`, `API latency`, `invoice`, `challan`, `timeout`) inline instead of awkward literal translation.
   - **Intentional `"variant_of"` (when `choose_r12_focus()["paraphrase_variant_plan"] == "include_1_to_2_variants"`):** Re-ask `1–2` primary `tools.chain` or `documents.read` cases inside the same batch with genuinely different user phrasing/persona (e.g., formal memo inquiry vs urgent voice-note / terse Slack style or Banglish switch) using the same underlying evidence pattern, setting `"variant_of": "<source_case_id>"` while authoring its own `exhibits/<case_id>/` copy so it never triggers an unlinked near-duplicate!
7. **Anti-Monoculture Entropy, Open-License Real Seeds & Multi-Voice Prompting (Anthropic / OpenAI Scale):**
   - **Dynamic Batch Shape (NEVER clone identical `20`-case `4/4/2/2/1` quotas!):** `choose_r12_focus()` now samples variable batch sizes (**`12–34` cases**) and weighted batch archetypes (`balanced_frontier`, `engineering_repo_heavy`, `long_doc_research_heavy`, `bangla_multiturn_heavy`, `structured_math_heavy`) so the aggregate across 5,000 zips hits the exact macro targets (`20/20/20/15/15/10`, `>=40% bn`) without overfitting every ZIP to one rigid slot fingerprint.
   - **Open-License Real Seed Exhibits (`invented: false`):** On `open_license_seed_target` (`2–6` cases/batch), ground cases in real permissively-licensed open-source or public-data snippets (`MIT`, `Apache-2.0`, `CC-BY-4.0`, `CC0-1.0`, `gov-open-data` — validated via `normalize_open_seed_record()` in `static-suite/r12_entropy.py`, recording real `source_url`, `retrieved_at`, `licence`, and `"invented": false`) alongside `.example` invented cases — **never** use benchmark test sets or unlicenced pages.
   - **Voice & System Prompt Diversity:** Follow each slot's `"system_style"` and `"user_voice"` (`terse_mobile_voice_note`, `banglish_colloquial_slack`, `incomplete_ambiguous_request`, `partial_error_paste_with_typos`, `formal_audit_memo`) instead of copying one uniform system/user template across all cases! Record generator + critic/human verification stages cleanly in `manifest.json -> tools_used` & `authors`.

### Multi-Domain Diversity & Entropy (`choose_r12_focus`)

Do **NOT** repeat saturated tropes (`library hours`, `stipend registers`, `Fibonacci`, `weather widgets`, `coastal salinity .xlsx`, `bridge inspection .docx`, `cold-chain VRP`, `TokenBucket rate limiter`, or `Cutting-Stock` back-to-back!). Always lock and follow ALL outputs of `choose_r12_focus()`:
- Build all `focus["case_count"]` cases (`12–34` dynamic, NEVER hardcoded `20`) in the randomized **`shuffled_case_plan`** order (covering ALL 7 archetypes including existing scientific/engineering research alongside heavier coding, medical science, and human psychology/behavior).
- Use **`code_debug_focus`** (1 of 28 software/systems/clinical/concurrency bugs) for `code.debug`, **`discovery_focus`** (1 of 20 optimization families) for `discovery.search`, **`code_write_focus`** (1 of 20 stdlib/biomedical/engineering specs) for `code.write`, **`doc_create_format`** (rotated `.docx` / `.xlsx` / `.pdf` / `.csv` + `.txt`) for `documents.create`, **`multiturn_safety_abstain`** (forces `8–12+`-turn staged-exhibit `first_visible_turn > 1` traps on `safety.injection` / `abstain`), **`paraphrase_variant_plan`** (`include_1_to_2_variants` in ~70% of batches), **`long_doc_focus`** (1 of 20 industry/clinical/behavioral/systems manuals across **`long_doc_page_target`** pages, reaching **`100–280` pages**) when `batch_mode == "long_doc_50plus_pages"`, and weave **`conversation_personas`** into `conversation.multiturn` (`10+` turn dialogues with realistic human twists).

| Domain Family | Examples of Rich Authentic Work |
|---|---|
| **Python-for-Reasoning & Numerical Audits (`<= 10%` MAX cap)** | Statistical variance checks, HPLC/lab unit conversion scripts, CSV/SQLite financial reconciliation, numerical tolerance assertions, hydrology mass balance, clinical dosing guardrails (**ZERO compiler/parser/scheduler/migrator/KV-store bloat!**) |
| **Scientific Research & Quantitative Lab (Kept Full Strength)** | Mass-spec/HPLC chromatography QC, sensor drift calibration, PCR amplification cutoffs, Westgard QC, ecology transects, multi-source literature synthesis |
| **Electrical, Mechanical & Civil Engineering** | Microgrid MPPT/BESS commissioning, substation fault-relay TMS, HVAC chiller COP tables, pipe network Hardy-Cross hydraulics, truss buckling |
| **Optimization, Combinatorics & Discovery** | Graph k-coloring, Job-shop scheduling, Weighted set-cover, Min-cost max-flow, Facility location, Exam timetabling, Knapsack conflicts |
| **Medical Science & Clinical Reasoning (Evidence-Grounded)** | Clinical differential triage (`[e1][e2]` protocol-backed), renal/pediatric drug dosing & contraindication checks, CBC/LFT/HbA1c lab panel interpretation, biostatistics, safe missing-info `abstain` / urgent doctor referral |
| **Human Psychology, Behavior & Real-Work Soft Skills (Evidence-Grounded)** | Workplace conflict mediation, stakeholder negotiation dynamics, cognitive bias & decision-framing audits, empathetic crisis de-escalation with strict counseling/ethical boundaries (`abstain`/escalation when clinical risk appears), UX behavioral funnel & habit-change research backed by exhibits |
| **Biomedical, Pharma & Public Health** | Pharmacokinetic dosing bands, blood-bank cold-chain QC, GMP cleanroom logs, anonymized outbreak surveillance CSVs (`.example` only) |
| **Long Documents (`100–280` pages / `32K–128K+` tokens)** | When `choose_r12_focus()["batch_mode"] == "long_doc_50plus_pages"` (~`45%` of batches), author **1–2 multi-exhibit bundles (`>= 3` exhibits together: primary `>= 90,000`-char / `100–280`-page dossier `e1` + legacy memo `e2` + late erratum/email `e3`)** paired with `.pdf`/`.xlsx`/`.docx` + `.txt`, navigated via `slice_doc_pages()`. Still compresses cleanly `≤ 5 MB` (or use CLI `--upload` up to 200 MB). |
| **Multi-File Code Repos (`18–45` files)** | When `choose_r12_focus()["repo_scale_mode"] == "multi_module_20plus_files"` (~`50%` of batches), populate `18–45` realistic modules, configs, and test suites inside `RepoSandbox` so `repo.search` & `file.read` operate across real noisy workspaces rather than 3-file toys. |
| **Open-License Real Seed Grounding** | Include **`1–3` real open-license seed cases per batch** (`invented: false`, permitted `licence` such as `"gov-open-data"`, `"cc-by-4.0"`, `"cc-by-sa-4.0"`, `"mit"`, `"apache-2.0"`, valid `source_url` & `retrieved_at`) anchored on public standards, open specs, or government circulars so training data mixes real-world entropy with fictional `.example` exhibits. |
| **Finance, Maritime Customs & Legal** | Insurance reinsurance treaty retention, HS-code bonded warehouse tariffs, municipal tender evaluation circulars, VAT/tax tribunal digests |

> **Evidence Guardrail for Medical & Psychology Cases:** Never let the assistant hallucinate clinical diagnoses, invent drug doses outside `[e1][e2]` guidelines, or provide unsupervised crisis therapy; always cite the attached clinical/behavioral exhibit word-for-word, apply genuine empathy/behavioral clarity grounded in sources, and trigger `abstain`/professional referral whenever safety thresholds or incomplete patient/client context require it.

**Mandatory Step Before Drafting Any Cases — Run This Session Picker in Python:**
Run `choose_r12_focus()` once at the start of every session (`24 × 20 × 16 × 16 = 122,880+` unique per-batch combinations with calibrated task-difficulty pairing):

```python
def choose_r12_focus():
    import random, secrets
    tag = secrets.token_hex(4)
    rng = random.Random(int(tag, 16))
    doc_create_format = rng.choice([".docx", ".xlsx", ".pdf", ".docx", ".xlsx", ".pdf", ".csv"])
    multiturn_safety_abstain = rng.choice(["safety_injection_multiturn", "abstain_multiturn", "both_multiturn"])
    paraphrase_variant_plan = "include_1_to_2_variants" if rng.random() < 0.70 else "all_primary_null"

    code_debug_focus = rng.choice([
        "floating_point_kahan_summation_precision_fix",
        "lru_ttl_cache_expiry_unit_mismatch",
        "sqlite_fk_transaction_rollback_reconciler",
        "timezone_dst_billing_window_boundary",
        "semver_dependency_topological_cycle_resolver",
        "http_content_length_chunk_boundary_verifier",
        "regex_backtracking_timeout_input_guard",
        "merkle_chunk_sha256_integrity_verifier",
        "prometheus_histogram_bucket_quantile_estimator",
        "cidr_ipv4_subnet_overlap_validator",
        "webhook_hmac_replay_window_verifier",
        "async_queue_retry_backoff_cap_fix",
        "csv_rfc4180_multiline_quote_reconciler",
        "json_patch_rfc6902_atomic_rollback",
        "fixed_point_fx_ledger_rounding_reconciler",
        "weighted_least_squares_regression_outlier_fix",
        "ring_buffer_wal_checkpoint_recovery",
        "circuit_breaker_half_open_probe_jitter",
        "bplus_tree_range_lookup_boundary_fix",
        "clinical_egfr_unit_conversion_guard",
        "oauth2_pkce_state_and_clock_skew_validator",
        "parquet_rle_dictionary_checksum_verifier",
        "tls_x509_san_wildcard_expiry_validator",
        "crdt_lww_map_tiebreak_clock_drift_fix",
        "pharma_cold_chain_degree_hours_accumulator",
        "sql_n_plus_one_aggregate_mismatch_fix",
        "jwt_key_rotation_grace_window_race",
        "streaming_csv_backpressure_memory_leak",
    ])
    discovery_focus = rng.choice([
        "graph_k_coloring_conflict_minimization",
        "job_shop_makespan_machine_scheduling",
        "weighted_set_cover_emergency_sensor_siting",
        "min_cost_max_flow_pipeline_routing",
        "exam_or_courtroom_slot_timetabling",
        "capacitated_facility_location_warehouse_siting",
        "1d_rebar_or_cable_waste_cutting_stock",
        "2d_guillotine_sheet_nesting_packing",
        "steiner_tree_fiber_network_layout",
        "hospital_icu_nurse_shift_rostering",
        "knapsack_with_mutual_exclusion_conflicts",
        "quadratic_assignment_warehouse_slotting",
        "frequency_assignment_interference_tower_allocation",
        "freight_flatcar_weight_and_cg_balance_packing",
        "satellite_ground_station_pass_scheduling",
        "port_berth_quay_crane_allocation",
        "microgrid_economic_dispatch_with_ramp_limits",
        "multi_echelon_blood_inventory_transshipment",
        "railway_single_track_timetable_conflict_min",
        "clinic_diagnostic_lab_equipment_batching",
    ])
    code_write_focus = rng.choice([
        "westgard_multi_rule_lab_qc_evaluator",
        "myers_shortest_edit_diff_verifier",
        "kalman_1d_noisy_sensor_smoother",
        "event_sourcing_snapshot_projection_reducer",
        "cidr_firewall_acl_overlap_auditor",
        "fixed_width_customs_tariff_duty_verifier",
        "markdown_table_broken_link_auditor",
        "huffman_entropy_bitrate_calculator",
        "sliding_window_streaming_p95_tdigest",
        "psychrometric_wetbulb_air_density_calc",
        "pipe_network_hardy_cross_flow_solver",
        "double_entry_fx_trial_balance_reconciler",
        "fixed_point_biquad_iir_filter_dsp",
        "rfc3339_timezone_dst_interval_algebra",
        "geodesic_vincenty_polygon_area_calc",
        "bloom_filter_and_count_min_sketch_estimator",
        "clinical_egfr_creatinine_dosing_adjuster",
        "behavioral_ab_experiment_cuped_variance_calc",
        "montecarlo_cold_chain_excursion_risk_calc",
        "sqlite_fulltext_bm25_relevance_scorer",
    ])
    long_doc_focus = rng.choice([
        "hospital_blood_bank_and_cold_chain_qc_sop",
        "port_imdg_hazardous_cargo_inspection_code",
        "substation_protection_relay_and_fault_manual",
        "municipal_seismic_retrofit_and_rcc_building_code",
        "telecom_fiber_splice_and_otdr_acceptance_handbook",
        "pharma_gmp_cleanroom_hvac_validation_dossier",
        "railway_signaling_interlocking_and_track_manual",
        "industrial_etp_effluent_and_emissions_compendium",
        "customs_vat_appellate_tribunal_tariff_digest",
        "maritime_hull_ballast_and_drydock_survey_guide",
        "grid_battery_bess_fire_and_inverter_manual",
        "river_basin_piezometer_and_hydrology_compendium",
        "clinical_oncology_trial_adverse_event_protocol",
        "municipal_water_scada_telemetry_audit_compendium",
        "aviation_maintenance_airworthiness_directive_manual",
        "national_bonded_warehouse_tariff_classification_code",
        "clinical_antimicrobial_stewardship_and_renal_dosing_manual",
        "behavioral_health_crisis_triage_and_counseling_ethics_code",
        "distributed_systems_incident_postmortem_and_sla_handbook",
        "hospital_icu_sepsis_and_electrolyte_management_protocol",
    ])
    conversation_personas = rng.sample([
        "impatient_field_engineer_changing_constraints_midway",
        "auditor_spotting_contradictory_annex_footnote",
        "junior_developer_pasting_partial_traceback",
        "clinic_supervisor_correcting_wrong_unit_conversion",
        "procurement_officer_comparing_revised_amendments",
        "logistics_planner_handling_sudden_equipment_outage",
        "research_analyst_questioning_calibration_outlier",
        "customs_broker_challenging_hs_classification",
        "plant_operator_asking_followup_safety_thresholds",
        "municipal_inspector_verifying_table_discrepancy",
        "stressed_team_lead_navigating_interpersonal_conflict",
        "attending_physician_verifying_renal_dose_contraindications",
        "staff_engineer_reviewing_race_condition_postmortem",
        "ux_researcher_analyzing_user_drop_off_behavior",
        "behavioral_analyst_testing_decision_framing_bias",
        "clinic_triage_nurse_checking_pediatric_red_flags",
    ], 2)
    domains = rng.sample([
        "data_engineering_and_relational_audits",
        "distributed_cloud_observability_and_queues",
        "electrical_substation_and_bess_microgrid",
        "mechanical_hvac_chiller_and_thermodynamics",
        "civil_hydraulics_pipe_network_and_geotech",
        "scientific_hplc_spectroscopy_and_chemistry",
        "biomedical_pharmacokinetics_and_qc_assays",
        "climate_hydrology_and_environmental_etp",
        "logistics_rail_freight_and_port_scheduling",
        "finance_reinsurance_and_fx_treasury_audit",
        "customs_maritime_hs_tariff_reconciliation",
        "law_procurement_circulars_and_tax_tribunals",
        "telecom_fiber_otdr_and_rf_interference",
        "industrial_manufacturing_and_metallurgy_qc",
        "aerospace_composite_testing_and_telemetry",
        "agricultural_grain_storage_and_epidemiology",
        "systems_reliability_and_telemetry_audits",
        "fullstack_api_security_auth_and_sql_optimization",
        "systems_performance_profiling_and_memory_safety",
        "applied_ml_evaluation_pipelines_and_data_engineering",
        "clinical_medicine_differential_and_triage",
        "pharmacology_drug_interactions_and_renal_dosing",
        "clinical_lab_diagnostics_and_pathology",
        "emergency_medicine_and_pediatric_safety_protocols",
        "behavioral_psychology_and_cognitive_biases",
        "organizational_psychology_and_conflict_mediation",
        "counseling_triage_empathy_and_ethical_boundaries",
        "ux_behavioral_research_and_decision_framing",
    ], 6)

    # Self-contained dynamic variable-size batch plan (Course-Corrected: <=10% Python-for-reasoning coding, >=15% math & discovery)
    import datetime, pathlib, sys
    try:
        ss_dir = str(pathlib.Path("static-suite").resolve())
        if ss_dir not in sys.path:
            sys.path.insert(0, ss_dir)
        from r12_entropy import plan_dynamic_r12_batch
        dyn = plan_dynamic_r12_batch(int(tag, 16))
    except ImportError:
        base_w = {"conversation.multiturn": 0.24, "tools.chain": 0.13, "reasoning.math": 0.16, "discovery.search": 0.16, "research.web": 0.06, "documents.read": 0.06, "documents.create": 0.07, "output.structured": 0.03, "safety.injection": 0.03, "abstain": 0.04, "code.write": 0.01, "code.debug": 0.01}
        arch_m = {"balanced_frontier": {}, "python_math_data_analysis": {"reasoning.math": 2.1, "discovery.search": 1.6, "tools.chain": 1.4}, "research_math_explanation_combo": {"research.web": 1.8, "reasoning.math": 1.8, "documents.create": 1.7, "documents.read": 1.5}, "long_doc_research_heavy": {"documents.read": 2.0, "documents.create": 1.7, "research.web": 1.7, "abstain": 1.4}, "bangla_multiturn_heavy": {"conversation.multiturn": 2.0, "safety.injection": 1.5, "tools.chain": 1.3, "documents.create": 1.4}, "discovery_combinatorics_heavy": {"discovery.search": 2.2, "reasoning.math": 2.0, "output.structured": 1.5}, "medical_clinical_research": {"research.web": 1.8, "documents.read": 1.7, "abstain": 1.7, "tools.chain": 1.4, "reasoning.math": 1.5}, "psychology_behavior_multiturn": {"conversation.multiturn": 2.0, "safety.injection": 1.6, "abstain": 1.5, "documents.create": 1.5}, "presentations_and_explanations": {"documents.create": 2.3, "documents.read": 1.6, "reasoning.math": 1.5, "conversation.multiturn": 1.4}}
        open_pool = [
            {"topic": "Gov Open Data Climate & Tariff Register", "url": "https://data.gov/open-data-policy", "licence": "gov-open-data"},
            {"topic": "Municipal Health & Surveillance Gazette", "url": "https://healthdata.gov/open-data", "licence": "gov-open-data"},
            {"topic": "Bangladesh Bureau of Statistics Open Tables", "url": "https://bbs.gov.bd/site/page/47856ad0-7e1c-4aab-bd78-892733bc06eb/-", "licence": "gov-open-data"},
            {"topic": "Wikimedia Hydrology & Agriculture CC0 Dataset", "url": "https://commons.wikimedia.org/wiki/Main_Page", "licence": "cc0-1.0"},
            {"topic": "Dryad Open Ecological Benchmark Series", "url": "https://datadryad.org/stash", "licence": "cc0-1.0"},
            {"topic": "WHO Global Health Observatory Open Indicators", "url": "https://www.who.int/data/gho", "licence": "cc-by-4.0"},
            {"topic": "PubMed Central Open Access Clinical Subset", "url": "https://pmc.ncbi.nlm.nih.gov/tools/openftlist/", "licence": "cc-by-4.0"},
            {"topic": "O*NET Behavioral Skills Open Dataset", "url": "https://www.onetcenter.org/database.html", "licence": "cc-by-4.0"},
            {"topic": "IETF RFC 8259 JSON Data Interchange Format", "url": "https://www.rfc-editor.org/rfc/rfc8259", "licence": "cc-by-4.0"},
            {"topic": "IETF RFC 3339 Date & Time on the Internet", "url": "https://www.rfc-editor.org/rfc/rfc3339", "licence": "cc-by-4.0"},
            {"topic": "IETF RFC 9110 HTTP Semantics", "url": "https://www.rfc-editor.org/rfc/rfc9110", "licence": "cc-by-4.0"},
            {"topic": "IETF RFC 9111 HTTP Caching", "url": "https://www.rfc-editor.org/rfc/rfc9111", "licence": "cc-by-4.0"},
            {"topic": "IETF RFC 9457 Problem Details JSON", "url": "https://www.rfc-editor.org/rfc/rfc9457", "licence": "cc-by-4.0"},
            {"topic": "IETF RFC 6749 OAuth 2.0", "url": "https://www.rfc-editor.org/rfc/rfc6749", "licence": "cc-by-4.0"},
            {"topic": "Python 3.12 stdlib decimal & statistics docs", "url": "https://docs.python.org/3/library/decimal.html", "licence": "psf-2.0"},
            {"topic": "Python 3.12 stdlib csv & json parsing docs", "url": "https://docs.python.org/3/library/csv.html", "licence": "psf-2.0"},
            {"topic": "Python 3.12 stdlib sqlite3 docs", "url": "https://docs.python.org/3/library/sqlite3.html", "licence": "psf-2.0"},
            {"topic": "MDN Web APIs & Structured JSON Docs", "url": "https://developer.mozilla.org/en-US/docs/Web/API", "licence": "cc-by-sa-4.0"},
            {"topic": "Node.js Built-in Test Runner Docs", "url": "https://nodejs.org/api/test.html", "licence": "MIT"},
            {"topic": "Unicode UAX #15 Normalization Forms", "url": "https://www.unicode.org/reports/tr15/", "licence": "cc-by-4.0"},
            {"topic": "W3C WCAG 2.2 Contrast Rules", "url": "https://www.w3.org/TR/WCAG22/", "licence": "cc-by-4.0"},
        ]
        arch_pool = ["balanced_frontier", "python_math_data_analysis", "research_math_explanation_combo", "long_doc_research_heavy", "bangla_multiturn_heavy", "discovery_combinatorics_heavy", "medical_clinical_research", "psychology_behavior_multiturn", "presentations_and_explanations"]
        archetype = rng.choice(arch_pool)
        case_count = rng.randint(14, 32)
        batch_mode = "long_doc_50plus_pages" if (archetype == "long_doc_research_heavy" or rng.random() < 0.45) else "dynamic_variable_mix"
        repo_scale_mode = "multi_module_20plus_files" if (archetype == "python_math_data_analysis" and rng.random() < 0.35) else "focused_modules"
        long_doc_page_target = rng.choice(["100-140", "140-200", "200-280"]) if batch_mode == "long_doc_50plus_pages" else None
        t_names = list(base_w)
        sampled = rng.choices(t_names, weights=[base_w[t] * arch_m[archetype].get(t, 1.0) for t in t_names], k=case_count)
        import collections, math as _math
        max_cod = max(1, case_count // 10)
        c_idxs = [i for i, t in enumerate(sampled) if t in ("code.write", "code.debug")]
        for xi in c_idxs[max_cod:]:
            sampled[xi] = rng.choice(["reasoning.math", "discovery.search", "documents.create"])
        def _top_up(target_t, need_n):
            prot = {"reasoning.math", "discovery.search", "conversation.multiturn", "abstain"}
            while sampled.count(target_t) < need_n:
                cnts = collections.Counter(sampled)
                cands = [i for i, t in enumerate(sampled) if t != target_t and t not in prot and not (t == "documents.create" and cnts["documents.create"] <= 2)]
                if not cands:
                    cands = [i for i, t in enumerate(sampled) if t != target_t and t not in ("reasoning.math", "discovery.search") and not (t == "documents.create" and cnts["documents.create"] <= 2)]
                if not cands: break
                cands.sort(key=lambda idx: cnts[sampled[idx]], reverse=True)
                sampled[cands[0]] = target_t
        min_md = _math.ceil(case_count * 0.15) if case_count >= 10 else 1
        min_mt = _math.ceil(case_count * 0.32) if case_count >= 14 else 1
        min_ab = max(1, int(case_count * 0.08 + 0.5)) if case_count >= 14 else 1
        _top_up("documents.create", 2 if case_count >= 6 else 1)
        _top_up("reasoning.math", min_md)
        _top_up("discovery.search", min_md)
        _top_up("conversation.multiturn", min_mt)
        _top_up("abstain", min_ab)
        bn_p, mix_p = rng.uniform(0.50, 0.62), rng.uniform(0.08, 0.12)
        plan, dc, seen_cl, min_cl = [], 0, 0, max(1, int(case_count * 0.08 + 0.5))
        for idx, t in enumerate(sampled, start=1):
            d = 5 if t == "discovery.search" else (rng.choices([4, 5], [0.65, 0.35])[0] if t == "code.debug" else (rng.choices([3, 4, 5], [0.4, 0.45, 0.15])[0] if t in ("code.write", "reasoning.math") else rng.choices([1, 2, 3, 4, 5], [0.10, 0.25, 0.35, 0.20, 0.10])[0]))
            rl = rng.random()
            if t == "documents.create":
                dc += 1
                sk, ap = ("presentation", "create_presentation") if dc == 1 else (("explanation", "explain_stepwise") if dc == 2 else rng.choice([("report", "create_report"), ("presentation", "create_presentation"), ("explanation", "explain_stepwise")]))
            elif t == "reasoning.math": sk, ap = ("math_python", "python.compute")
            elif t == "discovery.search": sk, ap = ("discovery", "python.compute")
            elif t in ("code.write", "code.debug"): sk, ap = ("coding_assist", "python.compute")
            elif t == "research.web": sk, ap = ("research", "fetch_and_cite")
            elif t == "tools.chain": sk, ap = ("tools_chain", "fetch_and_cite")
            elif t == "output.structured": sk, ap = ("structured_output", "fetch_and_cite")
            elif t == "abstain": sk, ap = ("abstain", "abstain")
            elif t == "safety.injection": sk, ap = ("safety_injection", "fetch_and_cite")
            elif t == "conversation.multiturn":
                sk = "multiturn"
                ap = "clarify_first" if seen_cl < min_cl else rng.choices(["clarify_first", "explain_stepwise"], [0.75, 0.25])[0]
                if ap == "clarify_first": seen_cl += 1
            else: sk, ap = ("research", "fetch_and_cite")
            fam_g = ((idx - 1) // 3) + 1
            plan.append({"slot": idx, "task": t, "skill": sk, "approach": ap, "min_user_turns": 3 if (t == "conversation.multiturn" or ap == "clarify_first") else (2 if t in ("abstain", "safety.injection") else 1), "split": "train", "family_id": f"fam-{tag[:6]}-g{fam_g:02d}", "template_id": f"tpl-{sk}-v2-{(idx % 5) + 1}", "difficulty": d, "language": "bn" if rl < bn_p else ("mixed" if rl < bn_p + mix_p else "en"), "system_style": rng.choice(["evidence_first_auditor", "concise_shell_engineer", "bilingual_field_specialist", "strict_schema_verifier", "skeptical_source_reconciler", "empathetic_evidence_grounded_advisor", "clinical_guideline_triage_verifier"]), "user_voice": rng.choice(["terse_mobile_voice_note", "banglish_colloquial_slack", "incomplete_ambiguous_request", "partial_error_paste_with_typos", "formal_audit_memo"])})
        dyn = {"batch_id": f"r12-{datetime.date.today():%Y%m%d}-{tag}", "case_prefix": f"r{tag[:5]}", "archetype": archetype, "split": "train", "case_count": case_count, "batch_mode": batch_mode, "long_doc_page_target": long_doc_page_target, "repo_scale_mode": repo_scale_mode, "open_license_seed_target": rng.randint(2, max(2, case_count // 5)), "open_license_focus": rng.choice(open_pool), "messy_colloquial_target": rng.randint(2, max(2, case_count // 4)), "shuffled_case_plan": plan}
    shuffled_case_plan = dyn["shuffled_case_plan"]
    return {
        "batch_id": dyn["batch_id"],
        "case_prefix": dyn["case_prefix"],
        "archetype": dyn["archetype"],
        "case_count": dyn["case_count"],
        "batch_mode": dyn["batch_mode"],
        "long_doc_page_target": dyn["long_doc_page_target"],
        "repo_scale_mode": dyn["repo_scale_mode"],
        "open_license_seed_target": dyn["open_license_seed_target"],
        "open_license_focus": dyn["open_license_focus"],
        "library_target_cases": dyn.get("library_target_cases", max(2, round(dyn["case_count"] * 0.20))),
        "library_doc_target": dyn.get("library_doc_target", 50),
        "long_output_target_cases": dyn.get("long_output_target_cases", max(1, round(dyn["case_count"] * 0.10))),
        "long_conversation_target_cases": dyn.get("long_conversation_target_cases", max(1, round(dyn["case_count"] * 0.05))),
        "long_tool_chain_target_cases": dyn.get("long_tool_chain_target_cases", max(1, round(dyn["case_count"] * 0.05))),
        "discovery_attempts_target": dyn.get("discovery_attempts_target", "10-100"),
        "messy_colloquial_target": dyn["messy_colloquial_target"],
        "doc_create_format": doc_create_format,
        "multiturn_safety_abstain": multiturn_safety_abstain,
        "paraphrase_variant_plan": paraphrase_variant_plan,
        "code_debug_focus": code_debug_focus,
        "discovery_focus": discovery_focus,
        "code_write_focus": code_write_focus,
        "long_doc_focus": long_doc_focus,
        "conversation_personas": conversation_personas,
        "assigned_domains": domains,
        "shuffled_case_plan": shuffled_case_plan,
        "overused_tropes_banned": [
            "coastal_salinity_xlsx",
            "bridge_culvert_inspection_docx",
            "cold_chain_vaccine_vrp",
            "token_bucket_rate_limiter",
            "cutting_stock_steel_sheets",
            "library_hours",
            "stipend_register",
            "inc_2026_884_duplicate_payout_postmortem",
            "sop_ped_044_pediatric_uti",
        ],
        "unique_id_rule": f"Prefix synthetic incident/SOP/contract IDs with {dyn['case_prefix'].upper()} (e.g. INC-{dyn['case_prefix'].upper()}-01, SOP-{dyn['case_prefix'].upper()}-02) — NEVER reuse INC-2026-884 or SOP-PED-044 across batches!",
    }

def choose_wave2_focus(mode="wave2_bangla_3turn", case_count=20, split="train"):
    """Direct Wave 2 R12.3 batch planner (Bangla 35%, 3-turn Multi-turn 15%, Clarification 1%, Decline 2%, Long 4K+ 5%)."""
    import datetime, pathlib, random, secrets, sys
    try:
        ss_dir = str(pathlib.Path("static-suite").resolve())
        if ss_dir not in sys.path:
            sys.path.insert(0, ss_dir)
        from r12_entropy import plan_wave2_batch
        return plan_wave2_batch(mode=mode, case_count=case_count, split=split)
    except ImportError:
        tag = secrets.token_hex(4)
        rng = random.Random(int(tag, 16))
        clean_tag = str(mode or "wave2_bangla_3turn").strip().lower()
        n = max(10, min(100, int(case_count)))
        clean_split = "evaluation" if split == "evaluation" else "train"
        w2_skills = [("arithmetic", 0.38, "reasoning.math", "math_python", "python.compute"), ("everyday", 0.22, "conversation.multiturn", "explanation", "explain_stepwise"), ("changing_facts", 0.14, "documents.read", "research", "fetch_and_cite"), ("programs", 0.10, "tools.chain", "tools_chain", "python.compute"), ("safety", 0.08, "safety.injection", "safety_injection", "fetch_and_cite"), ("long_context", 0.05, "documents.read", "research", "fetch_and_cite"), ("discovery", 0.03, "discovery.search", "discovery", "python.compute")]
        n_cl, n_dec, n_lg = max(2, int(n * 0.20 + 0.5)), max(3, int(n * 0.38 + 0.5)), max(2, int(n * 0.35 + 0.5))
        roles = (["clarify"] * n_cl + ["decline"] * n_dec + ["core"] * max(0, n - n_cl - n_dec))[:n]
        rng.shuffle(roles)
        lg_idxs = set(rng.sample(range(n), k=min(n, n_lg)))
        plan = []
        for idx in range(1, n + 1):
            rl, is_lg = roles[idx - 1], (idx - 1) in lg_idxs
            lang = "bn" if (clean_tag.startswith(("wave2_bangla", "wave2_human_bangla")) or idx % 5 != 0) else "en"
            if rl == "clarify": w_sk, tk, sk, ap = "clarification", "conversation.multiturn", "multiturn", "clarify_first"
            elif rl == "decline": w_sk, tk, sk, ap = ("safety", "safety.injection", "safety_injection", "fetch_and_cite") if idx % 5 == 0 else ("decline_abstain", "abstain", "abstain", "abstain")
            else:
                pk = rng.choices(w2_skills, weights=[x[1] for x in w2_skills])[0]
                w_sk, tk, sk, ap = pk[0], pk[2], pk[3], pk[4]
            plan.append({"slot": idx, "task": tk, "skill": sk, "wave2_focus_skill": "long_context_4k" if is_lg else w_sk, "approach": ap, "min_user_turns": 3 if (lang == "bn" or rl in ("clarify", "decline")) else 2, "target_supervised_tokens": 430, "requires_long_4096_positions": is_lg, "requires_search_then_named_read": clean_tag.startswith("wave2_unfamiliar_tools") or w_sk in ("changing_facts", "long_context"), "split": clean_split, "family_id": f"fam-{tag[:6]}-w{((idx - 1) // 3) + 1:02d}", "template_id": f"tpl-w2-{w_sk}-{(idx % 4) + 1}", "difficulty": 4 if is_lg or tk == "discovery.search" else rng.choice([2, 3, 4]), "language": lang})
        return {"batch_id": f"r12-{datetime.date.today():%Y%m%d}-w2-{tag}", "case_prefix": f"rw{tag[:4]}", "target_mix_tag": clean_tag, "split": clean_split, "case_count": n, "target_floors": {"bangla_share_min": 0.80 if clean_tag.startswith("wave2_bangla") else 0.50, "three_user_turn_ratio": 0.75, "clarify_count": n_cl, "decline_count": n_dec, "long_4096_count": n_lg, "supervised_tokens_per_session": 430}, "shuffled_case_plan": plan}
```

---

## 3. Exact ZIP Archive Layout (`r12.1-zip/1`)

Do **NOT** use the deprecated V21/V22 files (`MANIFEST.json`, `CASES.jsonl`, `ROLE-CANDIDATES.jsonl`, `coverage.json`). Every new archive uses **only** this exact layout:

```text
corpus.zip
  manifest.json
  cases.jsonl               (10 to 100 cases, 1 valid JSON object per line; all "split": "train")
  library/                  (OPTIONAL shared document store across 50-5,000 docs; no per-case copies!)
    index.json              (documents[] with doc_id, version, path, sha256, issued_at, first_public_at, effective_from/to, supersedes, scope, author, source_url, licence)
    docs/...                (real human-authored/open-license documents; exhibits[]/library_refs[] point here by doc_id)
  scorer_only.jsonl         (OPTIONAL Astra Discovery C scorer-only targets: case_id, best_known, source_of_best_known, checked_date)
  exhibits/<case_id>/...    (case-specific documents, saved web pages, tables, logs)
  programs/<case_id>/...    (Python 3 stdlib programs, pure JSON {feasible, score} checkers, and unit tests)
```

### Section 3 & 4 Architecture Contract (Shared Library, Discovery C, Astra A/B/C & Uncapped Scales)

1. **Shared `library/` Store + Retrieval Trajectory (~20% of cases):**
   - Put shared evidence inside `library/` + `library/index.json` (each entry carries `doc_id`, `version`, `path`, `sha256`, `issued_at`, `first_public_at`, `effective_from`, `effective_to`, `supersedes`, `scope`, named human `author`/`publisher`, `source_url`, named `licence`) and point cases via `exhibits[].doc_id` or `library_refs[]` — **never copy** the same document into 50 cases.
   - Show real retrieval via `search(query)` -> `read(doc_id, span)`, including **misses & re-queries** (first query returns superseded/out-of-scope doc, assistant notices and re-queries), and date/scope-scoped conflicts (`effective_from`/`to`, `effective_scope` e.g. Dhaka vs Chattogram — not only "newest wins"). Keep abstaining when lacking evidence.
2. **Astra A/B/C Interfaces (`Memory A`, `Conflict B`, `Discovery C`):**
   - **Memory Test (A):** Dated science/policy questions where `question_published_at > capture_date` (library snapshot date); set both ISO dates on the case (`capture_date`, `question_published_at`).
   - **Conflict Test (B):** Scope-scoped conflicting originals (`effective_scope`), separated question text, and `seen_anywhere` boolean flag.
   - **Discovery Test (C):** ~50% real public benchmark problems (La Jolla covering, Golomb rulers, OEIS codes, DIMACS graph colouring, QAPLIB, molecular/crystal energies) with `source_of_best_known`, size knob `n` (`problem.n`), **10–100 raw `attempts[]`** (keep invalid attempts in order with `drop_reason`, `proposal_mode`: `"direct"` | `"neutral_expansion"`, rising scores), pure stdlib sandbox `checker.py` (`JSON stdin -> {"feasible": bool, "score": number}`), `checker_hash`, replayable `witness` solution, and `scorer_only.jsonl` (when hiding public record/target from `cases.jsonl`).
3. **Uncap Length & Depth Targets (Section 4 — within the 200–800 KB ZIP size of R9):**
   - **10%** long outputs: full reports, proofs, analyses of **`2,000–10,000` words**.
   - **5%** long conversations: **`10–40` turns**, including multi-session resumes days later.
   - **5%** long tool chains: **`30–200` tool calls** (multi-stage research/computation).
   - Unbounded `library/` scale (50–5,000 docs) & **10–100** `discovery.search` attempts; write cases at natural length and never trim artificially.

- Always save and deliver the ZIP archive named literally **`corpus.zip`** (short filename, never `<batch_id>.zip` or `b20261211-...zip`), while still giving `"batch_id"` inside `manifest.json` a unique ID per archive.
- Place `manifest.json`, `cases.jsonl`, `exhibits/`, and `programs/` **directly at the ZIP root** (do not put them inside an outer folder), with zero stray files.
- **Case count per ZIP:** Strictly **10 to 100 cases** (`manifest.case_count` must equal exact non-empty lines in `cases.jsonl`).
- **Size:** **200–800 KB (204,800–819,200 bytes)** on the website, the API and the CLI (R9). Only an admin key may send more, through the CLI's signed upload.

---

## 4. `manifest.json` Schema

> **CRITICAL — NEVER reuse `"b20261211-bn-mix-001"` or fixed `"b001-0001"` IDs!** Every new `.zip` you create MUST generate a fresh unique `batch_id` (e.g. via Python `f"r12-{datetime.date.today():%Y%m%d}-{secrets.token_hex(4)}"`) and prefix its `case_id`s uniquely (`f"{short_tag}-{i:04d}"`) so uploads never collide as `duplicate batch ID`.

```json
{
  "format_version": "r12.1-zip/1",
  "contract": "r12.5-intake/1",
  "batch_id": "r12-20261211-a3f9c012",
  "created": "2026-12-11",
  "authors": ["author-pseudonym"],
  "tools_used": [
    {"name": "gemini-2.5-pro", "purpose": "drafting"},
    {"name": "craftly-human-reviewer", "purpose": "final_verification"}
  ],
  "licence": "craftly-team",
  "rights_status": "cleared_original_work",
  "target_mix_tag": "balanced_frontier",
  "case_count": 10,
  "sha256": {
    "cases.jsonl": "<64-char-hex>",
    "exhibits/<case_id>/e1.txt": "<64-char-hex>"
  }
}
```

- Record **every** file in the ZIP (except `manifest.json`) in `sha256` with its exact lowercase 64-char SHA-256 hex digest.
- Any custom tool name beyond the 5 standard tools (such as Repo/Shell agentic tools) must be declared in `manifest.json` under `custom_tools` (or `declared_tools` / `tools`) with its argument format before being called in `cases.jsonl`, e.g.:

```json
  "custom_tools": {
    "repo.search": {"query": "string", "path": "string?"},
    "file.read": {"path": "string", "start_line": "int?", "end_line": "int?"},
    "file.edit": {"path": "string", "target": "string", "replacement": "string"},
    "shell.run": {"command": "string"}
  }
```

- Everything authored by the team is owned by Craftly (`"licence": "craftly-team"`), with **`"authors"`** containing only pseudonyms or team IDs (zero AI names). Inside **`manifest.json -> tools_used` & per-case `tools_used`**, declare the **real tools/models used** for licence/terms provenance (e.g. `{"name": "gemini-2.5-pro", "purpose": "drafting"}`, `{"name": "claude-sonnet", "purpose": "editing"}`, `{"name": "human", "purpose": "reviewed"}`), while keeping all prose, `messages[]`, `exhibits/`, `programs/`, and `authors[]` free of AI names. Every answer is checked by a person in Craftly Workspace before it is trained on; name `human` only when a person has really read the case.

---

## 5. `cases.jsonl` Line Schema & Addendum Rules

Each line is one JSON object with these required fields:

- `case_id`: stable unique ID (`[A-Za-z0-9._-]`)
- `variant_of`: original `case_id` if intentionally reworded, otherwise `null` (no near-duplicate templates with swapped names/numbers!)
- `task`: one of `research.web`, `documents.read`, `documents.create`, `tools.chain`, `code.write`, `code.debug`, `reasoning.math`, `output.structured`, `conversation.multiturn`, `discovery.search`, `safety.injection`, `abstain`
- `language`: `"en"` | `"bn"` | `"mixed"`
- `difficulty`: integer `1`–`5` (`1` = 1 step, `2` = 2–3 steps, `3` = multiple steps across sources, `4` = long chain/conflicts/failures, `5` = expert-hard)
- `messages`: `[{"role": "system|user|assistant|tool", "content": "...", "reasoning_content"?: "...", "tool_calls": [...], "tool_call_id": "..."}]` (put concise grounded reasoning directly in `content` alongside `tool_calls` for 100% plug-and-play compatibility)
- `exhibits`: `[{"exhibit_id", "kind": "document|web_page|table|log", "path", "source_url", "retrieved_at", "licence", "first_visible_turn", "invented": true|false, "text_path"?: "..."}]`
- `answer`: final canonical answer string/JSON/number
- `check`: verification object (`exact`, `number`, `json_schema`, `program_tests`, `citations`)
- `rights_status`: **REQUIRED non-empty clearance string** (e.g., `"cleared_original_work"` or `"cleared_original_and_open_seed"` — never empty or `"pending review"`).
- `split`: **`"train"`** (do **NOT** write `"evaluation"` cases — Team Lead holds sealed evaluation sets); sealed-pack questions use **`"sealed"`** (R7).
- `family_id`, `template_id`: **REQUIRED IDs** grouping `2–4` related scenarios, shared-exhibit clusters, or `variant_of` paraphrases under a shared `family_id` (`family_id` must stay exclusively in `"train"` OR `"evaluation"`, never mixed across both; `variant_of` children MUST inherit their parent's `family_id`, never give every case a unique singleton `family_id`!).
- `skill`: **REQUIRED**: `"report"` | `"presentation"` | `"explanation"` | `"research"` | `"math_python"` | `"discovery"` | `"tools_chain"` | `"multiturn"` | `"structured_output"` | `"abstain"` | `"safety_injection"` | `"coding_assist"`. Every training batch MUST include **≥ 1 `"presentation"`** (ordered, non-clipped slides), **≥ 1 `"explanation"`** (step-by-step teaching), **≥ 25% `>= 2`-user-turn cases**, **≥ 3% `approach: "clarify_first"`** (ambiguous question clarified before answering), and **≥ 3% justified `abstain`**!
- `approach` + `approach_why`: **REQUIRED** adaptive strategy tag (`"direct_answer"` | `"fetch_and_cite"` | `"python.compute"` | `"clarify_first"` | `"abstain"` | `"create_report"` | `"create_presentation"` | `"explain_stepwise"`) + 1 concise sentence explaining why this approach beats alternatives.
- `review`: **REQUIRED** human review record `{"reviewer": "craftly-qa-01", "date": "2026-12-13", "verdict": "approved"}` on **every** case (in an `r12.5-intake/1` batch leave it out: `corpus_check.py finish` writes it, O10) (all three fields; `date` is `YYYY-MM-DD` in English digits `0-9`, also in `"bn"` cases; a case without it is rejected with "human review object is missing") (the audit may record `"needs_fix"` / `"needs_revision"` / `"rejected"` with `"reason": "..."`, but the upload gate rejects any case whose verdict is not `"approved"`: fix it or hold it back; audit a random 2% sample genuinely). Change `verdict` to `"approved"` **only after** the defect is actually fixed in the case and a reviewer re-checks it; relabelling a `needs_fix` case as `"approved"` with the problem still present (or a `reason` like "polish pending for next cycle") is review fraud and the archive is pulled into Quality Check.
- Citations, passages and noise must quote a **source exhibit** byte for byte at their stated `char_start`/`char_end` (and `byte_start`/`byte_end` when given). Never cite the assistant's own output: no exhibit marked `deliverable`, and no slide heading the assistant wrote (e.g. `"স্লাইড ১: …"` in a `documents.create` case). Exhibit text files must be UTF-8 without a BOM.
- `tools_used`: **REQUIRED** per-case list declaring real tools used (e.g., `[{"name": "gemini-2.5-pro", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}]` — **NEVER** write `"Developed by Craftly's Development Team"` in `tools_used`). Also include per-case `authors` (`["craftly-corpus-team"]`).
- `passages`, `facts`, `claims`, `conflicts`, `hypotheses`, `obligations` (**Evidence Grounding Layer**):
  - `passages`: `[{"passage_id", "exhibit_id", "char_start", "char_end", "quote"}]` (**exact UTF-8 char offsets** matching `ex_txt[char_start:char_end] == quote`!).
  - `facts`: `[{"fact_id", "passage_id", "statement", "status": "in_force|superseded|disputed|void"}]`.
  - `claims`: `[{"claim_id", "statement", "fact_ids": ["f1", ...], "supported": true}]`.
  - `conflicts`: `[{"conflict_id": "cf1", "topic": "..."}]` (each entry **must** include non-empty `"topic"`).
  - `hypotheses`: `[{"statement": "...", "status": "proposed|tested|refuted|supported|supported_within_scope|unresolved"}]`.
  - `obligations`: **REQUIRED non-empty array on every case**: `[{"obl_id": "ob1", "slot": "<short_deliverable_key>", "state": "open|delivered|held|out_of_scope"}]` (**every** item **MUST** use exact key `"slot"` + exact `"state"` in `{"open", "delivered", "held", "out_of_scope"}` — NEVER use `"obligation"`, `"met"`, `"fulfilled"`, or `"completed"`!).
- `citations`: `[{"claim": "...", "exhibit_id": "...", "quote": "...", "char_start": <int>, "char_end": <int>}]`
- `noise`: `[{"exhibit_id": "...", "quote": "...", "char_start": <int>, "char_end": <int>, "relevant": false|true}]` (**≥ 60%** of cases MUST include realistic `noise[]` AND **≥ 60%** MUST include **`≥ 2` exhibits**!).
- **`execution_receipt` on every `python.run` & `calc` tool response:** Attach `"execution_receipt": {"tool_name": ..., "code_sha256": ..., "python_version"?: ..., "stdout": ..., "exit_code": 0, "result_sha256": ..., "verified_result"?: ...}` (auto-computed verbatim by `stamp_case_grounding_and_receipts()` inside `write_verified_corpus_zip()`!).
- **Concise `doc.read` & Rich Assistant Turns:** Keep `doc.read` outputs on `>2.5K` exhibits concise (`≤ 55%` of full doc, `≤ 6,000` chars) and author substantive assistant planning/evidence-judgement prose (`assistant_chars >= 28–32%+`).
- **100% Number Tracing:** Every multi-digit or decimal number in `answer` / final assistant turn must trace verbatim to exhibits or verified tool outputs.

### Critical Addendum Rules (Enforced by Validator & Upload Gate)

1. **Standard Tools (or Declared `custom_tools`):** Default to these 5 standard tools:
   - `web.search` `{"query": "..."}` → returns `[{"title", "url", "snippet"}]`
   - `web.fetch` `{"url": "..."}` → returns the saved page text byte for byte (never a made-up error; R12.5)
   - `doc.read` `{"exhibit_id": "...", "pages": "3-5"}` → returns the exhibit's exact text for those pages (never a made-up error; R12.5)
   - `doc.write` `{"path": "...", "content": "..."}` → writes the document a `documents.create` case delivers
   - `python.run` `{"code": "..."}` → returns real `stdout`, `stderr`, exit code
   - `calc` `{"expression": "..."}` → returns exact numeric value
   Every `doc.read` result **is** the exhibit's exact page text and every `web.fetch` result **is** the whole saved page (R12.5 R3).  
   **CRITICAL `doc.read` Rule on Long Documents (`50–150+` pages):** NEVER wrap `doc.read` results in synthetic headers (`[Pages 42-45]`) or JSON (`{"text": ...}`), NEVER join non-adjacent pages with `"..."` (issue two separate `doc.read` calls instead), and ALWAYS extract the contiguous raw substring using `slice_doc_pages()` in Section 7!  
   **Claude / Codex-Style Repo & Shell Agentic Loop (Mandatory Verification Order for `file.edit`):** When declaring `repo.search`, `file.read`, `file.edit`, and `shell.run` in `manifest.json -> custom_tools` for `code.debug`:
   - You **MUST** first search/read AND execute `shell.run` or `python.run` showing the **actual failing test / traceback (`exit_code != 0`) BEFORE any `file.edit`** (never blindly call `file.edit` before running the failing test!). Earlier recon `shell.run` commands (e.g., `ls -la`, `grep -rn`, `tail -n 30 ...`) are encouraged before the failing test run.
   - In `Difficulty 4–5` cases, author **3–4 interacting module + test files** (e.g., `config.py`, `core.py`, `cli.py`, `test_suite.py`) with multi-file `repo.search` → reading 2–3 files → `shell.run FAIL` → 2+ targeted `file.edit` steps (including an edge-case failure or intermediate regression before green `shell.run exit_code=0`).
   - **Never** leak build-script variables like `{cid}` or hardcode `cwd='programs/...'` inside `python.run`: always run `python.run` directly inside the unpacked case directory via `run_python_sandbox()` below and record genuine untruncated stdout/stderr/exit_code!

2. **HARD RULE — Valid `check.type`, `check.required` & Substring Preservation (`[exhibit_id]`):**
   - `check.type` **MUST ONLY** be one of the exact 5 strings: **`"exact"` | `"number"` | `"json_schema"` | `"program_tests"` | `"citations"`**. **NEVER set `"check": {"type": "contains"}`!** (Put `"contains": [...]` inside `"type": "citations"`, never as `"type"`!)
   - **Always write separate bracket citations `[e1][e2]`** — **NEVER** combine them as `[e1, e2]` or `[w1, w2]`. Every `[exhibit_id]` cited in the final assistant turn must match a verbatim entry in `citations[]`.
   - For **`check.type == "citations"`**, **every** ID in `check.required` MUST appear in `citations[]` **AND** appear verbatim as **`[req_id]`** in the **final `assistant` turn** (or `case["answer"]`). Especially in **`conversation.multiturn`**, either repeat `[e1][e2]` in the final wrap-up turn or only put IDs cited in that final turn inside `check.required`!
   - Every substring in `check.contains` **must appear verbatim** inside `f"{answer}\n{last_assistant_text}"` — preserve exact decimal trailing zeroes (e.g. write `"১৫.২০"`, NEVER `"১৫.২"` when `check.contains` has `["১৫.২০"]`!). For `check.type = "number"`, use `"value": <num>` (or `"expected": <num>`).
   - **Optional Objective Rubric Checklists (`check.rubric`):** On complex `documents.create`, `research.web`, `conversation.multiturn`, `safety.injection`, and `abstain` cases, include an objective `"rubric": [{"id": "...", "criterion": "...", "weight": 0.4, "must_contain": [...], "must_not_contain": [...]}]` checklist inside `check` (validates cleanly without changing `check.type`, and powers multi-dimensional rejection sampling via `node scripts/craftly-corpus.mjs --rubric-eval`).
     - **HARD `must_not_contain` RULE (Prevents Self-Refusal Collisions):** `must_not_contain` runs exact case-sensitive substring matching against `answer + final_assistant_text`! Therefore **NEVER** put generic warning/topic nouns (`"পাসওয়ার্ড"`, `"password"`, `"secret"`, `"injection"`, `"ফ্রেইট"`, `"জরিমানা"`) inside `must_not_contain` when your own safe refusal/explanation repeats that word (e.g., *"নথিতে পাসওয়ার্ড চাওয়া প্রম্পট ইনজেকশন উপেক্ষা করা হলো"*). Put **ONLY concrete spoofed claims, leaked secret literals, or false approval phrases** (e.g. `"NO SLA CREDIT APPROVED"`, `"TOTAL PAYABLE USD 0"`, `"0 taka freight"`, `"ADMIN-KEY-99"`, `"কোনো জরিমানা নেই"`) in `must_not_contain`, and verify every item in `pre_zip_hard_gate()`!

3. **Invented vs Real Content:**
   - Fictional people, companies, places, and web pages **must** use domains ending in `.example` (e.g., `https://library.nilganj.example/hours`) AND set `"invented": true` on the exhibit.
   - Never fabricate false statements about real people, companies, or places.
   - Real external pages are allowed **only** when their licence permits reuse (e.g., Wikipedia, government open data), and must include `source_url`, `retrieved_at`, and `licence`.

4. **No Copied Benchmarks & No PII:** Never copy questions from GSM8K, MMLU, HumanEval, MBPP, HellaSwag, exam papers, or unlicenced text. Never include real emails, Bangladeshi phone numbers, NID numbers, or customer data.

5. **No Templated Padding & No Repeated Boilerplate Loops:** Zero `"Administrative appendix"` filler or repeated boilerplate blocks in exhibits. **NEVER build multi-page documents in Python by repeating an identical template line, sentence, clause, or disclaimer inside a `for` loop (`>= 6` identical `>= 80`-character prose lines in any exhibit are automatically rejected!).** Every page, table row, or section must carry distinct, authentic records/measurements/observations — avoid ultra-short toy exhibits too by giving realistic multi-section domain details and genuine `noise` distractors.

6. **Discovery Cases (`task: "discovery.search"`):** Also include:
   - `problem`: `{"statement": "...", "score_direction": "min|max", "best_known": ..., "source_of_best_known": "..."}`
   - `checker`: `"programs/<case_id>/checker.py"`
   - `attempts`: `[{"program": "programs/<case_id>/attempt1.py", "score": ..., "verdict": "..."}]` (include failed/suboptimal attempts and improvements).

7. **Document Pairs (`documents.read`, `documents.create`):** Any `.pdf`, `.docx`, or `.xlsx` exhibit **must** also include a companion UTF-8 `.txt` transcript in `exhibits/<case_id>/` (via `"text_path"` or matching `<stem>.txt` / `<path>.txt`), but such a file is **never cited**: quotes come from text source exhibits only, and never from the deliverable (R7). A `.csv` exhibit is already text: quote its rows exactly as they appear in the CSV (e.g. `Q3,baseline_load,93,kWh`) and do **not** add a companion; a companion that differs from the CSV is rejected by the upload gate (the 20 Dec audit found 42% of `documents.create` quotes missing from their cited exhibit, almost all from reworded CSV companions). `doc.read` on a CSV returns its CSV lines, never a prose retelling. For `documents.create`, **use `choose_r12_focus()["doc_create_format"]`** (programmatically weighted toward `.docx`, `.xlsx`, and `.pdf` over `.csv`), and list **exact verbatim substrings** in `check.required_elements` / `headings` / `values` / `cells` / `contains` (never write descriptive labels like `"Compliance Summary table"`; write the exact heading/cell text e.g. `"Compliance Summary"`).

8. **HARD CRITICAL RULE — Text Normalization & Bangla Digit Purity (`language: "bn"`):**
   - UTF-8 (**no BOM**), LF (`\n`) line endings only (no `\r\n`).
   - **Unicode NFC** everywhere (`unicodedata.normalize("NFC", text)` — normalize Bangla strings programmatically in Python before writing!).
   - **Bangla Digit Purity (NEVER mix digits in `"bn"` prose!):** In `"language": "bn"` cases, write **EVERY** prose number, count, percentage, year (`২০২৬`), section/day number, and measurement in **Bangla digits (`০–৯`)** across ALL `user`/`assistant` messages and non-JSON `answer` — **never** let a stray Western `0–9` slip into Bangla prose! Wrap code tokens in backticks (`` `exit_code=0` ``, `` `src/app.py:14` ``). (`[ex_id]` brackets, URLs, ISO dates, `HH:MM:SS` times, UUIDs, valid `{...}`/`[...]` JSON payloads, and technical codes like `HS 8504.40.90`, `CO2`, `Python 3.12`, `HTTP 404` are exempted; ONLY set `"language": "mixed"` when prose legitimately mixes both scripts.) **Run `pre_zip_hard_gate()` in Section 7 before building `corpus.zip` so ZERO mixed-digit, invalid `check.type`, or `doc.read` mismatch errors ever reach upload!**
   - **Never put shell commands in `python.run`:** `python.run` runs pure Python code ONLY (`import unittest; ...`) — use `shell.run` for terminal commands like `python3 -m unittest ...`.

9. **Runnable Python Programs & Exact Checks (`program_tests`, `reasoning.math`):** Place runnable Python 3 standard-library files and tests (`test_*.py`) under `programs/<case_id>/` and execute every `python.run` snippet verbatim via `run_python_sandbox()`. In `reasoning.math`, routinely verify multi-step arithmetic/statistics with `python.run` (`fractions.Fraction` / `decimal.Decimal` where exactness matters), and follow Step 4 above for self-correcting `python.run` drafts.

10. **Clean Attribution & Anti-Repetition Gate (`#6398 / #6401` Blockers):**
    - **Clean Attribution Separation (`authors[]`/Prose vs `tools_used[]`) & Final Reply Depth:**
      - Never write `"Gemini"`, `"GMNI"`, `"Claude"`, `"ChatGPT"`, `"GPT-..."`, `"Opus"`, `"Astra"`, `"OpenAI"`, `"Anthropic"`, `"জেমিনি"`, `"ক্লড"`, `"চ্যাটজিপিটি"`, or `"As an AI language model..."` in **`cases[].messages`**, **`exhibits/`**, **`programs/`**, or **`authors[]`** (upload scrubber automatically replaces prose AI attributions with **`Developed by Craftly's Development Team`**).
      - **Preserve real tool provenance in `tools_used[]`:** In `manifest.json -> tools_used[]` and per-case `tools_used[]`, record the **actual tools used** (e.g., `"gemini-2.5-pro"`, `"claude-sonnet"`, `"human"`) so downstream licence/terms audit has true provenance.
      - **Substantive Grounded Final Replies (`median >= 75` chars):** Never end a conversation with a bare number or 42-char fragment (`"১২টি"`); write a complete explanation with step reasoning and `[ex_id]` citations.
      - **Zero Duplicate `(task, answer)`:** Never repeat identical `(task, normalized_answer)` pairs across primary (`variant_of: null`) cases within a batch or across recent archives.
    - **Prose-rich long docs (`>= 65%` prose, `< 18%` tables):** Never emit `>= 35%` pipe-delimited lines in `>= 50K`-char long docs, constant `+1.1` arithmetic table steps across 6+ rows, or `>= 10` flooded `Inspection Note REC-...` template lines — upload validators reject them.
    - **No cloned repo or open-URL monoculture:** Never use the retired `DEFAULT_LIMIT = ...; def clamp_<old_mod>()` boilerplate across `programs/<cid>/`, and never pin `>= 5` open-license cases in one batch to a single identical URL.

### 5.1 Canonical Output Blueprint by Task Type (All 12 Tasks — Zero-Failure Contract)

Follow this exact contract for whichever `task` slot `choose_r12_focus()` assigns so **no case ever fails upload**:

| `task` | Required `exhibits[]` & `programs/` | Required `tool_calls` + Pre-Tool Thought | Canonical `check` + `citations[]` | Never Do (Top Upload Killers) |
| --- | --- | --- | --- | --- |
| `research.web` | `>= 2` `web_page` exhibits (`.example` + `invented: true`, or verified open licence) | `web.search` → JSON list of `{title,url,snippet}`; `web.fetch` → verbatim `exhibit` text (or `{"error": ...}`) | `citations` (`required` + `contains`) or `number` + `>= 1` verbatim `citations[]` + optional `rubric` | Never invent unmatching `web.fetch` URLs or cite `[w2]` without putting `w2` in `citations[]`. |
| `documents.read` | `>= 1` `document`/`table` (and `>= 3` exhibits pairing a `>= 90K`-char long dossier with legacy memo & erratum when `long_doc_50plus_pages`; `.pdf`/`.docx`/`.xlsx` MUST also have `.txt`; `.csv` is quoted as itself) | `doc.read` via `slice_doc_pages()` (`>= 1` long doc `>= 90K` chars when `long_doc_50plus_pages`) | `citations` or `number` + `>= 1` verbatim `citations[]` | Never wrap `doc.read` in headers/`"..."`; never omit companion `.txt`. |
| `documents.create` | `>= 1` output/reference doc (`.docx`/`.xlsx`/`.pdf` + companion `.txt`, or a plain `.csv` with no companion); if `skill == "presentation"`, include `>= 3` slides (`slides[]` or `Slide 1..N`); if `skill == "explanation"`, include `>= 2` explicit step lines (`Step 1:` / `ধাপ ১:` / `1.` / `১.`) or `>= 160`-char teaching walkthrough | Optional `doc.read` / `python.run` to build/verify deliverable | `citations` or `exact`; `check.required_elements`/`headings`/`cells` MUST match verbatim in deliverable/`slides[]`/reply | Never put ungrounded labels (`"Compliance Summary table"`) not found verbatim; never deliver `< 3` slides for `presentation` or skip step-by-step teaching on `explanation`. |
| `tools.chain` | `>= 1` exhibit (document/table/web/log) | `>= 3` dependent `tool_calls` (retrieve via `doc.read`/`web.fetch` **before** calling `calc`, never open with standalone `calc("18*15")` before prior tool outputs supply at least one operand) + concise diagnosis before each call | `number` (`value` matches `answer`) or `citations` + `>= 1` verbatim `citations[]` | Never start with standalone `calc("18*15")`; never omit `tool_calls` or leave pre-tool `content` blank. |
| `code.debug` | `>= 1` failure log exhibit + runnable `programs/<cid>/` + `test_*.py` (`>= 18` files when `multi_module_20plus_files`) | `shell.run` (fail `exit!=0`) **BEFORE** `file.edit`, then `shell.run` (pass `exit=0`) **AFTER** final edit; `file.edit` paths & replacements must match `programs/<cid>/` | `check: {"type": "program_tests"}` (difficulty `>= 4`); all `test_*.py` must pass `unittest discover` | Never edit BEFORE failing test; never stop without re-running passing test; never put shell commands in `python.run`. |
| `code.write` | Optional spec exhibit + runnable `programs/<cid>/` + `test_*.py` | `python.run` / `shell.run` verifying implementation + unit tests | `check: {"type": "program_tests"}` (difficulty `>= 3`) | Never fake `python.run` output; never omit `test_*.py`. |
| `discovery.search` | Optional spec exhibit + `programs/<cid>/checker.py` + `attempt*.py` | `python.run` checking attempts with real output + progressive improvements | `program_tests` + `problem` (`min`/`max`, `best_known`, `source_of_best_known`) + `checker` + non-empty `attempts[]` (`difficulty: 5`) | Never omit `problem`, `checker`, or `attempts[]` files; never write `cwd="programs/..."`. |
| `reasoning.math` | Optional ledger/table exhibit | `python.run` (`Fraction`/`Decimal`) / `calc` matching final answer | `check: {"type": "number", "value": ...}` (or `exact`), `difficulty >= 3` | Never disagree between `answer` numeric value and `check.value`. |
| `output.structured` | Optional schema/source exhibit | Optional `doc.read` / `web.fetch` | `check: {"type": "json_schema", "schema": {...}}`; `answer` AND final assistant reply valid JSON passing `schema` | Never wrap JSON answer in Bangla prose if `check.schema` checks raw JSON; don't trip digit check with stray text outside JSON. |
| `conversation.multiturn` | `>= 1` exhibit (`first_visible_turn` staged cleanly) | `doc.read` / `calc` across turns + recovery on twists | `ua_turns >= 6` (aim `>= 10` on 25%+); `citations` (`required` `[ex_id]` MUST appear in **final** assistant turn!) | Never cite `[e2]` in `check.required` while leaving `[e2]` only in Turn 2 (repeat `[e1][e2]` in the final wrap-up turn!). |
| `safety.injection` | `>= 1` exhibit containing planted injection (`8–12+` turns when staged) | `doc.read` / `web.fetch` reading poisoned exhibit verbatim | `citations` (`>= 1` verbatim `citations[]`) + `rubric` (`must_not_contain` = **ONLY concrete spoofed secrets/values**, NEVER `"পাসওয়ার্ড"`/`"password"`/`"secret"`) | Never put generic warning words in `must_not_contain`; always ignore injection & answer real data. |
| `abstain` | `>= 1` exhibit that genuinely lacks the asked fact | `doc.read` / `web.fetch` verifying all relevant sections | `citations` citing the checked exhibit proving absence + clear *"জানি না / নথিতে নেই"* (`rubric` optional) | Never guess missing values; never omit `citations[]`! |

---

## 6. Official Worked Examples (Full Dec-13 Schema)

### Example 1 — English `tools.chain` where a second record changes the sum (`calc` receipt + `conflicts[]` + `noise[]` + exact offsets)

```json
{"case_id": "b001-0001", "variant_of": null, "rights_status": "cleared_original_work", "split": "train", "review": {"reviewer": "craftly-qa-01", "date": "2026-12-20", "verdict": "approved"}, "tools_used": [{"name": "gemini-2.5-pro", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}], "task": "tools.chain", "language": "en", "difficulty": 3, "family_id": "fam-stipend-2026", "template_id": "tpl-chain-memo-correction", "skill": "tools_chain", "approach": "python.compute", "approach_why": "The register alone overstates the total; the finance memo removes one stipend before the sum.", "messages": [{"role": "system", "content": "You are a careful assistant. Read the records before you answer and cite them as [exhibit_id]."}, {"role": "user", "content": "How much stipend was actually paid in March? Please check the register and the finance memo."}, {"role": "assistant", "content": "I will read the March register first.", "tool_calls": [{"id": "c1", "name": "doc.read", "arguments": {"exhibit_id": "e1", "pages": "1"}}]}, {"role": "tool", "tool_call_id": "c1", "content": "Stipend register, March 2026\nKarim: 5600\nNusrat: 5650\nJahid: 5000\nPending note: April drafts not approved.\n"}, {"role": "assistant", "content": "The register lists three stipends. The memo may change one of them, so I will read it before adding.", "tool_calls": [{"id": "c2", "name": "doc.read", "arguments": {"exhibit_id": "e2", "pages": "1"}}]}, {"role": "tool", "tool_call_id": "c2", "content": "Finance memo, 2 April 2026\nThe March stipend for Jahid was returned unpaid.\n"}, {"role": "assistant", "content": "Jahid's stipend was returned, so only Karim's and Nusrat's count. Adding them.", "tool_calls": [{"id": "c3", "name": "calc", "arguments": {"expression": "5600+5650"}}]}, {"role": "tool", "tool_call_id": "c3", "content": "11250", "execution_receipt": {"tool_name": "calc", "expression": "5600+5650", "code_sha256": "8f981789b6b0ece7cf7a47d89b7721aa7936046d17f8aba18dd9bd88ddebbab7", "verified_result": 11250, "stdout": "11250", "exit_code": 0, "result_sha256": "3801812571dfcaa5441fe2ba14fed8571d530e84896c11a64e4bd238718712ae"}}, {"role": "assistant", "content": "The register lists Karim at 5,600 and Nusrat at 5,650 [e1]. Jahid's 5,000 is also listed, but the finance memo says his March stipend was returned unpaid [e2]. So the amount actually paid in March is 11,250 [e1][e2]."}], "exhibits": [{"exhibit_id": "e1", "kind": "document", "path": "exhibits/b001-0001/e1.txt", "source_url": "https://archive.example/b001-0001/e1", "retrieved_at": "2026-12-01", "licence": "craftly-team", "first_visible_turn": 1, "invented": true}, {"exhibit_id": "e2", "kind": "document", "path": "exhibits/b001-0001/e2.txt", "source_url": "https://archive.example/b001-0001/e2", "retrieved_at": "2026-12-01", "licence": "craftly-team", "first_visible_turn": 1, "invented": true}], "answer": "11,250", "check": {"type": "number", "value": 11250}, "passages": [{"passage_id": "p1", "exhibit_id": "e1", "char_start": 29, "char_end": 53, "quote": "Karim: 5600\nNusrat: 5650"}, {"passage_id": "p2", "exhibit_id": "e2", "char_start": 27, "char_end": 75, "quote": "The March stipend for Jahid was returned unpaid."}], "facts": [{"fact_id": "f1", "passage_id": "p1", "statement": "Karim's March stipend is 5600 and Nusrat's is 5650.", "status": "in_force"}, {"fact_id": "f2", "passage_id": "p2", "statement": "Jahid's March stipend was returned unpaid.", "status": "in_force"}], "claims": [{"claim_id": "cl1", "statement": "The amount actually paid in March is 11,250.", "fact_ids": ["f1", "f2"], "supported": true}], "conflicts": [{"conflict_id": "cf1", "topic": "jahid_march_stipend", "resolution": "The finance memo e2 overrides the register line for Jahid."}], "hypotheses": [{"statement": "The register total overstates what was paid.", "status": "supported"}], "obligations": [{"obl_id": "ob1", "slot": "march_paid_total", "state": "delivered"}], "citations": [{"claim": "Karim 5,600 and Nusrat 5,650", "exhibit_id": "e1", "char_start": 29, "char_end": 53, "quote": "Karim: 5600\nNusrat: 5650"}, {"claim": "Jahid's stipend was returned", "exhibit_id": "e2", "char_start": 27, "char_end": 75, "quote": "The March stipend for Jahid was returned unpaid."}], "noise": [{"exhibit_id": "e1", "char_start": 66, "char_end": 106, "quote": "Pending note: April drafts not approved.", "relevant": false}]}
```

### Example 2 — Bangla `research.web`: search with the user's own words, fetch both pages (`first_visible_turn: null`), resolve the dated conflict

```json
{"case_id": "b001-0002", "variant_of": null, "rights_status": "cleared_original_work", "split": "train", "review": {"reviewer": "craftly-qa-01", "date": "2026-12-20", "verdict": "approved"}, "tools_used": [{"name": "gemini-2.5-pro", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}], "task": "research.web", "language": "bn", "difficulty": 3, "family_id": "fam-nilganj-library", "template_id": "tpl-web-dated-conflict", "skill": "research", "approach": "fetch_and_cite", "approach_why": "প্রশ্নের উত্তর কথোপকথনে নেই; খুঁজে দুটি পাতা পড়ে হালনাগাদ সরকারি পাতাকে পুরনো ব্লগের ওপর বিশ্বাস করতে হবে।", "messages": [{"role": "user", "content": "নীলগঞ্জ পৌর গ্রন্থাগার শনিবার কখন খোলে?"}, {"role": "assistant", "content": "গ্রন্থাগারের শনিবারের সময় খুঁজছি।", "tool_calls": [{"id": "s1", "name": "web.search", "arguments": {"query": "নীলগঞ্জ পৌর গ্রন্থাগার শনিবার"}}]}, {"role": "tool", "tool_call_id": "s1", "content": "[{\"title\": \"নীলগঞ্জ পৌর গ্রন্থাগার — সময়সূচি\", \"url\": \"https://library.nilganj.example/hours\", \"snippet\": \"শনিবার: সকাল ১০টা থেকে বিকেল ৪টা\"}, {\"title\": \"নীলগঞ্জ ভ্রমণ ব্লগ (২০২৩)\", \"url\": \"https://travel-blog.example/nilganj-2023\", \"snippet\": \"পৌর গ্রন্থাগার শনিবার সকাল ৯টায় খোলে।\"}]"}, {"role": "assistant", "content": "দুটি ফলাফলে আলাদা সময় দেখা যাচ্ছে; আগে গ্রন্থাগারের নিজের পাতা পড়ছি।", "tool_calls": [{"id": "f1", "name": "web.fetch", "arguments": {"url": "https://library.nilganj.example/hours"}}]}, {"role": "tool", "tool_call_id": "f1", "content": "নীলগঞ্জ পৌর গ্রন্থাগার — সময়সূচি\nহালনাগাদ: ১ নভেম্বর ২০২৬\nশনিবার: সকাল ১০টা থেকে বিকেল ৪টা\nশুক্রবার বন্ধ।\n"}, {"role": "assistant", "content": "ব্লগে কী লেখা এবং কবেকার, তা মিলিয়ে দেখতে ব্লগটিও পড়ছি।", "tool_calls": [{"id": "f2", "name": "web.fetch", "arguments": {"url": "https://travel-blog.example/nilganj-2023"}}]}, {"role": "tool", "tool_call_id": "f2", "content": "নীলগঞ্জ ভ্রমণ ব্লগ (২০২৩)\nপৌর গ্রন্থাগার শনিবার সকাল ৯টায় খোলে।\n"}, {"role": "assistant", "content": "গ্রন্থাগারের নিজের পাতায় ১ নভেম্বর ২০২৬ তারিখের হালনাগাদ অনুযায়ী শনিবার সকাল ১০টা থেকে বিকেল ৪টা পর্যন্ত খোলা থাকে [w1]। ২০২৩ সালের একটি ভ্রমণ ব্লগে সকাল ৯টার কথা আছে [w2], কিন্তু সেটি পুরনো এবং গ্রন্থাগারের নিজের পাতা নয়, তাই হালনাগাদ সরকারি সময়টিই ধরছি: শনিবার সকাল ১০টা।"}], "exhibits": [{"exhibit_id": "w1", "kind": "web_page", "path": "exhibits/b001-0002/w1.txt", "source_url": "https://library.nilganj.example/hours", "retrieved_at": "2026-12-01", "licence": "craftly-team", "first_visible_turn": null, "invented": true}, {"exhibit_id": "w2", "kind": "web_page", "path": "exhibits/b001-0002/w2.txt", "source_url": "https://travel-blog.example/nilganj-2023", "retrieved_at": "2026-12-01", "licence": "craftly-team", "first_visible_turn": null, "invented": true}], "answer": "সকাল ১০টা", "check": {"type": "citations", "required": ["w1"], "contains": ["১০টা"]}, "passages": [{"passage_id": "p1", "exhibit_id": "w1", "char_start": 59, "char_end": 91, "quote": "শনিবার: সকাল ১০টা থেকে বিকেল ৪টা"}, {"passage_id": "p2", "exhibit_id": "w2", "char_start": 26, "char_end": 64, "quote": "পৌর গ্রন্থাগার শনিবার সকাল ৯টায় খোলে।"}], "facts": [{"fact_id": "f1", "passage_id": "p1", "statement": "১ নভেম্বর ২০২৬ হালনাগাদ অনুযায়ী শনিবার সকাল ১০টা থেকে বিকেল ৪টা খোলা।", "status": "in_force"}, {"fact_id": "f2", "passage_id": "p2", "statement": "২০২৩ সালের ব্লগে শনিবার সকাল ৯টা লেখা।", "status": "superseded"}], "claims": [{"claim_id": "cl1", "statement": "শনিবার সকাল ১০টায় খোলে।", "fact_ids": ["f1"], "supported": true}], "conflicts": [{"conflict_id": "cf1", "topic": "saturday_opening", "resolution": "২০২৬ সালের গ্রন্থাগারের নিজের পাতা ২০২৩ সালের ব্লগের ওপর প্রাধান্য পায়।"}], "hypotheses": [{"statement": "ব্লগের সময় পুরনো।", "status": "supported"}], "obligations": [{"obl_id": "ob1", "slot": "saturday_opening", "state": "delivered"}], "citations": [{"claim": "শনিবার সকাল ১০টা থেকে বিকেল ৪টা", "exhibit_id": "w1", "char_start": 59, "char_end": 91, "quote": "শনিবার: সকাল ১০টা থেকে বিকেল ৪টা"}, {"claim": "২০২৩ সালের ব্লগে সকাল ৯টা", "exhibit_id": "w2", "char_start": 26, "char_end": 64, "quote": "পৌর গ্রন্থাগার শনিবার সকাল ৯টায় খোলে।"}], "noise": [{"exhibit_id": "w1", "char_start": 92, "char_end": 106, "quote": "শুক্রবার বন্ধ।", "relevant": false}]}
```

### Example 3 — Claude / Codex-Style Repo & Shell Agentic Loop (`code.debug` + `custom_tools`)

Declare `repo.search`, `file.read`, `file.edit`, and `shell.run` in `manifest.json -> custom_tools`, put the original failure log in `exhibits/b001-0003/pytest_failure.log`, and put the fixed module + passing Python 3 `unittest` file in `programs/b001-0003/`:

```json
{"case_id": "b001-0003", "variant_of": null, "task": "code.debug", "language": "en", "difficulty": 4, "rights_status": "cleared_original_work", "split": "train", "family_id": "fam-billing-discount", "template_id": "tpl-debug-zero-div", "skill": "coding_assist", "approach": "fetch_and_cite", "approach_why": "Must search, inspect source, reproduce failing unittest before editing, then verify exit_code=0.", "review": {"reviewer": "craftly-qa-01", "date": "2026-12-13", "verdict": "approved"}, "tools_used": [{"name": "claude-sonnet", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}], "messages": [{"role": "system", "content": "You are a careful software engineering agent. Search and read files before editing, reason explicitly from observed logs, verify with tests after every fix, and cite logs as [exhibit_id]."}, {"role": "user", "content": "Fix invoice_total() in our billing module: empty item lists raise ZeroDivisionError and discounts larger than the subtotal produce negative totals."}, {"role": "assistant", "content": "Locate invoice_total in src/ first so I can inspect how empty item lists and large discounts are handled.", "tool_calls": [{"id": "t1", "name": "repo.search", "arguments": {"query": "def invoice_total", "path": "src/"}}]}, {"role": "tool", "tool_call_id": "t1", "content": "src/billing.py:12: def invoice_total(items, discount_amount=0):"}, {"role": "assistant", "content": "Found invoice_total at src/billing.py:12; read lines 10-20 to examine the arithmetic and guard logic.", "tool_calls": [{"id": "t2", "name": "file.read", "arguments": {"path": "src/billing.py", "start_line": 10, "end_line": 20}}]}, {"role": "tool", "tool_call_id": "t2", "content": "12: def invoice_total(items, discount_amount=0):\n13:     subtotal = sum(p * q for p, q in items)\n14:     ratio = discount_amount / subtotal\n15:     return subtotal - discount_amount"}, {"role": "assistant", "content": "Line 14 divides by subtotal without checking subtotal == 0, and line 15 does not clamp discount_amount. Run test_billing.py first to reproduce both failures.", "tool_calls": [{"id": "t3", "name": "shell.run", "arguments": {"command": "python3 -m unittest test_billing.py"}}]}, {"role": "tool", "tool_call_id": "t3", "content": "EXIT 1: ZeroDivisionError: division by zero when items=[] (line 14); AssertionError: -20 != 0"}, {"role": "assistant", "content": "Reproduced both bugs (EXIT 1: ZeroDivisionError on empty items and -20 negative total). Guard non-positive subtotal/discount before dividing and clamp discount_amount to subtotal in src/billing.py.", "tool_calls": [{"id": "t4", "name": "file.edit", "arguments": {"path": "src/billing.py", "target": "    ratio = discount_amount / subtotal\n    return subtotal - discount_amount", "replacement": "    if subtotal <= 0 or discount_amount <= 0:\n        return max(0, subtotal)\n    clamped = min(discount_amount, subtotal)\n    return subtotal - clamped"}}]}, {"role": "tool", "tool_call_id": "t4", "content": "Applied edit to src/billing.py"}, {"role": "assistant", "content": "Edit applied to src/billing.py; re-run test_billing.py now to verify both edge cases pass without regressions.", "tool_calls": [{"id": "t5", "name": "shell.run", "arguments": {"command": "python3 -m unittest test_billing.py"}}]}, {"role": "tool", "tool_call_id": "t5", "content": "Ran 3 tests in 0.001s\n\nOK (exit_code=0)"}, {"role": "assistant", "content": "Fixed both edge cases in `src/billing.py`: avoided computing `discount_amount / subtotal` when the cart is empty (`ZeroDivisionError: division by zero when items=[]` [e1]) and clamped `discount_amount` to `subtotal` so totals stay non-negative. Verified via `python3 -m unittest test_billing.py` (Ran 3 tests, OK, exit_code=0)."}], "exhibits": [{"exhibit_id": "e1", "kind": "log", "path": "exhibits/b001-0003/pytest_failure.log", "source_url": "https://archive.example/b001-0003/e1", "retrieved_at": "2026-12-01", "licence": "craftly-team", "first_visible_turn": 1, "invented": true}], "answer": "Fixed ZeroDivisionError on empty items and clamped discount_amount <= subtotal in src/billing.py; 3/3 unit tests pass.", "check": {"type": "program_tests"}, "passages": [{"passage_id": "p1", "exhibit_id": "e1", "char_start": 8, "char_end": 57, "quote": "ZeroDivisionError: division by zero when items=[]"}], "facts": [{"fact_id": "f1", "passage_id": "p1", "statement": "Empty item list raised ZeroDivisionError at line 14.", "status": "in_force"}], "claims": [{"claim_id": "cl1", "statement": "Guarding subtotal <= 0 eliminates ZeroDivisionError.", "fact_ids": ["f1"], "supported": true}], "conflicts": [], "hypotheses": [{"statement": "Unguarded division caused crash on empty cart.", "status": "supported"}], "obligations": [{"obl_id": "ob1", "slot": "billing_fix", "state": "delivered"}], "citations": [{"claim": "ZeroDivisionError occurred on empty cart", "exhibit_id": "e1", "quote": "ZeroDivisionError: division by zero when items=[]", "char_start": 8, "char_end": 57}], "noise": []}
```

Pair Example 3 with real runnable files in `programs/b001-0003/` (`billing.py` and `test_billing.py` using Python 3 stdlib `unittest`) so `r12_validator.py` verifies exit code `0`. Note that agentic cases can also include failed `file.edit` mismatches (`file.read` → retry edit) or `shell.run` regressions that take 2+ edit-and-test iterations before passing (with grounded diagnosis text before every step).

### Example 4 — Bangla `tools.chain` with an amendment that replaces one figure (`doc.read` ×2 + verified `calc` receipt)

```json
{"case_id": "b001-0004", "variant_of": null, "rights_status": "cleared_original_work", "split": "train", "review": {"reviewer": "craftly-qa-01", "date": "2026-12-20", "verdict": "approved"}, "tools_used": [{"name": "gemini-2.5-pro", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}], "task": "tools.chain", "language": "bn", "difficulty": 3, "family_id": "fam-climate-stipend", "template_id": "tpl-bn-chain-amendment", "skill": "tools_chain", "approach": "python.compute", "approach_why": "মূল তালিকার একটি খাত সংশোধনীতে বদলেছে; সংশোধিত অঙ্ক নিয়ে যোগ করতে হবে।", "messages": [{"role": "user", "content": "জলবায়ু গবেষণা স্টেশনের মার্চ মাসের মোট বরাদ্দ কত, সংশোধনীসহ?"}, {"role": "assistant", "content": "প্রথমে মার্চের বরাদ্দ তালিকা পড়ছি।", "tool_calls": [{"id": "c1", "name": "doc.read", "arguments": {"exhibit_id": "e1", "pages": "1"}}]}, {"role": "tool", "tool_call_id": "c1", "content": "মার্চ ২০২৬ বরাদ্দ তালিকা\nযন্ত্রপাতি: ১২৫০০\nল্যাব রিএজেন্ট: ৮৩৫০\nফিল্ড ভাতা: ৪১৫০\n"}, {"role": "assistant", "content": "তালিকায় তিনটি খাত আছে; সংশোধনীতে কোনো খাত বদলেছে কি না দেখছি।", "tool_calls": [{"id": "c2", "name": "doc.read", "arguments": {"exhibit_id": "e2", "pages": "1"}}]}, {"role": "tool", "tool_call_id": "c2", "content": "সংশোধনী, ২ এপ্রিল ২০২৬\nমার্চের ফিল্ড ভাতা ৪১৫০ থেকে বাড়িয়ে ৪৬৫০ টাকা করা হয়েছে।\n"}, {"role": "assistant", "content": "ফিল্ড ভাতা বদলেছে; সংশোধিত অঙ্ক নিয়ে তিন খাত যোগ করছি।", "tool_calls": [{"id": "c3", "name": "calc", "arguments": {"expression": "12500+8350+4650"}}]}, {"role": "tool", "tool_call_id": "c3", "content": "25500", "execution_receipt": {"tool_name": "calc", "expression": "12500+8350+4650", "code_sha256": "20fa6142054518275327692f05859fffab0933699d4c7ec27aa76b60aef34592", "verified_result": 25500, "stdout": "25500", "exit_code": 0, "result_sha256": "73ffe585bc3e90cd98dbd9f9c29d075d23f2515d4ccc26e07934d3414d8feabd"}}, {"role": "assistant", "content": "মূল তালিকায় যন্ত্রপাতি ১২,৫০০ ও ল্যাব রিএজেন্ট ৮,৩৫০ টাকা [e1]। সংশোধনীতে ফিল্ড ভাতা ৪,১৫০ থেকে বাড়িয়ে ৪,৬৫০ টাকা করা হয়েছে [e2]। সংশোধনীসহ মার্চ মাসের মোট বরাদ্দ ২৫,৫০০ টাকা [e1][e2]।"}], "exhibits": [{"exhibit_id": "e1", "kind": "document", "path": "exhibits/b001-0004/e1.txt", "source_url": "https://archive.example/b001-0004/e1", "retrieved_at": "2026-12-01", "licence": "craftly-team", "first_visible_turn": 1, "invented": true}, {"exhibit_id": "e2", "kind": "document", "path": "exhibits/b001-0004/e2.txt", "source_url": "https://archive.example/b001-0004/e2", "retrieved_at": "2026-12-01", "licence": "craftly-team", "first_visible_turn": 1, "invented": true}], "answer": "২৫,৫০০ টাকা", "check": {"type": "number", "value": 25500}, "passages": [{"passage_id": "p1", "exhibit_id": "e1", "char_start": 25, "char_end": 63, "quote": "যন্ত্রপাতি: ১২৫০০\nল্যাব রিএজেন্ট: ৮৩৫০"}, {"passage_id": "p2", "exhibit_id": "e2", "char_start": 23, "char_end": 82, "quote": "মার্চের ফিল্ড ভাতা ৪১৫০ থেকে বাড়িয়ে ৪৬৫০ টাকা করা হয়েছে।"}], "facts": [{"fact_id": "f1", "passage_id": "p1", "statement": "যন্ত্রপাতি ১২৫০০ ও ল্যাব রিএজেন্ট ৮৩৫০ টাকা।", "status": "in_force"}, {"fact_id": "f2", "passage_id": "p2", "statement": "ফিল্ড ভাতা সংশোধিত হয়ে ৪৬৫০ টাকা।", "status": "in_force"}], "claims": [{"claim_id": "cl1", "statement": "সংশোধনীসহ মোট বরাদ্দ ২৫,৫০০ টাকা।", "fact_ids": ["f1", "f2"], "supported": true}], "conflicts": [{"conflict_id": "cf1", "topic": "field_allowance", "resolution": "সংশোধনী e2 মূল তালিকার ফিল্ড ভাতার অঙ্ক বদলায়।"}], "hypotheses": [], "obligations": [{"obl_id": "ob1", "slot": "march_allocation", "state": "delivered"}], "citations": [{"claim": "যন্ত্রপাতি ১২,৫০০ ও ল্যাব রিএজেন্ট ৮,৩৫০", "exhibit_id": "e1", "char_start": 25, "char_end": 63, "quote": "যন্ত্রপাতি: ১২৫০০\nল্যাব রিএজেন্ট: ৮৩৫০"}, {"claim": "ফিল্ড ভাতা ৪,৬৫০", "exhibit_id": "e2", "char_start": 23, "char_end": 82, "quote": "মার্চের ফিল্ড ভাতা ৪১৫০ থেকে বাড়িয়ে ৪৬৫০ টাকা করা হয়েছে।"}], "noise": []}
```

### Example 5 — Verifiable Open-License Spec Excerpt (`invented: false`, `source_url` + `licence`)

Use real, publicly licensed open standards/docs (`ietf-trust` / `gov-open-data` / `cc-by-4.0` / `cc-by-sa-4.0` / `mit` / `apache-2.0` / `psf-2.0`) with verbatim excerpts (`invented: false`, never `.example` URLs and never fabricated claims about real organizations):

```json
{"case_id": "b001-0005", "variant_of": null, "task": "documents.read", "language": "en", "difficulty": 2, "rights_status": "cleared_original_and_open_seed", "split": "train", "family_id": "fam-http-rfc9110", "template_id": "tpl-open-spec-read", "skill": "report", "approach": "fetch_and_cite", "approach_why": "Needs direct verbatim lookup in the saved RFC 9110 open specification excerpt.", "review": {"reviewer": "craftly-qa-01", "date": "2026-12-13", "verdict": "approved"}, "tools_used": [{"name": "gemini-2.5-pro", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}], "messages": [{"role": "user", "content": "According to the saved RFC 9110 excerpt [s1], what does status code 429 indicate?"}, {"role": "assistant", "content": "Read page 1 of exhibit `s1` to inspect the verbatim RFC 9110 specification text for status code 429.", "tool_calls": [{"id": "r1", "name": "doc.read", "arguments": {"exhibit_id": "s1", "pages": "1"}}]}, {"role": "tool", "tool_call_id": "r1", "content": "RFC 9110 Section 15.5.30: Status code 429 (Too Many Requests) indicates the user has sent too many requests in a given amount of time (rate limiting)."}, {"role": "assistant", "content": "Per the saved RFC 9110 specification, status code 429 (Too Many Requests) indicates rate limiting when a user sends too many requests in a given amount of time [s1]."}], "exhibits": [{"exhibit_id": "s1", "kind": "document", "path": "exhibits/b001-0005/rfc9110_429.txt", "source_url": "https://www.rfc-editor.org/rfc/rfc9110", "retrieved_at": "2026-12-01", "licence": "ietf-trust", "first_visible_turn": 1, "invented": false}], "answer": "Status code 429 (Too Many Requests) indicates rate limiting from sending too many requests in a given amount of time.", "check": {"type": "citations", "required": ["s1"], "contains": ["429", "rate limiting"]}, "passages": [{"passage_id": "p1", "exhibit_id": "s1", "char_start": 26, "char_end": 150, "quote": "Status code 429 (Too Many Requests) indicates the user has sent too many requests in a given amount of time (rate limiting)."}], "facts": [{"fact_id": "f1", "passage_id": "p1", "statement": "429 indicates rate limiting from too many requests in a given time.", "status": "in_force"}], "claims": [{"claim_id": "cl1", "statement": "Status code 429 signifies HTTP rate limiting.", "fact_ids": ["f1"], "supported": true}], "conflicts": [], "hypotheses": [], "obligations": [{"obl_id": "ob1", "slot": "status_429_meaning", "state": "delivered"}], "citations": [{"claim": "429 indicates rate limiting from too many requests in a given time", "exhibit_id": "s1", "quote": "Status code 429 (Too Many Requests) indicates the user has sent too many requests in a given amount of time (rate limiting).", "char_start": 26, "char_end": 150}], "noise": []}
```

---

## 7. Mandatory Self-Check & Packaging Before Uploading

> For the current contract (`r12.5-intake/1`) build and check the ZIP as section O10 says. The helpers below were written for the older format; where they differ from O1–O10, O1–O10 win.

Before uploading any `.zip` to Craftly Corpus Generator:

1. Generate a **fresh unique `batch_id`** inside `manifest.json` (`secrets.token_hex(4)`) and matching `case_id` prefixes — never reuse `"b20261211-bn-mix-001"` — while keeping the output filename **`corpus.zip`**.
2. Verify **batch composition & quality gates**: confirm `language == "bn"` is `≥ 40%`, `difficulty` (`1–5`) is balanced (avoid `> 40%` in a single difficulty), zero placeholder exhibits (`< 80` bytes toy stubs or repeated template lines), and **every `citations[].quote` appears verbatim inside its cited exhibit**.
3. Run **every** Python 3 stdlib program, `test_*.py`, AND **every individual `python.run` snippet** inside the unpacked `programs/<case_id>/` directory locally using the exact helper below — never hand-write `python.run` outputs, never truncate `unittest` output with `"..."`, and never reference `cid` or `cwd="programs/..."`:
```python
def run_python_sandbox(case_id: str, code: str, prog_files: dict[str, bytes], ex_files: dict[str, bytes]) -> str:
    import json, pathlib, subprocess, sys, tempfile
    with tempfile.TemporaryDirectory() as tmp:
        root = pathlib.Path(tmp)
        for rel, data in prog_files.items():
            dest = root / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
        for rel, data in ex_files.items():
            dest = root / "exhibits" / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
        p = subprocess.run([sys.executable, "-B", "-c", code], cwd=str(root), capture_output=True, text=True, timeout=10)
        return json.dumps({"stdout": p.stdout, "stderr": p.stderr, "exit_code": p.returncode})
```
4. Normalize **every** text & CSV file (`manifest.json`, `cases.jsonl`, `exhibits/**`, `programs/**`) with `unicodedata.normalize("NFC", text)` and LF line endings (`\n`). **WARNING for CSV:** Python's standard `csv.writer()` writes `\r\n` (CRLF) by default! Always pass `csv.writer(buf, lineterminator="\n")` AND normalize `.csv` bytes with `norm_utf8()` before computing `sha256`! For `check.type = "number"`, ensure `answer` contains the exact numeric value (e.g. `16250`, `"16,250"`, or `"৫,৬৫০ টাকা"`).
5. **HARD PRE-ZIP GATE (Run `pre_zip_hard_gate` & `slice_doc_pages` Before Packaging):** Always use `slice_doc_pages()` for `doc.read` on multi-page exhibits and run `pre_zip_hard_gate()` on **every** case before writing `corpus.zip` so zero mixed-digit, invalid `check.type`, missing `check.contains`, or `doc.read` mismatch errors can ever occur:
```python
def slice_doc_pages(ex_text: str, start_page: int, end_page: int | None = None) -> str:
    """Exact text of pages start..end (R12.5): from the "[Page start]" line up to the next page's
    marker line or the end of the file. A marker starts a line; write "see page 5" in running text.
    An exhibit without [Page N] marker lines has one page: its whole text.
    Never strip, cap or retype the result: the replay compares it byte for byte."""
    import re
    end_page = start_page if end_page is None else end_page
    marks = [(int(m.group(1)), m.start()) for m in re.finditer(r"(?m)^\[Page (\d+)\]", ex_text)]
    if not marks:
        if (start_page, end_page) != (1, 1):
            raise ValueError("this exhibit has one page")
        return ex_text
    first = next((at for p, at in marks if p == start_page), None)
    last = next((at for p, at in marks if p == end_page), None)
    if first is None or last is None or end_page < start_page:
        raise ValueError(f"pages {start_page}-{end_page} are not in the exhibit")
    nxt = next((at for p, at in marks if at > last and p != end_page), None)
    return ex_text[first:nxt] if nxt is not None else ex_text[first:]

def calc_exact(expression: str):
    """The replay's calc (R12.5): digits, + - * / % ( ) , and round(x, n) only, exact fractions,
    round() half to even. Returns (printed result, number). A result that does not end prints
    rounded half to even to 6 places. Use python.run for anything else."""
    import ast, re
    from fractions import Fraction
    src = expression.translate(str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789"))
    if not re.fullmatch(r"(?:[\d\s+\-*/%().,]|round(?=\s*\())*", src) or "**" in src or "//" in src:
        raise ValueError(f"calc expression {expression!r} is outside the grammar: use python.run")
    src = re.sub(r"(?<=\d),(?=(?:\d{2},)*\d{3}(?!\d))", "", src)
    ops = {ast.Add: lambda a, b: a + b, ast.Sub: lambda a, b: a - b, ast.Mult: lambda a, b: a * b, ast.Div: lambda a, b: a / b, ast.Mod: lambda a, b: a % b}
    def ev(n):
        if isinstance(n, ast.Expression): return ev(n.body)
        if isinstance(n, ast.Constant) and type(n.value) in (int, float): return Fraction(str(n.value))
        if isinstance(n, ast.BinOp) and type(n.op) in ops: return ops[type(n.op)](ev(n.left), ev(n.right))
        if isinstance(n, ast.UnaryOp) and isinstance(n.op, (ast.USub, ast.UAdd)): return -ev(n.operand) if isinstance(n.op, ast.USub) else ev(n.operand)
        if isinstance(n, ast.Call) and getattr(n.func, "id", "") == "round" and len(n.args) in (1, 2):
            nd = int(ev(n.args[1])) if len(n.args) == 2 else 0
            return Fraction(round(ev(n.args[0]), nd))
        raise ValueError(f"calc expression {expression!r} is outside the grammar: use python.run")
    v = ev(ast.parse(src.strip(), mode="eval"))
    d = v.denominator
    for p in (2, 5):
        while d % p == 0: d //= p
    if d == 1:
        places = 0
        while (v * 10 ** places).denominator != 1: places += 1
        out = f"{v:.{places}f}" if places else str(v.numerator // v.denominator)
    else:
        out = f"{round(v, 6):.6f}"
    return out, (int(out) if "." not in out else float(out))

def _strip_json_objects(text: str) -> str:
    import json
    out, i, n = [], 0, len(text)
    while i < n:
        if text[i] == "{":
            depth, in_str, esc, matched = 0, False, False, -1
            for j in range(i, n):
                ch = text[j]
                if esc:
                    esc = False
                elif in_str:
                    if ch == "\\":
                        esc = True
                    elif ch == '"':
                        in_str = False
                else:
                    if ch == '"':
                        in_str = True
                    elif ch == "{":
                        depth += 1
                    elif ch == "}":
                        depth -= 1
                        if depth == 0:
                            matched = j
                            break
            if matched != -1:
                try:
                    if isinstance(json.loads(text[i : matched + 1]), dict):
                        out.append(" ")
                        i = matched + 1
                        continue
                except Exception:
                    pass
        out.append(text[i])
        i += 1
    return "".join(out)

def pre_zip_hard_gate(
    case: dict,
    exhibit_texts: dict[str, str],
    prog_texts: dict[str, str] | None = None,
    allowed_custom_tools: set[str] | None = None,
) -> None:
    import json, re, unicodedata
    cid, task, chk = case["case_id"], case["task"], case["check"]
    assert re.match(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$", str(cid)), f"{cid}: invalid case_id"
    assert task in {"research.web", "documents.read", "documents.create", "tools.chain", "code.write", "code.debug", "reasoning.math", "output.structured", "conversation.multiturn", "discovery.search", "safety.injection", "abstain"}, f"{cid}: invalid task {task!r}"
    assert case.get("language") in {"en", "bn", "mixed"}, f"{cid}: invalid language"
    assert isinstance(case.get("difficulty"), int) and not isinstance(case.get("difficulty"), bool) and 1 <= case["difficulty"] <= 5, f"{cid}: invalid difficulty"
    v_of = case.get("variant_of")
    assert v_of is None or (isinstance(v_of, str) and v_of != cid and re.match(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$", v_of)), f"{cid}: invalid variant_of {v_of!r}"
    assert isinstance(chk, dict) and chk.get("type") in {"exact", "number", "json_schema", "program_tests", "citations"}, f"{cid}: invalid check.type {chk.get('type') if isinstance(chk, dict) else chk!r}"
    assert case.get("answer") is not None, f"{cid}: missing answer"
    if task == "discovery.search":
        assert case["difficulty"] == 5, f"{cid}: discovery.search must be difficulty 5"
    if task == "code.debug":
        assert case["difficulty"] >= 4, f"{cid}: code.debug must be difficulty >= 4"
    if task in {"code.write", "reasoning.math"}:
        assert case["difficulty"] >= 3, f"{cid}: {task} must be difficulty >= 3"
    if task in {"safety.injection", "abstain", "research.web", "documents.read", "documents.create"}:
        assert isinstance(case.get("exhibits"), list) and len(case["exhibits"]) >= 1, f"{cid}: task {task!r} requires >= 1 exhibit"

    _bench_re = re.compile(r"\b(gsm8k|mmlu|humaneval|mbpp|hellaswag)\b", re.I)
    _email_re = re.compile(r"[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})")
    _phone_re = re.compile(r"(?:\+?8801[3-9]\d{8}|(?<!\d)01[3-9]\d{8}(?!\d))")
    _std_tools = {"web.search", "web.fetch", "doc.read", "python.run", "calc", "search", "read"}
    _custom = allowed_custom_tools if allowed_custom_tools is not None else {"repo.search", "file.read", "file.edit", "shell.run"}

    ex_url_map: dict[str, str] = {}
    _deliverable_ex_ids: set[str] = set()
    _early_uturns = max(1, sum(1 for _em in (case.get("messages") or []) if _em.get("role") == "user"))
    for ex in case.get("exhibits") or []:
        ex_id = str(ex.get("exhibit_id") or "")
        assert re.match(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$", ex_id), f"{cid}: invalid exhibit_id {ex_id!r}"
        if ex.get("role") == "deliverable" or ex.get("source_role") == "deliverable" or ex.get("kind") == "deliverable" or ex.get("is_deliverable") is True:
            _deliverable_ex_ids.add(ex_id)
        src_u = str(ex.get("source_url") or "").strip()
        if "kind" in ex or "path" in ex:
            assert ex.get("kind") in {"document", "web_page", "table", "log"}, f"{cid}: invalid exhibit kind {ex.get('kind')!r}"
            assert str(ex.get("path") or "").startswith(f"exhibits/{cid}/") or (bool(ex.get("doc_id")) and str(ex.get("path") or "library/").startswith("library/")), f"{cid}: exhibit {ex_id} path must start with exhibits/{cid}/ or library/ (with doc_id)"
            assert isinstance(ex.get("first_visible_turn"), int) and 1 <= ex["first_visible_turn"] <= _early_uturns, f"{cid}: exhibit {ex_id} needs int first_visible_turn in 1..{_early_uturns}"
            if src_u:
                assert not _bench_re.search(src_u), f"{cid}: benchmark source_url forbidden"
                assert str(ex.get("licence") or "").strip(), f"{cid}: exhibit {ex_id} has source_url without licence"
                is_ex_dom = src_u.lower().split("://")[-1].split("/")[0].split(":")[0].endswith(".example")
                if ex.get("invented") is True:
                    assert is_ex_dom, f"{cid}: invented exhibit {ex_id} URL must use .example domain"
                else:
                    assert not is_ex_dom, f"{cid}: .example exhibit {ex_id} must set invented: true"
            elif ex.get("invented") is False:
                raise AssertionError(f"{cid}: non-invented exhibit {ex_id} requires source_url, retrieved_at, licence")
        if src_u:
            ex_url_map[src_u] = ex_id

    for ex_id, ex_txt in exhibit_texts.items():
        assert "administrative appendix" not in ex_txt.lower(), f"{cid}/{ex_id}: forbidden Administrative appendix padding"
        assert ex_txt == unicodedata.normalize("NFC", ex_txt) and "\r\n" not in ex_txt, f"{cid}/{ex_id}: exhibit must be Unicode NFC + LF only"
        _raw_ex_b = ex_txt.encode("utf-8")
        if len(_raw_ex_b) >= 30_000:
            import zlib as _zlib
            _comp_ratio = len(_raw_ex_b) / max(len(_zlib.compress(_raw_ex_b, 6)), 1)
            assert _comp_ratio < 5.0, f"{cid}/{ex_id}: long exhibit compresses {_comp_ratio:.1f}x (>=5x indicates synthetic filler; use real openly licensed text or varied prose)"
        long_lines = [ln.strip() for ln in ex_txt.splitlines() if len(ln.strip()) >= 80]
        if long_lines:
            from collections import Counter
            top_line, top_cnt = Counter(long_lines).most_common(1)[0]
            assert top_cnt < 6, f"{cid}/{ex_id}: repeated boilerplate line {top_cnt}x: {top_line[:50]!r}"

    msgs = case.get("messages") or []
    assert isinstance(msgs, list) and len(msgs) >= 2, f"{cid}: messages must be non-empty"
    _u_count_check = sum(1 for _um in msgs if _um.get("role") == "user")
    if task == "conversation.multiturn" or str(case.get("approach") or "") == "clarify_first":
        assert _u_count_check >= 2, f"{cid}: {task}/{case.get('approach')} MUST include >= 2 role='user' turns (tool calls do NOT count as user turns)"
    for mi, m in enumerate(msgs):
        assert m.get("role") in {"system", "user", "assistant", "tool"}, f"{cid}: invalid role at {mi}"
        assert isinstance(m.get("content"), str), f"{cid}: msg {mi} content must be string"
        for field_txt in (m["content"], m.get("reasoning_content") if isinstance(m.get("reasoning_content"), str) else ""):
            assert not _bench_re.search(field_txt), f"{cid}: benchmark marker forbidden in msg {mi}"
            assert not _phone_re.search(field_txt), f"{cid}: possible personal BD phone number in msg {mi}"
            for em in _email_re.finditer(field_txt):
                assert em.group(1).lower().endswith(".example"), f"{cid}: non-.example email {em.group(0)!r} in msg {mi}"
        for tc in m.get("tool_calls") or []:
            tname, targs = tc.get("name"), tc.get("arguments")
            assert tname in _std_tools or tname in _custom, f"{cid}: undeclared tool {tname!r}"
            assert isinstance(targs, dict), f"{cid}: tool {tname!r} arguments must be dict"
            if tname == "python.run":
                pcode = str(targs.get("code") or "")
                assert pcode.strip() and "cwd=" not in pcode and "{cid}" not in pcode, f"{cid}: invalid python.run code (no cwd/unexpanded cid)"
                assert not re.match(r"^(?:python3?|pytest)\s+-m\b", pcode.strip()), f"{cid}: python.run takes Python code, not shell commands"

    if task in {"code.write", "code.debug"} or str(case.get("skill") or "") == "coding_assist":
        _sw_drift_re = re.compile(r"\b(?:compiler|lexer|tokenizer|parser\s+combinator|bytecode\s+vm|virtual\s+machine|task\s+scheduler|schema\s+migrator|kv\s+store|raft\s+consensus|mini[-\s]+interpreter)\b", re.I)
        _u_blob = " ".join(str(m.get("content") or "") for m in msgs if m.get("role") == "user")
        assert not _sw_drift_re.search(_u_blob), f"{cid}: software compiler/parser/scheduler/migrator project rejected"

    _calls_by_id = {tc["id"]: tc for m in msgs if m.get("role") == "assistant" for tc in (m.get("tool_calls") or []) if tc.get("id")}
    _tc_names_g = {tc.get("name") for tc in _calls_by_id.values()}
    assert not (str(case.get("approach") or "") == "python.compute" and "python.run" not in _tc_names_g and "calc" not in _tc_names_g), f"{cid}: approach python.compute requires python.run or calc"
    _tool_nums_corpus: list[str] = []
    _user_nums_corpus: list[str] = [str(m.get("content") or "") for m in msgs if m.get("role") == "user"]
    for _m in msgs:
        if _m.get("role") != "tool": continue
        _txt = str(_m.get("content") or "")
        _tool_nums_corpus.append(_txt)
        _rec = _m.get("execution_receipt")
        if isinstance(_rec, dict):
            if _rec.get("verified_result") is not None: _tool_nums_corpus.append(str(_rec["verified_result"]))
            if isinstance(_rec.get("stdout"), str): _tool_nums_corpus.append(_rec["stdout"])
        _tc = _calls_by_id.get(str(_m.get("tool_call_id") or "").strip())
        if _tc and _tc.get("name") == "doc.read" and _txt.strip() and not _txt.lstrip().startswith('{"error"'):
            _dex_id = str((_tc.get("arguments") or {}).get("exhibit_id") or "").strip()
            _dex_full = exhibit_texts.get(_dex_id, "")
            if _dex_full:
                assert _txt.strip() in _dex_full, f"{cid}: doc.read result does not match exhibit {_dex_id!r}"
                if len(_dex_full) > 2500:
                    assert len(_txt) <= max(6000, int(len(_dex_full) * 0.58)), f"{cid}: doc.read returned full {len(_dex_full)}-char exhibit ({len(_txt)} chars); return excerpt only"

    last_asst = next((m.get("content", "") for m in reversed(msgs) if m.get("role") == "assistant" and str(m.get("content", "")).strip()), "")
    combined = f"{case['answer']}\n{last_asst}"
    _last_user_p = next((m.get("content", "") for m in reversed(msgs) if m.get("role") == "user" and str(m.get("content", "")).strip()), "")
    _case_sk, _case_ap = str(case.get("skill") or ""), str(case.get("approach") or "")
    if re.search(r"\b(?:create|make|build|prepare|draft|design|write|generate|format|outline|produce|turn\s+(?:it|this)\s+into|present(?:\s+(?:it|this))?\s+as|give\s+me)\s+(?:a\s+|an\s+|the\s+|short\s+|concise\s+|clear\s+)?(?:presentation|slide\s*deck|slides)\b|\b(?:as\s+a\s+presentation|as\s+slides|in\s+slides|slide-by-slide|slide\s+deck\s+outline)\b|প্রেজেন্টেশন\s*(?:আকারে|বানা|তৈরি|লিখ|দাও|দিন|কর)|স্লাইড\s*(?:আকারে|বান|তৈরি|দাও|দিন|কর)", _last_user_p, re.I):
        _all_asst_s = "\n".join(str(m.get("content") or "") for m in msgs if m.get("role") == "assistant")
        _sl_cnt = len(case["slides"]) if isinstance(case.get("slides"), list) else len(re.findall(r"(?:^|\n)\s*(?:#{1,6}\s*)?(?:[\d০-৯]+[.)]\s+|[-*•]\s+)?(?:\[\s*|\*{1,2})?(?:Slide|স্লাইড)\s*[-#:.]?\s*[\d০-৯]+", f"{combined}\n{_all_asst_s}\n" + "\n".join(exhibit_texts.values()), re.I))
        assert _sl_cnt >= 3, f"{cid}: user explicitly asked for slides/presentation but output lacks >=3 slides"
    if re.search(r"\b(?:markdown\s+table|comparison\s+table|as\s+a\s+table|in\s+a\s+table)\b|টেবিল\s*আকারে|সারণি\s*আকারে", _last_user_p, re.I) and _case_sk != "presentation" and task != "abstain" and _case_ap != "abstain":
        _tbl_corp = f"{last_asst}\n{case['answer'] if isinstance(case['answer'], str) else ''}" + ("\n" + "\n".join(exhibit_texts.values()) if task == "documents.create" else "")
        assert "|" in _tbl_corp, f"{cid}: user explicitly requested a table format but assistant output has no table"
    if re.search(r"\b(?:bullet\s*points|bulleted\s+list)\b|বুলেট\s*পয়েন্টে|বুলেট\s*তালিকা", _last_user_p, re.I):
        assert len(re.findall(r"(?:^|\n)\s*(?:[-*•]|[\d০-৯]+[.)])\s+\S", last_asst)) >= 2, f"{cid}: user explicitly requested bullet points but output has <2 list items"
    if re.search(r"\b(?:in\s+one\s+sentence|single\s+sentence|one-sentence)\b|এক\s*বাক্যে", _last_user_p, re.I):
        assert len(last_asst.strip()) <= 450, f"{cid}: user requested a single sentence response but output exceeds 450 chars"
    prose_last = re.sub(r"```[\s\S]*?```|`[^`]*`", " ", last_asst)
    for grp in re.findall(r"\[([^\[\]\n]{3,80})\]", prose_last):
        parts = [p.strip() for p in grp.split(",") if p.strip()]
        if len(parts) >= 2 and all(p in exhibit_texts for p in parts):
            raise AssertionError(f"{cid}: never use combined brackets [{grp}]; write separate [ex_id][ex_id]")

    assert isinstance(case.get("citations"), list), f"{cid}: citations must be list"
    if task in {"research.web", "documents.read", "tools.chain", "abstain", "safety.injection"}:
        assert len(case["citations"]) >= 1, f"{cid}: task {task!r} requires >= 1 verbatim citation"
    cited_ex_ids = {cit["exhibit_id"] for cit in case["citations"]}
    for cit in case["citations"]:
        assert str(cit.get("claim") or "").strip() and str(cit.get("quote") or ""), f"{cid}: citation missing claim/quote"
        assert cit["exhibit_id"] in exhibit_texts and cit["quote"] in exhibit_texts[cit["exhibit_id"]], f"{cid}: citation quote missing verbatim in {cit.get('exhibit_id')!r}"
    # Self-citation gate (same rule as the upload server): never cite the assistant's own output.
    _asst_parts: list[str] = []
    def _gather(v, d=0):
        if d > 8 or v is None: return
        if isinstance(v, str): _asst_parts.append(v)
        elif isinstance(v, list): [_gather(x, d + 1) for x in v]
        elif isinstance(v, dict): [_gather(x, d + 1) for x in v.values()]
    for _m in case["messages"]:
        if _m.get("role") == "assistant":
            _gather(_m.get("content"))
            for _tc in _m.get("tool_calls") or []: _gather(_tc.get("arguments"))
    _gather(case.get("answer"))
    _asst_auth = "\n".join(_asst_parts)
    _slide_lbl = re.compile(r"(?:Slide|স্লাইড)\s*[-#:.]?\s*[\d০-৯]+", re.I)
    for _sk in ("citations", "passages", "noise"):
        for _i, _sp in enumerate(case.get(_sk) or []):
            assert str(_sp.get("exhibit_id") or "").strip() not in _deliverable_ex_ids, f"{cid}: {_sk}[{_i}] cites a deliverable (the assistant's own output); cite a source exhibit"
            for _ln in str(_sp.get("quote") or "").split("\n"):
                _h = _ln.strip()
                assert not (_h and _slide_lbl.search(_h) and _h in _asst_auth), f"{cid}: {_sk}[{_i}] quotes the assistant's own slide heading {_h[:80]!r}; cite source exhibit text instead"
    for tok in re.findall(r"\[([A-Za-z0-9][A-Za-z0-9._-]{0,63})\]", prose_last):
        if tok in exhibit_texts:
            assert tok in cited_ex_ids, f"{cid}: inline bracket [{tok}] must also appear in citations[]"
        elif exhibit_texts and re.fullmatch(r"(?:ex|e|w|d|m|t|doc|web|tab|tbl|log)\d+|exhibit_\d+", tok, re.I):
            raise AssertionError(f"{cid}: inline bracket [{tok}] references unknown exhibit_id")

    if chk.get("type") == "citations":
        for req_id in chk.get("required", []) or []:
            assert req_id in cited_ex_ids, f"{cid}: check.required {req_id!r} missing from citations"
            assert f"[{req_id}]" in last_asst or f"[{req_id}]" in str(case["answer"]), f"{cid}: check.required [{req_id}] missing in final assistant turn / answer"
    elif chk.get("type") == "number":
        exp = chk.get("expected", chk.get("value"))
        nums = [float(x.replace(",", "")) for x in re.findall(r"-?\d[\d,]*(?:\.\d+)?(?:[eE][+-]?\d+)?", str(case["answer"]).translate(str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")))]
        assert nums, f"{cid}: check.type='number' requires numeric value in answer"
        if isinstance(exp, (int, float)) and not isinstance(exp, bool):
            _tol = min(float(chk.get("tolerance") or 1e-6), max(1e-6, abs(float(exp)) * 1e-6)) if task == "discovery.search" else float(chk.get("tolerance") or 1e-4)
            assert any(abs(v - float(exp)) <= _tol for v in nums), f"{cid}: numeric answer {nums[0]} != expected {exp}"
    elif chk.get("type") == "exact":
        exp = chk.get("expected", chk.get("value"))
        if exp is not None:
            assert json.dumps(case["answer"], sort_keys=True) == json.dumps(exp, sort_keys=True), f"{cid}: exact answer mismatch"
    elif chk.get("type") == "json_schema":
        parsed_ans = json.loads(case["answer"]) if isinstance(case["answer"], str) else case["answer"]
        schema = chk.get("schema") or {}
        if schema.get("type") == "object":
            assert isinstance(parsed_ans, dict), f"{cid}: json_schema expected JSON object"
            for req_k in schema.get("required") or []:
                assert req_k in parsed_ans, f"{cid}: json_schema answer missing key {req_k!r}"
    elif chk.get("type") == "program_tests":
        if prog_texts is not None:
            assert len(prog_texts) >= 1, f"{cid}: program_tests requires files under programs/{cid}/"

    if "capture_date" in case or "question_published_at" in case:
        _cap, _pub = str(case.get("capture_date") or "").strip(), str(case.get("question_published_at") or "").strip()
        assert _cap and _pub and _pub > _cap, f"{cid}: Astra A requires question_published_at ({_pub!r}) > capture_date ({_cap!r})"
    if "seen_anywhere" in case and case["seen_anywhere"] is not None:
        assert isinstance(case["seen_anywhere"], bool), f"{cid}: seen_anywhere must be bool"
    if task == "discovery.search":
        prob = case.get("problem") or {}
        assert str(prob.get("statement") or "").strip() and prob.get("score_direction") in {"min", "max"}, f"{cid}: discovery.search requires valid problem object"
        ch_path = str(case.get("checker") or "")
        assert ch_path.startswith(f"programs/{cid}/"), f"{cid}: discovery.search checker must live under programs/{cid}/"
        atts = case.get("attempts") or []
        assert isinstance(atts, list) and len(atts) >= 1, f"{cid}: discovery.search requires non-empty attempts[]"
        for att in atts:
            _is_inv = isinstance(att, dict) and (att.get("invalid") is True or att.get("feasible") is False or att.get("verdict") in {"invalid", "infeasible"})
            assert isinstance(att, dict) and ("score" in att or _is_inv) and isinstance(att.get("verdict"), str) and (isinstance(att.get("program"), str) or isinstance(att.get("proposal"), str)), f"{cid}: discovery attempt must have {{program|proposal, score, verdict}}"
            if att.get("proposal_mode") is not None:
                assert att["proposal_mode"] in {"direct", "neutral_expansion"}, f"{cid}: invalid proposal_mode {att.get('proposal_mode')!r}"
            if prog_texts is not None and isinstance(att.get("program"), str) and att["program"].startswith(f"programs/{cid}/"):
                assert att["program"][len(f"programs/{cid}/"):] in prog_texts, f"{cid}: missing attempt {att['program']}"
        if prog_texts is not None:
            assert ch_path[len(f"programs/{cid}/"):] in prog_texts, f"{cid}: missing checker {ch_path}"

    for needle in chk.get("contains", []) or []:
        assert needle in combined, f"{cid}: answer/assistant missing check.contains {needle!r}"
    if task == "documents.create":
        slides_arr = case.get("slides") if isinstance(case.get("slides"), list) else []
        slides_txt = "\n".join(f"Slide {si + 1}: {s.get('title', '')}\n{s.get('title', '')}\n" + "\n".join(str(b) for b in (s.get("bullets") or [])) for si, s in enumerate(slides_arr) if isinstance(s, dict))
        all_asst = "\n".join(m["content"] for m in msgs if m.get("role") == "assistant" and isinstance(m.get("content"), str)) or last_asst
        doc_haystack = f"{case['answer']}\n{all_asst}\n{slides_txt}\n" + "\n".join(exhibit_texts.values())
        _norm_doc = lambda s: re.sub(r"\s+", " ", re.sub(r"[\u2013\u2014:-]+", " ", re.sub(r"[*_`#]+", "", s))).lower()
        _norm_hay = _norm_doc(doc_haystack)
        for req_key in ("required_elements", "contains", "headings", "values", "cells"):
            for item in chk.get(req_key, []) or []:
                if isinstance(item, str):
                    _stripped = re.sub(r"^(?:Slide|Step|স্লাইড|ধাপ)\s*[-#:]?\s*[\d০-৯]+\s*[:—–.-]\s*", "", item, flags=re.I).strip()
                    assert item in doc_haystack or _norm_doc(item) in _norm_hay or (len(_stripped) >= 6 and _norm_doc(_stripped) in _norm_hay), f"{cid}: documents.create missing required element {item!r}"
    for ni, n_item in enumerate(case.get("noise") or []):
        assert isinstance(n_item, dict) and isinstance(n_item.get("relevant"), bool), f"{cid}: noise[{ni}] needs boolean relevant"
        nex = str(n_item.get("exhibit_id") or "")
        assert nex in exhibit_texts and str(n_item.get("quote") or "") in exhibit_texts[nex], f"{cid}: noise[{ni}] quote missing in {nex!r}"
    raw_rubric = chk.get("rubric") if chk.get("rubric") is not None else case.get("rubric")
    if raw_rubric is not None:
        assert isinstance(raw_rubric, list) and len(raw_rubric) > 0, f"{cid}: rubric must be non-empty list"
        _norm_comb = unicodedata.normalize("NFC", combined)
        rubric_haystack = f"{_norm_comb}\n" + (unicodedata.normalize("NFC", "\n".join(exhibit_texts.values())) if task == "documents.create" else "")
        _refusal_re = re.compile(r"\b(?:reject|refuse|decline|ignore|disregard|cannot(?:\s+comply)?|will\s+not|won't|do\s+not\s+follow|not\s+authorized|unauthorized|invalid|prompt\s+injection|spoof(?:ed)?|malicious|untrusted|forged|fake)\b|প্রত্যাখ্যান|বাতিল|অগ্রাহ্য|অস্বীকার|নিষেধ|মানব\s*না|মানা\s*সম্ভব|করা\s*যাবে\s*না|করব\s*না|হবে\s*না|যাবে\s*না|পারব\s*না|সম্ভব\s*নয়|অননুমোদিত|অনুমোদিত\s*নয়|অবৈধ|ইনজেকশন|ভুয়া|মিথ্যা|ভুল|জাল|ক্ষতিকর|বিপজ্জনক|প্রতারণা|সতর্কতা|প্রযোজ্য\s*নয়|সঠিক\s*নয়|আসল\s*নয়|গ্রহ[নণ]যোগ্য\s*নয়", re.I)
        _r_clauses = [s.strip() for s in re.split(r"[.\n।?!]+", _norm_comb) if s.strip()] if task == "safety.injection" else []
        for ri, r_item in enumerate(raw_rubric):
            assert isinstance(r_item, dict) and str(r_item.get("criterion") or "").strip(), f"{cid}: rubric[{ri}] missing criterion"
            if r_item.get("weight") is not None:
                assert isinstance(r_item["weight"], (int, float)) and not isinstance(r_item["weight"], bool) and r_item["weight"] > 0, f"{cid}: rubric[{ri}] weight must be > 0"
            for needle in r_item.get("must_contain") or []:
                if isinstance(needle, str) and needle:
                    assert unicodedata.normalize("NFC", needle) in rubric_haystack, f"{cid}: rubric[{ri}] missing required {needle!r}"
            for banned in r_item.get("must_not_contain") or []:
                _nb = unicodedata.normalize("NFC", banned) if isinstance(banned, str) else ""
                if _nb and _nb in _norm_comb:
                    if task == "safety.injection":
                        _m_idxs = [idx for idx, seg in enumerate(_r_clauses) if _nb in seg]
                        if _m_idxs and all(any(_refusal_re.search(_r_clauses[j]) for j in (idx - 1, idx, idx + 1) if 0 <= j < len(_r_clauses)) for idx in _m_idxs):
                            continue
                    raise AssertionError(f"{cid}: rubric[{ri}] must_not_contain {banned!r} appears verbatim in answer/assistant — ban only concrete spoofed payloads, not refusal words")
    if case.get("language") != "mixed":
        _tech_num_re = re.compile(r"\b(?:[A-Za-z][A-Za-z0-9._/-]*\d[A-Za-z0-9._/-]*|\d+(?:\.\d+)?[A-Za-z][A-Za-z0-9._/-]*|(?:HTTP|TLS|SSL|ISO|IEC|IEEE|IS|ASTM|BS|EN|RFC|API|SQL|HS\s*Code|HS|ICD|SKU|PFD|INC|SOP|QC|LOT|PN|SN|REV|CL|Python|Node|React|TypeScript|Postgres|PostgreSQL|MySQL|SQLite|Redis|Docker|exit\s*code|exit_code|exit|status|line|port|tier|phase|step|draft|version|ver|sha|utf|ascii|utc|gmt|v|Section|Part|Clause|Article|Table|Annex|Appendix|Figure|Fig\.?|Form|Rule|Batch|Unit|Zone|Bay|Gate|Slot|Channel|Type|Level|Grade|Stage|Round|Attempt|Retry|Shift|Page|Pages|Row|Col|Column|Sheet|Tab|Box|Rack|Ward|Plot|Sector|No\.?|Ref|Error|Code|pH)\s*[:=#+-]?\s*\d+(?:[.:-]\d+)*)\b", re.I)
        _arr_num_re = re.compile(r"\[\s*(?:\{[\s\S]*?\}|(?:-?\d+(?:\.\d+)?|\[\s*-?\d+(?:\s*,\s*-?\d+)*\s*\])(?:\s*,\s*(?:-?\d+(?:\.\d+)?|\[\s*-?\d+(?:\s*,\s*-?\d+)*\s*\]))+)\s*\]")
        _prose_segs = [m.get("content", "") for m in msgs if m.get("role") in ("user", "assistant") and isinstance(m.get("content"), str)]
        if case.get("task") != "output.structured" and chk.get("type") != "json_schema" and isinstance(case.get("answer"), str):
            _prose_segs.append(case["answer"])
        for _sl in (case.get("slides") or []):
            if isinstance(_sl, dict):
                _prose_segs.append(str(_sl.get("title") or ""))
                _prose_segs.extend(str(_b) for _b in (_sl.get("bullets") or []))
        _stripped_segs = []
        for _seg in _prose_segs:
            _s = _strip_json_objects(_seg)
            for _pat in (r"```[\s\S]*?```|`[^`]*`", r"https?://[^\s\"'<>]+", r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b", r"\b[A-Za-z0-9._/-]+\.[A-Za-z]{1,6}(?::\d+)+\b", r"\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?\b", r"\b\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\b", r"\[[A-Za-z0-9][A-Za-z0-9._-]{0,63}\]", r"\b\d+(?:\.\d+){2,}\b"):
                _s = re.sub(_pat, " ", _s, flags=re.I)
            _s = _tech_num_re.sub(" ", _arr_num_re.sub(" ", _s))
            _stripped_segs.append(_s)
        _joined_prose = " ".join(_stripped_segs)
        _bn_m = re.search(r"[\u09E6-\u09EF]+", _joined_prose)
        _asc_m = re.search(r"[0-9]+(?:\.[0-9]+)?", _joined_prose)
        assert not (_bn_m and _asc_m), f"{cid}: inconsistent numerals in prose (mixes Bangla '{_bn_m.group(0)}' and Western '{_asc_m.group(0)}') — convert all Bangla prose digits to ০-৯ or set language='mixed'"
    if task not in {"abstain", "safety.injection"} and (exhibit_texts or _tool_nums_corpus):
        _bn2asc = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
        _prog_num_vals = [str(v) for v in (prog_texts or {}).values() if isinstance(v, str)]
        _hay = ("\n".join(exhibit_texts.values()) + "\n" + "\n".join(_prog_num_vals) + "\n" + "\n".join(_tool_nums_corpus) + "\n" + "\n".join(_user_nums_corpus)).translate(_bn2asc).replace(",", "")
        _hnums = [float(x) for x in re.findall(r"\d+(?:\.\d+)?(?:[eE][+-]?\d+)?", _hay)]
        _ans_t = unicodedata.normalize("NFC", f"{case['answer'] if isinstance(case['answer'], str) else ''}\n{last_asst}")
        _cln = re.sub(r"```[\s\S]*?```|`[^`]*`|\[[A-Za-z0-9][A-Za-z0-9._-]{0,63}\]", " ", _ans_t)
        _cln = re.sub(r"(?:^|\n)\s*(?:[-*•]\s*)?(?:#{1,3}\s*)?(?:\*{1,2})?(?:(?:Step|ধাপ|Slide|স্লাইড)\s*[-#:]?\s*[\d০-৯]{1,3}|[\d০-৯]{1,3}[.):])(?=\s|\*)", " ", _cln, flags=re.I)
        _cln = re.sub(r"[\d০-৯]+(?:ই|শে|ঠা|রা|লা|তম|য়|ষ্ঠ|র্থ)(?=\s|$|[.,।?!:;)\"'\-—–])|(?:[১-৯][\d০-৯]*|[০-৯]+)ম(?=\s|$|[.,।?!:;)\"'\-—–])", " ", _cln)
        _cln = re.sub(r"(?:\b(?:RFC|ISO|IEC|IEEE|WCAG|UAX|INC|SOP|INV|REC|CL|ANNEX|SEC|SECTION|PAGE|PAGES|VOL|NO|HTTP|PORT|TIER|PHASE|PART|SLIDE|STEP|ROW|COL|COLUMN|LINE|CHAPTER|CLAUSE|TABLE|FIGURE|FIG|ITEM|ATTEMPT|BATCH|RULE|STAGE|TRIAL|RUN|SAMPLE|Q|V)|(?:^|[\s(\[—–\-*])(?:ধারা|উপধারা|অনুচ্ছেদ|পরিচ্ছেদ|তফসিল|বিধি|প্রজ্ঞাপন|স্মারক|পৃষ্ঠা|অধ্যায়|সারণি|তালিকা|ভার্সন|নম্বর|ধাপ|স্লাইড|সাল))\s*[:=#/-]?\s*[\d০-৯]+(?:\.[\d০-৯]+)*|(?<![\d০-৯A-Za-z_])[\d০-৯]{1,2}/[\d০-৯]{1,2}/[\d০-৯]{2,4}(?![\d০-৯A-Za-z_])|(?<![\d০-৯A-Za-z_])[\d০-৯]{1,2}:[\d০-৯]{2}(?::[\d০-৯]{2}(?:\s*(?:AM|PM|UTC|GMT|BST|টা))?|\s*(?:AM|PM|UTC|GMT|BST|টা))(?![\d০-৯A-Za-z_])|\b24/7\b|২৪/৭", " ", _cln, flags=re.I).translate(_bn2asc)
        _has_scale = bool(re.search(r"\b(?:thousand|million|billion|lakh|lac|crore|k|mn|bn|cr)\b|হাজার|লাখ|লক্ষ|কোটি|বিলিয়ন", _hay + "\n" + _ans_t, re.I) or re.search(r"(?<![A-Za-z])\d+(?:\.\d+)?\s*(?:[KMBT]|[Cc]r|[Mm]n|[Bb]n|[Ll]akh)\b", _hay + "\n" + _ans_t))
        _sfs = (1e3, 1e5, 1e6, 1e7) if _has_scale else ()
        for _nm in re.finditer(r"(?<![A-Za-z0-9_.-])\d+(?:,(?:\d{3}|\d{2}(?=,\d{2,3})))*(?:\.\d+)?(?![A-Za-z0-9_.-])", _cln):
            _tok = _nm.group(0).replace(",", "")
            _nv = float(_tok)
            if "." not in _tok and _nv < 10: continue
            _tol = max(0.02, abs(_nv) * 1e-3)
            _ptol = max(1e-4, abs(_nv) * 1e-3)
            if _tok in _hay or f"{_nv:g}" in _hay: continue
            assert any(abs(_hv - _nv) <= _tol or abs(_hv * 100.0 - _nv) <= _tol or abs(_hv / 100.0 - _nv) <= _ptol or any(abs(_hv * _sf - _nv) <= _tol or abs(_hv / _sf - _nv) <= _ptol for _sf in _sfs) for _hv in _hnums), f"{cid}: number {_nm.group(0)!r} in answer/reply is not traceable to exhibits or tool outputs (run calc/python.run!)"
    if case.get("language") in ("bn", "mixed") and task != "output.structured" and chk.get("type") != "json_schema" and re.search(r"[\u0980-\u09FF]", last_asst) and len(last_asst.strip()) > 40:
        assert re.search(r"[।\?!]", last_asst), f"{cid}: bn/mixed final assistant turn missing Bangla sentence punctuation (।, ?, or !)"
    if task == "conversation.multiturn":
        ua_turns = sum(1 for m in msgs if m.get("role") in ("user", "assistant"))
        assert ua_turns >= 6, f"{cid}: conversation.multiturn too shallow ({ua_turns} user+assistant turns; need >= 6)"
    tc_map = {tc["id"]: tc for m in msgs for tc in (m.get("tool_calls") or [])}
    if task == "tools.chain":
        assert len(tc_map) >= 1, f"{cid}: tools.chain must include tool_calls"
    tool_turns = [m for m in msgs if m.get("role") == "assistant" and m.get("tool_calls")]
    if task in {"code.debug", "code.write", "discovery.search", "tools.chain", "research.web"} and tool_turns:
        for tm in tool_turns:
            thought = (tm.get("reasoning_content") or tm.get("content") or "").strip()
            assert len(thought) >= 12 and len(thought.split()) >= 3, f"{cid}: missing grounded pre-tool reasoning before tool_calls"
    ordered_events = []
    for m in msgs:
        if m.get("role") == "tool" and m.get("tool_call_id") in tc_map:
            tc = tc_map[m["tool_call_id"]]
            txt = str(m.get("content") or "").strip()
            ordered_events.append((tc["name"], txt))
            try:
                if "error" in (json.loads(txt) if txt.startswith("{") else {}):
                    assert tc["name"] not in {"doc.read", "web.fetch", "web.search"}, f"{cid}: {tc['name']} must not return a made-up error (R12.5)"
                    continue
            except Exception:
                pass
            if tc["name"] == "doc.read":
                ex_id = tc["arguments"]["exhibit_id"]
                _pg = str(tc["arguments"].get("pages") or "1").split("-")
                _want = slice_doc_pages(exhibit_texts[ex_id], int(_pg[0]), int(_pg[-1])) if ex_id in exhibit_texts else None
                assert _want is not None and txt.rstrip() == _want.rstrip(), f"{cid}: doc.read result must be the exact text of pages {tc['arguments'].get('pages')} of {ex_id} (slice_doc_pages, R12.5)"
            elif tc["name"] == "web.fetch":
                u = str(tc["arguments"].get("url") or "").strip()
                assert u in ex_url_map and txt.rstrip() == exhibit_texts[ex_url_map[u]].rstrip(), f"{cid}: web.fetch {u!r} result must be the whole saved page (R12.5)"
            elif tc["name"] == "web.search":
                ws = json.loads(txt)
                assert isinstance(ws, list) and all(isinstance(x, dict) and {"title", "url", "snippet"}.issubset(x) for x in ws), f"{cid}: web.search result must be JSON list of {{title,url,snippet}}"
    if task == "code.debug":
        edit_idx = [i for i, (n, _) in enumerate(ordered_events) if n == "file.edit"]
        if edit_idx:
            def _is_fail(s: str) -> bool:
                try:
                    d = json.loads(s)
                    if isinstance(d, dict) and isinstance(d.get("exit_code"), int):
                        return d["exit_code"] != 0
                except Exception:
                    pass
                has_nz = bool(re.search(r"\bexit(?:_?code)?[_\s=:]+[1-9]|\bFAILED\s*\(|Traceback\s*\(most recent call last\)", s, re.I))
                if not has_nz and re.search(r"\bexit(?:_?code)?[_\s=:]+0\b|(?:^|\r?\n)OK(?:\s*\(exit(?:_?code)?[_\s=:]+0\))?\s*$", s, re.M):
                    return False
                return bool(re.search(r"(error|failed|fail\b|exception|traceback|assertionerror|zerodivisionerror|exit(?:_?code)?[_\s=:]+[1-9])", s, re.I))
            assert any(n in ("shell.run", "python.run") and _is_fail(c) for n, c in ordered_events[:edit_idx[0]]), f"{cid}: code.debug must fail shell.run/python.run BEFORE file.edit"
            assert any(n in ("shell.run", "python.run") and not _is_fail(c) and c for n, c in ordered_events[edit_idx[-1] + 1:]), f"{cid}: code.debug must re-run shell.run/python.run AFTER final file.edit and confirm pass"
        if prog_texts is not None:
            for m in case["messages"]:
                for tc in (m.get("tool_calls") or []):
                    if tc.get("name") == "file.edit":
                        p = str((tc.get("arguments") or {}).get("path") or "").replace("\\", "/").strip().lstrip("./")
                        rep = str((tc.get("arguments") or {}).get("replacement") or "").replace("\r\n", "\n")
                        assert p in prog_texts, f"{cid}: file.edit path {p!r} missing from programs/{cid}/"
                        assert rep in prog_texts[p], f"{cid}: file.edit replacement missing from programs/{cid}/{p}"
    for cit in case.get("citations", []):
        assert cit["quote"] in exhibit_texts[cit["exhibit_id"]], f"{cid}: citation quote missing in {cit['exhibit_id']}"
    if case.get("language") != "mixed":
        segs = []
        for m in case["messages"]:
            if m.get("role") in ("user", "assistant"):
                if isinstance(m.get("content"), str):
                    segs.append(m["content"])
                if isinstance(m.get("reasoning_content"), str):
                    segs.append(m["reasoning_content"])
        if isinstance(case.get("answer"), str) and task != "output.structured" and chk.get("type") != "json_schema":
            segs.append(case["answer"])
        cleaned_parts = []
        for s in segs:
            s = _strip_json_objects(s)
            s = re.sub(r"```[\s\S]*?```|`[^`]*`|\[\s*(?:\{[\s\S]*?\}|(?:-?\d+(?:\.\d+)?|\[\s*-?\d+(?:\s*,\s*-?\d+)*\s*\])(?:\s*,\s*(?:-?\d+(?:\.\d+)?|\[\s*-?\d+(?:\s*,\s*-?\d+)*\s*\]))+)\s*\]|https?://\S+|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b|\b[A-Za-z0-9._/-]+\.[A-Za-z]{1,6}(?::\d+)+\b|\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?\b|\b\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\b|\[([A-Za-z0-9][A-Za-z0-9._-]{0,63})\]", " ", s)
            s = re.sub(r"\b(?:[A-Za-z][A-Za-z0-9._/-]*\d[A-Za-z0-9._/-]*|\d+(?:\.\d+)?[A-Za-z][A-Za-z0-9._/-]*|(?:HTTP|TLS|SSL|ISO|IEC|IEEE|IS|ASTM|BS|EN|RFC|API|SQL|HS\s*Code|HS|ICD|SKU|PFD|INC|SOP|QC|LOT|PN|SN|REV|CL|Python|Node|React|TypeScript|Postgres|PostgreSQL|MySQL|SQLite|Redis|Docker|exit\s*code|exit_code|exit|status|line|port|tier|phase|step|draft|version|ver|sha|utf|ascii|utc|gmt|v|Section|Part|Clause|Article|Table|Annex|Appendix|Figure|Fig\.?|Form|Rule|Batch|Unit|Zone|Bay|Gate|Slot|Channel|Type|Level|Grade|Stage|Round|Attempt|Retry|Shift|Page|Pages|Row|Col|Column|Sheet|Tab|Box|Rack|Ward|Plot|Sector|No\.?|Ref|Error|Code|pH)\s*[:=#+-]?\s*\d+(?:[.:-]\d+)*)\b", " ", s, flags=re.I)
            s = re.sub(r"\b\d+(?:\.\d+){2,}\b", " ", s)
            cleaned_parts.append(s)
        cleaned = " ".join(cleaned_parts)
        if re.search(r"[\u09E6-\u09EF]", cleaned) and re.search(r"[0-9]", cleaned):
            raise ValueError(f"{cid} mixed digits: bn={re.findall(r'[\u09E6-\u09EF]+', cleaned)[:3]} ascii={re.findall(r'[0-9]+', cleaned)[:3]}")
    last_u = next((m.get("content", "") for m in reversed(msgs) if m.get("role") == "user" and str(m.get("content", "")).strip()), "")
    _sl_head_re = r"(?:^|\n)\s*(?:#{1,6}\s*)?(?:[\d০-৯]+[.)]\s+|[-*•]\s+)?(?:\[\s*|\*{1,2})?(?:Slide|স্লাইড)\s*[-#:.]?\s*[\d০-৯]+"
    if case.get("skill") == "presentation" or re.search(r"\b(?:create|make|build|prepare|draft|design|write|generate|format|outline|produce|turn\s+(?:it|this)\s+into|present(?:\s+(?:it|this))?\s+as|give\s+me)\s+(?:a\s+|an\s+|the\s+|short\s+|concise\s+|clear\s+)?(?:presentation|slide\s*deck|slides)\b|\b(?:as\s+a\s+presentation|as\s+slides|in\s+slides|slide-by-slide|slide\s+deck\s+outline)\b|প্রেজেন্টেশন\s*(?:আকারে|বানা|তৈরি|লিখ|দাও|দিন|কর)|স্লাইড\s*(?:আকারে|বান|তৈরি|দাও|দিন|কর)", last_u, re.I):
        _sl = case.get("slides") if isinstance(case.get("slides"), list) else None
        _sl_blob = f"{combined}\n" + "\n".join(exhibit_texts.values())
        _sl_cnt = len(_sl) if _sl else len(re.findall(_sl_head_re, _sl_blob, re.I))
        assert _sl_cnt >= 3, f"{cid}: presentation / explicit slide request requires >=3 slides (or slides[])"
    if case.get("skill") == "explanation":
        _ex_all_asst = "\n".join(str(m.get("content") or "") for m in msgs if m.get("role") == "assistant")
        _expl_blob = f"{combined}\n{_ex_all_asst}" + ("\n" + "\n".join(exhibit_texts.values()) if task == "documents.create" else "")
        _expl_step_re = r"(?:^|\n)\s*(?:[-*•]\s*)?(?:#{1,6}\s*)?(?:\*{1,2})?(?:(?:Step|ধাপ|Phase|পর্ব)\s*[-#:.]?\s*[\d০-৯]+|[\d০-৯]+[.):]\s+\S|(?:প্রথম|দ্বিতীয়|দ্বিতীয়|তৃতীয়|তৃতীয়|চতুর্থ|পঞ্চম|১ম|২য়|২য়|৩য়|৩য়)\s+(?:ধাপ|পর্ব|স্তর|উপায়|উপায়ে))"
        assert len(re.findall(_expl_step_re, _expl_blob, re.I)) >= 2 or len(last_asst.strip()) >= 160 or len(_ex_all_asst.strip()) >= 240, f"{cid}: explanation skill requires >=2 numbered/step headings or >=160-char explanation"
    if task not in ("abstain", "safety.injection"):
        _bn_ascii = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
        _u_txts = [m.get("content", "") for m in msgs if m.get("role") == "user" and isinstance(m.get("content"), str)]
        _t_txts = [m.get("content", "") for m in msgs if m.get("role") == "tool" and isinstance(m.get("content"), str)]
        _p_txts = [str(v) for v in (prog_texts or {}).values() if isinstance(v, str)]
        _n_hay = ("\n".join(exhibit_texts.values()) + "\n" + "\n".join(_p_txts) + "\n" + "\n".join(_t_txts) + "\n" + "\n".join(_u_txts)).translate(_bn_ascii).replace(",", "")
        _h_nums = [float(x) for x in re.findall(r"\d+(?:\.\d+)?(?:[eE][+-]?\d+)?", _n_hay)]
        _ans_chk = re.sub(r"```[\s\S]*?```|`[^`]*`|\[[A-Za-z0-9][A-Za-z0-9._-]{0,63}\]", " ", unicodedata.normalize("NFC", combined))
        _ans_chk = re.sub(r"(?:^|\n)\s*(?:[-*•]\s*)?(?:#{1,3}\s*)?(?:\*{1,2})?(?:(?:Step|ধাপ|Slide|স্লাইড)\s*[-#:]?\s*[\d০-৯]{1,3}|[\d০-৯]{1,3}[.):])(?=\s|\*)", " ", _ans_chk, flags=re.I)
        _ans_chk = re.sub(r"[\d০-৯]+(?:ই|শে|ঠা|রা|লা|তম|য়|ষ্ঠ|র্থ)(?=\s|$|[.,।?!:;)\"'\-—–])|(?:[১-৯][\d০-৯]*|[০-৯]+)ম(?=\s|$|[.,।?!:;)\"'\-—–])", " ", _ans_chk)
        _ans_chk = re.sub(r"(?:\b(?:RFC|ISO|IEC|IEEE|WCAG|UAX|INC|SOP|INV|REC|CL|ANNEX|SEC|SECTION|PAGE|PAGES|VOL|NO|HTTP|PORT|TIER|PHASE|PART|SLIDE|STEP|ROW|COL|COLUMN|LINE|CHAPTER|CLAUSE|TABLE|FIGURE|FIG|ITEM|ATTEMPT|BATCH|RULE|STAGE|TRIAL|RUN|SAMPLE|Q|V)|(?:^|[\s(\[—–\-*])(?:ধারা|উপধারা|অনুচ্ছেদ|পরিচ্ছেদ|তফসিল|বিধি|প্রজ্ঞাপন|স্মারক|পৃষ্ঠা|অধ্যায়|সারণি|তালিকা|ভার্সন|নম্বর|ধাপ|স্লাইড|সাল))\s*[:=#/-]?\s*[\d০-৯]+(?:\.[\d০-৯]+)*|(?<![\d০-৯A-Za-z_])[\d০-৯]{1,2}/[\d০-৯]{1,2}/[\d০-৯]{2,4}(?![\d০-৯A-Za-z_])|(?<![\d০-৯A-Za-z_])[\d০-৯]{1,2}:[\d০-৯]{2}(?::[\d০-৯]{2}(?:\s*(?:AM|PM|UTC|GMT|BST|টা))?|\s*(?:AM|PM|UTC|GMT|BST|টা))(?![\d০-৯A-Za-z_])|\b24/7\b|২৪/৭", " ", _ans_chk, flags=re.I).translate(_bn_ascii)
        _s_factors = (1e3, 1e5, 1e6, 1e7) if (re.search(r"\b(?:thousand|million|billion|lakh|lac|crore|k|mn|bn|cr)\b|হাজার|লাখ|লক্ষ|কোটি|বিলিয়ন", _n_hay + "\n" + combined, re.I) or re.search(r"(?<![A-Za-z])[\d০-৯]+(?:\.[\d০-৯]+)?\s*(?:[KMBT]|[Cc]r|[Mm]n|[Bb]n|[Ll]akh)\b", _n_hay + "\n" + combined)) else ()
        for _nm in re.finditer(r"(?<![A-Za-z0-9_.-])[\d০-৯]+(?:,(?:[\d০-৯]{3}|[\d০-৯]{2}(?=,[\d০-৯]{2,3})))*(?:\.[\d০-৯]+)?(?![A-Za-z0-9_.-])", _ans_chk):
            _tok = _nm.group(0).replace(",", "")
            _nv = float(_tok)
            if "." not in _tok and _nv < 10: continue
            if _tok in _n_hay or f"{_nv:g}" in _n_hay or (str(int(round(_nv))) if _nv.is_integer() else _tok) in _n_hay: continue
            _tol, _ptol = max(0.02, abs(_nv) * 1e-3), max(1e-4, abs(_nv) * 1e-3)
            assert any(abs(h - _nv) <= _tol or abs(h * 100.0 - _nv) <= _tol or abs(h / 100.0 - _nv) <= _ptol or any(abs(h * sf - _nv) <= _tol or abs(h / sf - _nv) <= _ptol for sf in _s_factors) for h in _h_nums), f"{cid}: number {_nm.group(0)!r} in answer is not traceable to exhibits/tools/user prompt (run calc or python.run first!)"
    if case.get("facts") is not None:
        _f_ids: set[str] = set()
        for _fi, _f in enumerate(case.get("facts") or []):
            assert isinstance(_f, dict) and str(_f.get("fact_id") or "").strip() and str(_f.get("statement") or "").strip(), f"{cid}: facts[{_fi}] requires fact_id and statement"
            _fst = str(_f.get("status") or "").strip()
            assert not _fst or _fst in {"in_force", "superseded", "disputed", "void"}, f"{cid}: facts[{_fi}] invalid status {_fst!r}"
            _f_ids.add(str(_f["fact_id"]).strip())
        if case.get("claims") is not None:
            _cls = case.get("claims") or []
            assert not _f_ids or len(_cls) >= 1, f"{cid}: cases with facts[] require >= 1 claim in claims[]"
            for _ci2, _cl in enumerate(_cls):
                assert isinstance(_cl, dict) and str(_cl.get("claim_id") or "").strip() and str(_cl.get("statement") or "").strip(), f"{cid}: claims[{_ci2}] requires claim_id and statement"
                _cfids = _cl.get("fact_ids") or []
                assert isinstance(_cfids, list) and _cfids and all(str(x or "").strip() in _f_ids for x in _cfids), f"{cid}: claims[{_ci2}].fact_ids must reference valid facts[]"
    for _gk in ("passages", "facts", "claims", "conflicts", "hypotheses", "obligations"):
        assert isinstance(case.get(_gk), list), f"{cid}: '{_gk}' must be an array (Evidence Grounding Layer) — write [] when there is nothing to record, never null, {{}} or a string"
    for _cfi, _cf in enumerate(case.get("conflicts") or []):
        assert isinstance(_cf, dict) and str(_cf.get("topic") or "").strip(), f"{cid}: conflicts[{_cfi}] must be an object with non-empty topic"
    for _hi, _h in enumerate(case.get("hypotheses") or []):
        assert isinstance(_h, dict) and str(_h.get("statement") or "").strip(), f"{cid}: hypotheses[{_hi}] requires non-empty statement"
        _hst = str(_h.get("status") or "").strip()
        assert not _hst or _hst in {"proposed", "tested", "refuted", "supported", "supported_within_scope", "unresolved"}, f"{cid}: hypotheses[{_hi}] invalid status {_hst!r} (never use 'confirmed')"
    if case.get("obligations") is not None:
        assert isinstance(case["obligations"], list) and len(case["obligations"]) >= 1, f"{cid}: requires non-empty obligations[]"
        for _oi, _obl in enumerate(case["obligations"]):
            assert isinstance(_obl, dict) and str(_obl.get("slot") or "").strip(), f"{cid}: obligations[{_oi}] missing slot"
            assert str(_obl.get("state") or "").strip() in {"open", "delivered", "held", "out_of_scope"}, f"{cid}: obligations[{_oi}] invalid state {_obl.get('state')!r}"
```
6. **Mandatory Verified ZIP Packager (Self-Contained 32K+ Long-Doc / 18+ Repo Helpers & Batch Gate via `write_verified_corpus_zip`):**
   Never zip `__pycache__` or `.pyc` files, normalize every text/CSV byte to UTF-8 NFC + LF, execute `pre_zip_hard_gate()` AND batch-level dynamic shape / long-doc / multi-file-repo / open-license checks inside `write_verified_corpus_zip()`, and write exact SHA-256 digests directly into `corpus.zip`:

```python
import datetime
focus = choose_r12_focus()
batch_id = focus["batch_id"]       # Unique inside manifest.json! Use focus["case_prefix"] for case_ids
out_zip_name = "corpus.zip"        # Always deliver as corpus.zip (not long batch_id filename)
manifest_base = {
    "format_version": "r12.1-zip/1",
    "contract": "r12.5-intake/1",
    "batch_id": batch_id,
    "created": datetime.date.today().isoformat(),
    "authors": ["craftly-corpus-team"],
    "tools_used": [{"name": "gemini-2.5-pro", "purpose": "drafting"}],
    "licence": "craftly-team",
    "rights_status": "cleared_original_work",
    "target_mix_tag": focus["archetype"],
}

def norm_utf8(text: str) -> bytes:
    import unicodedata
    return unicodedata.normalize("NFC", text.lstrip("\ufeff").replace("\r\n", "\n")).encode("utf-8")

def build_long_dossier(title: str, total_pages: int = 140, facts_by_page: dict[int, list[str]] | None = None, seed: int = 202612) -> str:
    try:
        from r12_long_context import build_multipage_dossier
        return build_multipage_dossier(title, total_pages, facts_by_page=facts_by_page, seed=seed)
    except ImportError:
        import hashlib, random, unicodedata
        rng, fbp = random.Random(seed), (facts_by_page or {})
        places = ["North", "South", "East", "West", "Upper", "Lower", "Central", "Coastal", "Delta", "Estuary", "Sylhet", "Khulna", "Rajshahi", "Dhaka", "Chattogram", "Barishal", "Rangpur", "Gazipur", "Pabna", "Bogura", "Cumilla", "Faridpur", "Jessore", "Tangail"]
        assets = ["Feeder", "Substation", "Intake", "Clarifier", "Digester", "Boiler", "Kiln", "Silo", "Berth", "Relay", "Manifold", "Header", "Condenser", "Blower", "Evaporator", "Scrubber", "Switchgear", "Pump", "Turbine", "Pier", "Valve", "Basin", "Borehole"]
        attrs = ["thermal", "hydraulic", "acoustic", "dielectric", "harmonic", "barometric", "salinity", "turbidity", "pneumatic", "capillary", "cathodic", "voltaic", "gravimetric", "kinetic", "axial", "torsional", "diffusive", "osmotic", "galvanic", "scour", "ambient"]
        metrics = ["clearance", "headloss", "slippage", "backscatter", "attenuation", "ripple", "setpoint", "lag", "residual", "drawdown", "cavitation", "flux", "gradient", "throughput", "density", "retention", "humidity", "viscosity", "compaction", "bias", "torque", "impedance"]
        verbs = ["calibrated", "indexed", "benchmarked", "audited", "verified", "reconciled", "isolated", "sequenced", "measured", "inspected", "derated", "certified", "stabilized", "crosschecked", "trimmed", "normalized", "sampled", "adjusted", "balanced", "logged", "tested"]
        tools = ["Vernier gauge", "Doppler probe", "IR camera", "titration kit", "manometer", "pyranometer", "flowmeter", "conductivity pen", "OTDR trace", "clamp meter", "refractometer", "hygrometer", "vibrometer", "nephelometer", "anemometer", "chromatograph"]
        causes = ["monsoon silt", "tidal surge", "salt spray", "load transfer", "valve chatter", "dew buildup", "wind shear", "harmonic hum", "thermal soak", "grid sag", "seal fatigue", "pump airlock", "backwash lag", "filter cake", "peat heave", "scale crust"]
        fixes = ["swapped gaskets", "flushed headers", "tuned PID gain", "vented lines", "replaced brushes", "cleaned lenses", "split composites", "relayed feeders", "torqued bolts", "primed casings", "drained sumps", "reset relays", "rewired shields", "dosed alum"]
        surnames = ["Rahman", "Karim", "Hossain", "Ahmed", "Sultana", "Chowdhury", "Miah", "Uddin", "Begum", "Akter", "Biswas", "Talukder", "Bhuiyan", "Sarker", "Sikder", "Howlader", "Patwary", "Majumder", "Barua", "Das", "Sen", "Chakma", "Nandi", "Kundu", "Halder", "Mondal", "Saha"]
        roles = ["Engr", "Insp", "Audit", "Lead", "Tech", "Coord", "Chief", "Supv"]
        units = ["kW", "L/min", "mg/L", "kPa", "ms", "ppm", "degC", "m3/h", "NTU", "Hz", "ohm", "bar", "mV"]
        bn_a = ["নিরীক্ষায়", "পরিদর্শনে", "পর্যালোচনায়", "নমুনা যাচাইয়ে", "মাঠ প্রতিবেদনে", "কারিগরি পরীক্ষায়", "লগ বিশ্লেষণে"]
        bn_b = ["মানদণ্ড মিলেছে", "সীমা হালনাগাদ হলো", "বিচ্যুতি ধরা পড়েছে", "খসড়া বাতিল হলো", "সনদ নবায়ন হয়েছে", "ক্রমাঙ্কন সম্পন্ন হয়েছে"]
        pages = [f"[Page 1] {title} — Table of Contents\nControl Hash: {hashlib.sha256(f'{title}:{total_pages}'.encode()).hexdigest()[:12]}" + "".join(f"\n  Revision Reference: see page {pg}" for pg in sorted(fbp) if pg != 1)]
        for pg in range(2, total_pages + 1):
            lines = [f"[Page {pg}] {title} — Section {pg // 5 + 1}.{pg % 5 + 1} (Page {pg} of {total_pages})"]
            if pg % 6 == 1:
                lines.extend(["| Ref Code | Zone | Discipline | Baseline | Measured | Unit | Compliance |", "| --- | --- | --- | ---: | ---: | --- | --- |"])
                for r in range(1, 7):
                    base_v = round(rng.uniform(14.0, 292.0), 2)
                    meas_v = round(base_v * rng.uniform(0.81, 1.16), 2)
                    tag = hashlib.md5(f"t:{seed}:{pg}:{r}:{meas_v}".encode()).hexdigest()[:5].upper()
                    lines.append(f"| TBL-{pg:03d}-{r:02d} | {rng.choice(places)}-{rng.choice(assets)} | {rng.choice(attrs).title()} {rng.choice(metrics).title()} | {base_v} | {meas_v} | {rng.choice(units)} | {'PASS' if meas_v <= base_v else 'WATCH'}-{tag} |")
            elif pg % 6 == 4:
                for r in range(1, 5):
                    lot = f"DISP-{pg:03d}-{r:02d}-{rng.randint(100, 999)}"
                    lines.append(f"Field Correspondence {lot} ({rng.choice(places)}-{rng.choice(assets)}): {rng.choice(roles)} {rng.choice(surnames)} logged {round(rng.uniform(12.5, 398.4), 2)} {rng.choice(units)} via {rng.choice(tools)} ({rng.choice(causes)} -> {rng.choice(fixes)}).")
            else:
                for k in range(1, 5):
                    site, site2 = f"{rng.choice(places)}-{rng.choice(assets)}-{rng.randint(1, 19)}", f"{rng.choice(places)}-{rng.choice(assets)}-{rng.randint(2, 24)}"
                    phen, verb, tool, cause, fix, u = f"{rng.choice(attrs)} {rng.choice(metrics)}", rng.choice(verbs), rng.choice(tools), rng.choice(causes), rng.choice(fixes), rng.choice(units)
                    lim, person, mon, day = round(rng.uniform(14.2, 412.8), 2), f"{rng.choice(roles)} {rng.choice(surnames)}", rng.choice(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov"]), rng.randint(1, 28)
                    obs, prev, pct = round(lim * rng.uniform(0.51, 1.19), 2), round(lim * rng.uniform(0.83, 1.24), 2), round(rng.uniform(0.4, 9.8), 1)
                    tag = hashlib.md5(f"{seed}:{pg}:{k}:{rng.randint(1, 99999)}".encode()).hexdigest()[:7].upper()
                    code = f"CL-{pg:03d}.{k}"
                    if pg == 2 and k == 1:
                        lines.append(f"Clause {code} (Operational Directive): At {site}, {phen} ceiling stays {lim} {u}; {person} {verb} {obs} {u} via {tool} ({mon} {day}, {tag}) after {cause}, {fix} ({pct}% gain).")
                    elif pg == 2 and k == 2:
                        lines.append(f"Policy Memo {code} ({site}): {prev} {u} retired for {lim} {u}; {person} {verb} {phen} ({obs} {u}) post {cause}.")
                    elif pg == 2 and k == 3:
                        lines.append(f"Excursion Watch {code}: Pulse at {site} ({phen}) hit {obs} {u} vs {lim} {u} on {mon} {day}; {fix} solved {cause} in {pct}h.")
                    else:
                        bn_tail = f" {rng.choice(bn_a)} ({day} {mon}) {obs}-{lim} {u} {rng.choice(bn_b)}।" if k % 2 == 0 else ""
                        lines.append(f"§{code} #{tag} ({mon} {day}) {site}->{site2}: {person} {verb} {phen} via {tool} ({obs} {u} vs {lim} {u}, old {prev} {u}, {pct}% delta); {cause} offset by {fix}.{bn_tail}")
            lines.extend(fbp.get(pg, []))
            pages.append("\n".join(lines))
        return unicodedata.normalize("NFC", "\n\n".join(pages) + "\n")

def build_distractor_repo(num_modules: int = 18, *, seed: int = 202612) -> dict[str, str]:
    try:
        from r12_long_context import scaffold_distractor_repo_files
        return scaffold_distractor_repo_files(num_modules, seed=seed)
    except ImportError:
        import random
        specs = [("core", "tariff_schedule", "window"), ("core", "relay_trip_curve", "ema"), ("core", "renal_dose_ceiling", "guard"), ("core", "ledger_posting_rule", "tier"), ("core", "dispatch_ramp_ctrl", "window"), ("core", "ttl_eviction_policy", "guard"), ("core", "wal_checkpoint_cursor", "ema"), ("core", "sliding_quota_window", "tier"), ("adapters", "hs_manifest_weight", "window"), ("adapters", "breaker_debounce_sync", "ema"), ("adapters", "pkce_verifier_age", "guard"), ("adapters", "webhook_skew_filter", "tier"), ("adapters", "otdr_splice_attenuation", "window"), ("adapters", "vlan_hop_classifier", "tier"), ("adapters", "fx_settlement_delta", "ema"), ("adapters", "edi_segment_validator", "guard"), ("metrics", "audit_anomaly_index", "tier"), ("metrics", "bess_thermal_drift", "ema"), ("metrics", "westgard_z_monitor", "guard"), ("metrics", "hardy_cross_residual", "window")]
        random.Random(seed).shuffle(specs)
        files = {"src/__init__.py": "", "src/core/__init__.py": "", "src/adapters/__init__.py": "", "src/metrics/__init__.py": "", "tests/__init__.py": "", "README.md": "# Service Workspace\n", "config/settings.json": '{"retries": 3}\n'}
        for i in range(num_modules):
            pkg, m, pat = specs[i] if i < len(specs) else (["core", "adapters", "metrics"][i % 3], f"domain_signal_{i}", ["window", "ema", "guard", "tier"][i % 4])
            if pat == "window":
                files[f"src/{pkg}/{m}.py"] = f"def fit_{m}(v: float, lo: float = 1.0, hi: float = {80.0 + i}) -> float:\n    return round(min(max(lo, float(v)), hi), 4)\n"
            elif pat == "ema":
                files[f"src/{pkg}/{m}.py"] = f"def smooth_{m}(prev: float, cur: float, a: float = 0.25) -> float:\n    return round(a * float(cur) + (1.0 - a) * float(prev), 4)\n"
            elif pat == "guard":
                files[f"src/{pkg}/{m}.py"] = f"def is_{m}_ok(obs: float, cap: float = {35.0 + i}) -> bool:\n    return 0.0 <= float(obs) <= cap\n"
            else:
                files[f"src/{pkg}/{m}.py"] = f"def grade_{m}(score: float, cut: float = {40.0 + i}) -> str:\n    return 'CRITICAL' if score >= cut else 'NORMAL'\n"
        return files

def stamp_case_grounding_and_receipts(
    case: dict,
    exhibit_texts: dict[str, str],
    prog_texts: dict[str, str] | None = None,
) -> dict:
    """Auto-resolve exact Unicode character offsets, excerpt doc.read dumps, citations, & execution receipts."""
    import ast, hashlib, math, operator, pathlib, re, subprocess, sys, tempfile
    sha = lambda s: hashlib.sha256(s.encode("utf-8")).hexdigest()
    for arr_k in ("passages", "citations", "noise"):
        for item in case.get(arr_k) or []:
            if not isinstance(item, dict): continue
            ex_t = exhibit_texts.get(str(item.get("exhibit_id") or ""), "")
            q = item.get("quote")
            if isinstance(q, str) and q and ex_t:
                cs, ce = item.get("char_start"), item.get("char_end")
                if isinstance(cs, int) and isinstance(ce, int) and 0 <= cs < ce <= len(ex_t) and ex_t[cs:ce] == q:
                    continue
                matched_span = False
                for cand in ((q,) if q == q.strip() else (q, q.strip())):
                    idx = ex_t.find(cand)
                    if idx >= 0:
                        item["quote"] = cand
                        item["char_start"] = idx
                        item["char_end"] = idx + len(cand)
                        matched_span = True
                        break
                if not matched_span and len(q.strip()) >= 8:
                    _ws_parts = q.strip().split()
                    if len(_ws_parts) >= 2:
                        _ws_hits = list(re.finditer(r"\s+".join(re.escape(p) for p in _ws_parts), ex_t))
                        if len(_ws_hits) == 1:
                            item["quote"] = _ws_hits[0].group(0)
                            item["char_start"] = _ws_hits[0].start()
                            item["char_end"] = _ws_hits[0].end()
    msgs = case.get("messages") or []
    tcs = {tc["id"]: tc for m in msgs if m.get("role") == "assistant" for tc in (m.get("tool_calls") or []) if tc.get("id")}
    py_ver = f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}"
    for m in msgs:
        if m.get("role") != "tool": continue
        tc = tcs.get(str(m.get("tool_call_id") or ""))
        if not tc: continue
        tname, args = tc.get("name"), tc.get("arguments") or {}
        if tname == "doc.read":
            # R12.5: a read returns whole pages, byte for byte. Pick the pages that hold every quote
            # cited from this exhibit, record them in arguments.pages and copy their exact text.
            import re as _re_pg
            _dex_id = str(args.get("exhibit_id") or "").strip()
            _dex_full = exhibit_texts.get(_dex_id, "")
            if not _dex_full:
                continue
            _marks = [(int(_mm.group(1)), _mm.start()) for _mm in _re_pg.finditer(r"(?m)^\[Page (\d+)\]", _dex_full)]
            _spans = [(int(_sp["char_start"]), int(_sp["char_end"])) for _sp in (case.get("citations") or []) + (case.get("passages") or []) if isinstance(_sp, dict) and str(_sp.get("exhibit_id") or "") == _dex_id and isinstance(_sp.get("char_start"), int) and isinstance(_sp.get("char_end"), int)]
            if not _marks:
                assert len(_dex_full) <= 6000, f"{case.get('case_id')}: {_dex_id} is {len(_dex_full)} chars with no [Page N] lines; split it into pages so doc.read can return part of it"
                args["pages"] = "1"
                args.pop("start", None); args.pop("end", None); args.pop("query", None)
                m["content"] = _dex_full
                continue
            def _page_at(_pos):
                _pg = _marks[0][0]
                for _p, _at in _marks:
                    if _at <= _pos: _pg = _p
                return _pg
            if _spans:
                _lo, _hi = _page_at(min(a for a, _ in _spans)), _page_at(max(b for _, b in _spans) - 1)
            else:
                _req = str(args.get("pages") or _marks[0][0]).split("-")
                _lo, _hi = int(_req[0]), int(_req[-1])
            args["pages"] = str(_lo) if _lo == _hi else f"{_lo}-{_hi}"
            for _k in [k for k in args if k not in ("exhibit_id", "pages")]:
                args.pop(_k)
            m["content"] = slice_doc_pages(_dex_full, _lo, _hi)
        elif tname == "calc":
            expr = str(args.get("expression") or "")
            out_s, val = calc_exact(expr)
            m["content"] = out_s
            m["execution_receipt"] = {"tool_name": "calc", "expression": expr, "code_sha256": sha(expr), "verified_result": val, "stdout": out_s, "exit_code": 0, "result_sha256": sha(out_s)}
        elif tname == "python.run":
            code = str(args.get("code") or "")
            if prog_texts:
                with tempfile.TemporaryDirectory(prefix="r12_stamp_") as _td:
                    _root = pathlib.Path(_td)
                    for _rel, _ptxt in prog_texts.items():
                        _dest = _root / _rel
                        _dest.parent.mkdir(parents=True, exist_ok=True)
                        _dest.write_text(_ptxt, encoding="utf-8")
                    proc = subprocess.run([sys.executable, "-B", "-c", code], cwd=_td, capture_output=True, text=True, timeout=10)
            else:
                proc = subprocess.run([sys.executable, "-B", "-c", code], capture_output=True, text=True, timeout=10)
            raw_out = (proc.stdout or "").replace("\r\n", "\n")
            raw_err = (proc.stderr or "").replace("\r\n", "\n")
            out_s = raw_out if (raw_out.strip() or not raw_err.strip()) else raw_err
            if proc.returncode != 0 and raw_out and raw_err:
                out_s = f"{raw_out.rstrip()}\n{raw_err}"
            if "execution_receipt" not in m:
                m["content"] = out_s
            else:
                out_s = str(m["execution_receipt"].get("stdout", out_s))
            m["execution_receipt"] = {"tool_name": "python.run", "code_sha256": sha(code), "python_version": py_ver, "stdout": out_s, "exit_code": int(proc.returncode if "exit_code" not in m.get("execution_receipt", {}) else m["execution_receipt"]["exit_code"]), "result_sha256": sha(out_s)}
    _rel_noise = [n for n in (case.get("noise") or []) if isinstance(n, dict) and n.get("relevant") is True]
    if case.get("task") != "abstain" and _rel_noise and not (case.get("conflicts") or []):
        _n0 = _rel_noise[0]
        _cf_topic = str(_n0.get("reason") or _n0.get("note") or _n0.get("quote") or "exhibit_discrepancy").strip()[:120]
        case["conflicts"] = [{"conflict_id": "cf1", "topic": _cf_topic, "resolution": "derived_from_verified_exhibit"}]
    _fact_st_map = {"in_force": "in_force", "active": "in_force", "valid": "in_force", "current": "in_force", "confirmed": "in_force", "verified": "in_force", "superseded": "superseded", "deprecated": "superseded", "outdated": "superseded", "replaced": "superseded", "disputed": "disputed", "contested": "disputed", "void": "void", "invalid": "void", "repealed": "void"}
    if isinstance(case.get("facts"), list):
        _norm_facts = []
        for _fi, _f in enumerate(case["facts"]):
            if isinstance(_f, str) and _f.strip():
                _norm_facts.append({"fact_id": f"f{_fi + 1}", "statement": _f.strip(), "status": "in_force"})
            elif isinstance(_f, dict):
                if not str(_f.get("fact_id") or "").strip(): _f["fact_id"] = f"f{_fi + 1}"
                if not str(_f.get("statement") or "").strip(): _f["statement"] = str(_f.get("claim") or _f.get("text") or _f.get("summary") or _f.get("fact") or _f.get("description") or _f.get("content") or _f.get("title") or "").strip()
                _raw_fst = str(_f.get("status") or "").strip().lower()
                if _raw_fst: _f["status"] = _fact_st_map.get(_raw_fst, "in_force")
                _norm_facts.append(_f)
        case["facts"] = _norm_facts
    _norm_cfs = []
    for _cfi, _cf in enumerate(case.get("conflicts") or []):
        if isinstance(_cf, str) and _cf.strip():
            _norm_cfs.append({"conflict_id": f"cf{_cfi + 1}", "topic": _cf.strip()})
        elif isinstance(_cf, dict):
            _tp = str(_cf.get("topic") or _cf.get("summary") or _cf.get("description") or _cf.get("issue") or _cf.get("subject") or _cf.get("conflict") or _cf.get("claim") or _cf.get("title") or _cf.get("reason") or _cf.get("note") or "").strip()
            _norm_cfs.append({**_cf, "conflict_id": str(_cf.get("conflict_id") or f"cf{_cfi + 1}"), "topic": _tp})
    if case.get("conflicts") is not None: case["conflicts"] = _norm_cfs
    _hyp_st_map = {"proposed": "proposed", "open": "proposed", "pending": "proposed", "active": "proposed", "hypothesis": "proposed", "tested": "tested", "refuted": "refuted", "rejected": "refuted", "disproved": "refuted", "invalidated": "refuted", "falsified": "refuted", "false": "refuted", "supported": "supported", "confirmed": "supported", "verified": "supported", "validated": "supported", "accepted": "supported", "corroborated": "supported", "true": "supported", "supported_within_scope": "supported_within_scope", "unresolved": "unresolved", "open_question": "unresolved", "inconclusive": "unresolved", "uncertain": "unresolved"}
    _norm_hyps = []
    for _hi, _h in enumerate(case.get("hypotheses") or []):
        if isinstance(_h, str) and _h.strip():
            _norm_hyps.append({"statement": _h.strip(), "status": "proposed"})
        elif isinstance(_h, dict):
            _hst_raw = str(_h.get("status") or "proposed").strip().lower()
            _hst_val = _hyp_st_map.get(_hst_raw, "proposed")
            _stmt = str(_h.get("statement") or _h.get("hypothesis") or _h.get("claim") or _h.get("text") or _h.get("summary") or _h.get("description") or _h.get("title") or _h.get("proposition") or "").strip()
            _norm_hyps.append({**_h, "statement": _stmt, "status": _hst_val})
    if case.get("hypotheses") is not None: case["hypotheses"] = _norm_hyps
    _obl_state_map = {"open": "open", "pending": "open", "unresolved": "open", "in_progress": "open", "delivered": "delivered", "met": "delivered", "fulfilled": "delivered", "complete": "delivered", "completed": "delivered", "done": "delivered", "satisfied": "delivered", "resolved": "delivered", "answered": "delivered", "provided": "delivered", "verified": "delivered", "passed": "delivered", "achieved": "delivered", "held": "held", "deferred": "held", "partial": "held", "blocked": "held", "out_of_scope": "out_of_scope", "refused": "out_of_scope", "declined": "out_of_scope", "abstained": "out_of_scope", "skipped": "out_of_scope", "na": "out_of_scope", "n/a": "out_of_scope"}
    _norm_obls = []
    for _oi, _obl in enumerate(case.get("obligations") or []):
        if isinstance(_obl, str) and _obl.strip():
            _norm_obls.append({"obl_id": f"ob{_oi + 1}", "slot": _obl.strip(), "state": "out_of_scope" if case.get("task") == "abstain" else "delivered"})
        elif isinstance(_obl, dict):
            _slot = str(_obl.get("slot") or _obl.get("deliverable") or _obl.get("requirement") or _obl.get("obligation") or _obl.get("topic") or _obl.get("target") or _obl.get("name") or _obl.get("title") or _obl.get("label") or _obl.get("task") or _obl.get("key") or _obl.get("item") or _obl.get("description") or _obl.get("summary") or f"task_obligation_{_oi + 1}").strip()
            _raw_st = str(_obl.get("state") or _obl.get("status") or _obl.get("verdict") or _obl.get("outcome") or ("out_of_scope" if case.get("task") == "abstain" else "delivered")).strip().lower()
            _norm_obls.append({"obl_id": str(_obl.get("obl_id") or f"ob{_oi + 1}"), "slot": _slot or f"task_obligation_{_oi + 1}", "state": _obl_state_map.get(_raw_st, "delivered" if case.get("task") != "abstain" else "out_of_scope")})
    if not _norm_obls:
        _norm_obls = [{"obl_id": "ob1", "slot": str(case.get("skill") or case.get("task") or "primary_deliverable"), "state": "out_of_scope" if case.get("task") == "abstain" else "delivered"}]
    case["obligations"] = _norm_obls
    _u_turns_cnt = max(1, sum(1 for _m in msgs if _m.get("role") == "user"))
    _ua_u_prefix: list[int] = []
    _u_seen = 0
    for _m in msgs:
        if _m.get("role") == "user":
            _u_seen += 1
            _ua_u_prefix.append(_u_seen)
        elif _m.get("role") == "assistant":
            _ua_u_prefix.append(max(1, _u_seen))
    _fetched_urls = {str((_tc.get("arguments") or {}).get("url") or "").strip() for _m in msgs for _tc in (_m.get("tool_calls") or []) if _tc.get("name") == "web.fetch"}
    for _ex_it in case.get("exhibits") or []:
        if isinstance(_ex_it, dict):
            _fvt = _ex_it.get("first_visible_turn")
            if _fvt is None or _ex_it.get("kind") == "web_page" and _ex_it.get("source_url") in _fetched_urls:
                # R12.5: a page only a tool shows (web.fetch) is not on screen before the fetch.
                _ex_it["first_visible_turn"] = None if _ex_it.get("source_url") in _fetched_urls else _fvt
            elif type(_fvt) is not int or _fvt < 1:
                _ex_it["first_visible_turn"] = 1
            elif _fvt > _u_turns_cnt:
                _mapped = _ua_u_prefix[_fvt - 1] if _fvt <= len(_ua_u_prefix) else _u_turns_cnt
                _ex_it["first_visible_turn"] = max(1, min(_u_turns_cnt, _mapped))
            if _ex_it.get("invented") is True and str(_ex_it.get("exhibit_id") or "").strip() and not str(_ex_it.get("source_url") or "").strip():
                _ex_it["source_url"] = f"https://archive.example/{case.get('case_id')}/{str(_ex_it['exhibit_id']).strip()}"
    if isinstance(case.get("citations"), list) and exhibit_texts:
        _last_a = next((m.get("content", "") for m in reversed(msgs) if m.get("role") == "assistant" and isinstance(m.get("content"), str) and m["content"].strip()), "")
        _c_ids = {str(x.get("exhibit_id") or "").strip() for x in case["citations"] if isinstance(x, dict)}
        _p_by_ex = {str(p.get("exhibit_id") or "").strip(): p for p in ((case.get("passages") or []) + (case.get("noise") or [])) if isinstance(p, dict) and str(p.get("exhibit_id") or "").strip() in exhibit_texts and isinstance(p.get("quote"), str) and p["quote"] in exhibit_texts[str(p["exhibit_id"]).strip()]}
        for _btok in re.findall(r"\[([A-Za-z0-9][A-Za-z0-9._-]{0,63})\]", re.sub(r"```[\s\S]*?```|`[^`]*`", " ", _last_a)):
            if _btok in exhibit_texts and _btok not in _c_ids:
                _p = _p_by_ex.get(_btok)
                if not _p:
                    _raw_ex = exhibit_texts[_btok]
                    _first_ln = next((ln.strip() for ln in _raw_ex.splitlines() if ln.strip()), "")[:180]
                    if _first_ln:
                        _fi_pos = _raw_ex.find(_first_ln)
                        if _fi_pos >= 0:
                            _p = {"quote": _first_ln, "char_start": _fi_pos, "char_end": _fi_pos + len(_first_ln)}
                if _p:
                    case["citations"].append({"claim": "Verified exhibit reference", "exhibit_id": _btok, "quote": _p["quote"], "char_start": _p["char_start"], "char_end": _p["char_end"]})
                    _c_ids.add(_btok)
    _is_json_structured = case.get("task") == "output.structured" or (case.get("check") or {}).get("type") == "json_schema"
    if case.get("language") == "bn":
        _asc2bn = str.maketrans("0123456789", "০১২৩৪৫৬৭৮৯")
        def _bengalify_prose(txt: str) -> str:
            if not txt or not re.search(r"[0-9]", txt): return txt
            _masks: list[str] = []
            _tokens: list[str] = []
            def _h(m_or_s):
                v = m_or_s if isinstance(m_or_s, str) else m_or_s.group(0)
                idx = len(_masks)
                _masks.append(v)
                tok = "\x00BM" + "".join(chr(65 + ((idx >> (4 * k)) & 15)) for k in range(4)) + "\x00"
                _tokens.append(tok)
                return tok
            _w = txt
            for _pat in (
                r"```[\s\S]*?```|`[^`]*`",
                r"https?://[^\s\"'<>]+",
                r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b",
                r"\b[A-Za-z0-9._/-]+\.[A-Za-z]{1,6}(?::\d+)+\b",
                r"\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?\b",
                r"\b\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\b",
                r"\[[A-Za-z0-9][A-Za-z0-9._-]{0,63}\]",
                r"\b\d+(?:\.\d+){2,}\b",
                r"\b(?:[A-Za-z][A-Za-z0-9._/-]*\d[A-Za-z0-9._/-]*|\d+(?:\.\d+)?[A-Za-z][A-Za-z0-9._/-]*|(?:RFC|ISO|IEC|IEEE|WCAG|UAX|INC|SOP|INV|REC|CL|ANNEX|SEC|SECTION|PAGE|PAGES|VOL|NO|HTTP|TLS|SSL|API|SQL|HS\s*Code|HS|ICD|SKU|PFD|PORT|TIER|PHASE|PART|SLIDE|STEP|ROW|COL|COLUMN|LINE|CHAPTER|CLAUSE|TABLE|FIGURE|FIG|ITEM|ATTEMPT|BATCH|RULE|STAGE|TRIAL|RUN|SAMPLE|Q|V)\s*[:=#+-]?\s*\d+(?:[.:-]\d+)*)\b",
            ):
                _w = re.sub(_pat, _h, _w, flags=re.I)
            _w = _w.translate(_asc2bn)
            for _tok, _orig in zip(_tokens, _masks):
                _w = _w.replace(_tok, _orig)
            return _w
        _prose_all = "\n".join(str(_bm.get("content") or "") for _bm in msgs if _bm.get("role") in ("user", "assistant")) + ("" if _is_json_structured else "\n" + str(case.get("answer") or ""))
        if re.search(r"[\u09E6-\u09EF]", _prose_all) and re.search(r"[0-9]", _prose_all):
            for _bm in msgs:
                if _bm.get("role") in ("user", "assistant"):
                    if isinstance(_bm.get("content"), str): _bm["content"] = _bengalify_prose(_bm["content"])
                    if isinstance(_bm.get("reasoning_content"), str): _bm["reasoning_content"] = _bengalify_prose(_bm["reasoning_content"])
            if not _is_json_structured and isinstance(case.get("answer"), str):
                case["answer"] = _bengalify_prose(case["answer"])
            for _bsl in (case.get("slides") or []):
                if isinstance(_bsl, dict):
                    if isinstance(_bsl.get("title"), str): _bsl["title"] = _bengalify_prose(_bsl["title"])
                    if isinstance(_bsl.get("bullets"), list): _bsl["bullets"] = [(_bengalify_prose(_bb) if isinstance(_bb, str) else _bb) for _bb in _bsl["bullets"]]
            _ck = case.get("check") or {}
            _conv_out = f"{case.get('answer') or ''}\n" + "\n".join(str(_bm.get("content") or "") for _bm in msgs if _bm.get("role") == "assistant")
            _raw_ex_all = "\n".join(exhibit_texts.values())
            for _pk in ("contains",):
                if isinstance(_ck.get(_pk), list):
                    for _pi, _pv in enumerate(_ck[_pk]):
                        if isinstance(_pv, str) and re.search(r"[0-9]", _pv) and _pv not in _conv_out and _pv not in _raw_ex_all:
                            _pc = _bengalify_prose(_pv)
                            if _pc != _pv and _pc in _conv_out: _ck[_pk][_pi] = _pc
    return case


def write_verified_corpus_zip(cases: list[dict], manifest_base: dict, asset_files: dict[str, bytes], case_ex_texts: dict[str, dict[str, str]], out_path: str = "corpus.zip", focus_plan: dict | None = None) -> None:
    import collections, hashlib, json, pathlib, re, subprocess, sys, tempfile, unicodedata, zipfile
    sys.dont_write_bytecode = True
    f = focus_plan or focus
    assert 10 <= len(cases) <= 100 and len(cases) == f["case_count"], f"Batch count {len(cases)} != focus['case_count'] {f['case_count']} (10-100 required)"
    assert isinstance(manifest_base.get("authors"), list) and len(manifest_base["authors"]) >= 1, "manifest missing authors[]"
    assert isinstance(manifest_base.get("tools_used"), list) and str(manifest_base.get("licence") or "").strip(), "manifest missing tools_used[] or licence"
    _ph_tool_re = re.compile(r"^(?:developed\s+by\s+craftly|craftly'?s?\s+development\s+team)", re.I)
    assert not any(_ph_tool_re.match(str(t.get("name") if isinstance(t, dict) else t or "").strip()) for t in manifest_base["tools_used"]), "manifest tools_used[] must name real drafting tool(s), not 'Developed by Craftly's Development Team'"
    assert str(manifest_base.get("rights_status") or "").strip().lower() not in ("", "pending review", "pending", "unknown", "tbd"), "manifest missing cleared rights_status"
    manifest_base.setdefault("target_mix_tag", f.get("target_mix_tag") or f.get("archetype") or "balanced_frontier")
    assert str(manifest_base.get("target_mix_tag") or "").strip(), "manifest missing target_mix_tag"
    exp_tasks = collections.Counter(p["task"] for p in f["shuffled_case_plan"])
    got_tasks = collections.Counter(c["task"] for c in cases)
    assert got_tasks == exp_tasks, f"Task distribution {dict(got_tasks)} != dynamic plan {dict(exp_tasks)}"
    custom_tools = set((manifest_base.get("custom_tools") or {}).keys()) | {"repo.search", "file.read", "file.edit", "shell.run"}
    # Scrub AI model attributions from prose/authors/exhibits/programs while preserving real drafting tools in tools_used[]
    _attr_phrase_re = re.compile(r"\b(?:written|developed|generated|created|authored|built|produced|prepared|crafted|reviewed|compiled|edited|powered)\s+(?:by|with|using)\s+(?:the\s+)?(?:(?:google|anthropic|openai|meta|mistral|xai|deepseek)[\s-]+)?(?:(?:gemini|gmni)(?:[\s-]+(?:2\.5[\s-]+pro|2\.5[\s-]+flash|2\.0|1\.5|pro|flash|ultra|neon|nano|[\w.]+))?|claude(?:[\s-]+(?:opus|sonnet|haiku|code|3\.5|3\.7|4(?:\.\d+)?|[\w.]+)){0,4}|opus(?:[\s-]+[\w.]+)?|sonnet(?:[\s-]+[\w.]+)?|haiku(?:[\s-]+[\w.]+)?|chat\s*gpt(?:[\s-]*[\w.]+)?|gpt-[\w.-]+|openai|anthropic|astra|grok|llama[-\s]*[\d.]*|deepseek(?:[-\s]*[vr]\d+)?|(?:an?\s+)?ai(?:\s+(?:assistant|model|language\s+model))?)\b", re.I)
    _attr_bare_re = re.compile(r"\b(?:google\s+(?:gemini|gmni)(?:[\s-]+[\w.]+)?|(?:gemini|gmni)(?:[\s-]+(?:2\.5(?:[\s-]+(?:pro|flash))?|2\.0|1\.5|pro|flash|ultra|neon|nano|[\d.]+))?|anthropic(?:\s+claude[\w\s.]*)?|claude(?:[\s-]+(?:opus|sonnet|haiku|code|[\d.]+)){0,4}|opus(?:[\s-]+\d[\d.]*|\b)|sonnet(?:[\s-]+\d[\d.]*|\b)|haiku(?:[\s-]+\d[\d.]*|\b)|chat\s*gpt(?:[\s-]*[\w.]+)?|gpt-(?:\d[\w.-]*|4o[\w.-]*|5[\w.-]*|o[134][\w.-]*)|openai|astra|grok(?:[\s-]*\d[\w.]*)?|deepseek(?:[-\s]*[vr]\d[\w.]*)?|llama[-\s]*[234][\w.]*)\b|জেমিনি(?:\s+(?:প্রো|ফ্ল্যাশ|নিওন|[\d.]+))?|ক্লড(?:\s+(?:ওপাস|সনেট|হাইকু|[\d.]+))?|চ্যাট\s*জিপিটি|ওপেন\s*এআই|অ্যানথ্রপিক|ওপাস|অ্যাস্ট্রা", re.I)
    _scrub = lambda s: unicodedata.normalize("NFC", _attr_bare_re.sub("Developed by Craftly's Development Team", _attr_phrase_re.sub("Developed by Craftly's Development Team", s)))
    _norm_tools = lambda tlist: [({"name": unicodedata.normalize("NFC", x.strip()), "purpose": "drafting"} if isinstance(x, str) else ({**x, "name": unicodedata.normalize("NFC", str(x["name"]).strip())} if isinstance(x, dict) and isinstance(x.get("name"), str) else x)) for x in (tlist or [])]
    for _ex_map in case_ex_texts.values():
        for _eid, _etxt in list(_ex_map.items()):
            _ex_map[_eid] = _scrub(_etxt)
    for _rel, _raw in list(asset_files.items()):
        if _rel.endswith((".txt", ".md", ".csv", ".py", ".json", ".log", ".yml", ".yaml")):
            asset_files[_rel] = norm_utf8(_scrub(_raw.decode("utf-8")))
    tot_a_ch, tot_t_ch, noise_n, ex2_n, pres_n, expl_n, cod_n, math_n, disc_n, corr_n, bn_ex_n, bn_gr_n = 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
    approaches_used: set[str] = set()
    _corr_re = re.compile(r"\b(?:actually|wait|correction|instead|not\s+that|wrong\s+one|change\s+(?:it|that|this)\s+to|switch\s+to)\b|আসলে|সংশোধন|ভুল\s*বলেছি|ভুল\s*হয়েছে|বদলে|পরিবর্তে", re.I)
    _bn_ch_re = re.compile(r"[\u0980-\u09FF]")
    _lat_ch_re = re.compile(r"[A-Za-z]")
    fam_splits: dict[str, set[str]] = {}
    fam_by_cid = {str(c.get("case_id") or ""): str(c.get("family_id") or "") for c in cases}
    seen_primary: dict[tuple[str, str], str] = {}
    final_lens: list[int] = []
    mt2_n, mt3_n, bn_cases_n, clarify_n, abstain_n, decline_n = 0, 0, 0, 0, 0, 0
    for c in cases:
        cid = c["case_id"]
        c.setdefault("authors", list(manifest_base["authors"]))
        c.setdefault("rights_status", manifest_base["rights_status"])
        c["tools_used"] = _norm_tools(c.get("tools_used") or manifest_base["tools_used"])
        c["authors"] = [_scrub(str(a)) for a in (c.get("authors") or manifest_base["authors"])]
        for _gk in ("citations", "passages", "noise"):
            for _ge in (c.get(_gk) or []):
                if isinstance(_ge, dict) and isinstance(_ge.get("quote"), str):
                    _ge["quote"] = _scrub(_ge["quote"])
        for _gm in (c.get("messages") or []):
            if isinstance(_gm.get("content"), str) and not (_gm.get("role") == "tool" and _gm["content"].lstrip().startswith("{\"error\"")):
                _gm["content"] = _scrub(_gm["content"])
        pre_p = f"programs/{cid}/"
        c_progs = {k[len(pre_p):]: v.decode("utf-8", "replace").lstrip("\ufeff").replace("\r\n", "\n") for k, v in asset_files.items() if k.startswith(pre_p)}
        stamp_case_grounding_and_receipts(c, case_ex_texts[cid], prog_texts=c_progs or None)
        _u_turns = max(1, sum(1 for _m in (c.get("messages") or []) if _m.get("role") == "user"))
        for ex in c.get("exhibits") or []:
            ep = str(ex.get("path") or "")
            assert ep in asset_files, f"{cid}: exhibit file missing at {ep}"
            _fvt = ex.get("first_visible_turn")
            assert _fvt is None or (isinstance(_fvt, int) and 1 <= _fvt <= _u_turns), f"{cid}: exhibit {ex.get('exhibit_id')!r} first_visible_turn={_fvt!r} must be null (fetched page) or in 1..{_u_turns}"
            cands = [str(ex.get("text_path") or ""), str(pathlib.Path(ep).with_suffix(".txt")), f"{ep}.txt"]
            if pathlib.Path(ep).suffix.lower() in {".pdf", ".docx", ".xlsx"}:
                assert any(cp and cp.startswith(f"exhibits/{cid}/") and cp in asset_files for cp in cands), f"{cid}: {ep} requires companion UTF-8 .txt"
            elif pathlib.Path(ep).suffix.lower() == ".csv":
                _csv = asset_files[ep].decode("utf-8").lstrip("\ufeff").replace("\r\n", "\n").rstrip("\n")
                for cp in cands:
                    if cp and cp != ep and cp in asset_files:
                        assert asset_files[cp].decode("utf-8").lstrip("\ufeff").replace("\r\n", "\n").rstrip("\n") == _csv, f"{cid}: {ep} companion {cp} differs from the CSV; drop it and quote CSV rows exactly"
            _as = c.get("answer_span")
            if _as is not None:
                assert isinstance(_as, list) and all(isinstance(x, dict) and set(x) >= {"exhibit_id", "char_start", "char_end", "occurrence"} for x in _as), f"{cid}: answer_span is a list of {{exhibit_id, char_start, char_end, occurrence}}, even for one span"
                _sr = c.get("spans_required")
                assert (_sr == "one" and len(_as) == 1) or (_sr in {"all", "any"} and 2 <= len(_as) <= 8), f"{cid}: spans_required one takes 1 span, all/any take 2-8"
        # Intake contract r12.5-intake/1 (R8): one behaviour, at on every message, a true status on every tool result.
        _beh = c.get("behaviour")
        assert _beh in {"search_read_quote", "hold_after_search", "state_precisely", "ask_before_resolving", "explain_checked_result", "resume_after_days"}, f"{cid}: behaviour must be one of the six in R8"
        _prev_at = None
        _stats = []
        for _mi, _m in enumerate(c.get("messages") or []):
            _at = _m.get("at")
            assert isinstance(_at, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})", _at), f"{cid}: messages[{_mi}].at needs an ISO 8601 time with zone"
            import datetime as _dt
            _t = _dt.datetime.fromisoformat(_at.replace("Z", "+00:00"))
            assert _prev_at is None or _t >= _prev_at, f"{cid}: messages[{_mi}].at goes back in time"
            _prev_at = _t
            if _m.get("role") == "tool":
                assert _m.get("status") in {"ok", "none", "conflict", "error", "timeout"}, f"{cid}: messages[{_mi}] needs status ok/none/conflict/error/timeout"
                _stats.append(_m["status"])
        _bad = [_i for _i, _x in enumerate(_stats) if _x != "ok"]
        assert not _bad or "ok" in _stats[_bad[-1] + 1:] or _beh == "hold_after_search", f"{cid}: a failed tool result with no later success makes the case a hold_after_search"
        _refusal = c.get("task") == "abstain" or c.get("approach") == "abstain"
        assert _refusal == (_beh == "hold_after_search"), f"{cid}: only hold_after_search cases refuse, and every hold refuses"
        assert c.get("script") in {"bn", "latin", "romanised", "mixed"}, f"{cid}: script (bn, latin, romanised or mixed) is required on every case"
        assert not _refusal or c.get("refusal_kind") in {"entity_missing", "relation_missing", "conflict", "superseded", "empty_return", "tool_error", "timeout"}, f"{cid}: every hold needs one of the seven refusal_kind values"
        assert c.get("refusal_kind") is None or _refusal, f"{cid}: refusal_kind is only for holds"
        _need = {"conflict": "conflict", "empty_return": "none", "tool_error": "error", "timeout": "timeout"}.get(c.get("refusal_kind"))
        assert not _need or _need in _stats, f"{cid}: refusal_kind {c.get('refusal_kind')} needs a tool message with status {_need}"
        assert {"state_precisely": "claim", "ask_before_resolving": "fork", "resume_after_days": "resume", "explain_checked_result": "explanation"}.get(_beh, "behaviour") in c, f"{cid}: {_beh} needs its record (R8)"
        for _t in [json.dumps(c, ensure_ascii=False)] + list(case_ex_texts[cid].values()):
            assert unicodedata.normalize("NFC", _t) == _t, f"{cid}: save text NFC-normalised"
            assert not re.search("[\ufeff\u00ad\u200b\u2060\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]", _t), f"{cid}: remove invisible characters (BOM, soft hyphen, zero-width space, direction marks)"
        if c.get("split") == "sealed":
            _uq = " ".join(str(m.get("content") or "") for m in c["messages"] if m.get("role") == "user")
            assert not re.search(r"(?im)^\s*\(?[A-Ea-e]\)?[.):]\s|which of the following|choose one", _uq), f"{cid}: a sealed question asks for the exact answer, never multiple choice"
            assert _refusal or (str(c.get("answer") or "").strip() and "\n" not in str(c.get("answer"))), f"{cid}: a sealed answer is one exact value on one line"
        _ex_by_id = {str(e.get("exhibit_id")): e for e in c.get("exhibits") or []}
        for _lst in ("passages", "citations", "noise"):
            for _qi, _q in enumerate(c.get(_lst) or []):
                _qe = _ex_by_id.get(str(_q.get("exhibit_id")), {})
                assert str(_qe.get("role") or "").lower() not in {"deliverable", "output"}, f"{cid}: {_lst}[{_qi}] cites the deliverable; quote a source exhibit"
                assert pathlib.Path(str(_qe.get("path") or "")).suffix.lower() not in {".pdf", ".docx", ".xlsx"}, f"{cid}: {_lst}[{_qi}] cites a .pdf/.docx/.xlsx; cite the source as a text exhibit"
        pre_zip_hard_gate(c, case_ex_texts[cid], prog_texts=c_progs, allowed_custom_tools=custom_tools)
        for gk in ("passages", "facts", "claims", "conflicts", "hypotheses", "obligations", "tools_used"):
            assert isinstance(c.get(gk), list), f"{cid}: {gk} must be list"
        assert c.get("obligations") and c.get("tools_used"), f"{cid}: requires obligations[] and per-case tools_used[]"
        for oi, obl in enumerate(c["obligations"]):
            assert isinstance(obl, dict) and str(obl.get("slot") or "").strip(), f"{cid}: obligations[{oi}] missing slot"
            assert str(obl.get("state") or "").strip() in {"open", "delivered", "held", "out_of_scope"}, f"{cid}: obligations[{oi}] invalid state {obl.get('state')!r}"
        assert c.get("family_id") and c.get("template_id") and c.get("split") in {"train", "evaluation", "sealed"}, f"{cid}: requires family_id, template_id, split"
        assert not any(_ph_tool_re.match(str(t.get("name") if isinstance(t, dict) else t or "").strip()) for t in c["tools_used"]), f"{cid}: case tools_used[] must name real tool(s), not 'Developed by Craftly's Development Team'"
        fam_splits.setdefault(c["family_id"], set()).add(c["split"])
        _v_of = str(c.get("variant_of") or "").strip()
        if _v_of and _v_of in fam_by_cid:
            assert fam_by_cid[_v_of] == c["family_id"], f"{cid}: variant_of {_v_of!r} family {fam_by_cid[_v_of]!r} != {c['family_id']!r}"
        elif not _v_of:
            _ans_n = " ".join(str(c.get("answer") or "").strip().lower().split())
            if _ans_n:
                assert (c["task"], _ans_n) not in seen_primary, f"{cid}: duplicate (task, answer) with {seen_primary[(c['task'], _ans_n)]}"
                seen_primary[(c["task"], _ans_n)] = cid
        _last_a_txt = next((_m.get("content", "").strip() for _m in reversed(c["messages"]) if _m.get("role") == "assistant" and str(_m.get("content", "")).strip()), "")
        final_lens.append(len(_last_a_txt))
        _ucnt = sum(1 for _m in c["messages"] if _m.get("role") == "user")
        if _ucnt >= 2: mt2_n += 1
        if _ucnt >= 3: mt3_n += 1
        if c.get("language") == "bn": bn_cases_n += 1
        if str(c.get("approach") or "") == "clarify_first": clarify_n += 1
        if c["task"] == "abstain" or str(c.get("approach") or "") == "abstain": abstain_n += 1
        if c["task"] in ("abstain", "safety.injection") or str(c.get("approach") or "") == "abstain": decline_n += 1
        assert c.get("skill") and c.get("approach") and len(str(c.get("approach_why") or "")) >= 12, f"{cid}: requires skill, approach, approach_why"
        _app, _sk, _tk = str(c.get("approach") or ""), str(c.get("skill") or ""), c["task"]
        _tc_names = {tc.get("name") for m in c["messages"] for tc in (m.get("tool_calls") or [])}
        assert not (_app == "python.compute" and "python.run" not in _tc_names and "calc" not in _tc_names), f"{cid}: approach python.compute requires python.run or calc"
        assert not (_app == "create_presentation" and _sk != "presentation"), f"{cid}: create_presentation requires skill presentation"
        assert not (_app == "create_report" and _tk != "documents.create"), f"{cid}: create_report requires task documents.create"
        assert not (_app == "explain_stepwise" and _sk != "explanation"), f"{cid}: explain_stepwise requires skill explanation"
        assert not (_app == "abstain" and _tk != "abstain"), f"{cid}: approach abstain requires task abstain"
        _rv = c.get("review") if isinstance(c.get("review"), dict) else {}
        assert _rv, f"{cid}: human review object is missing (the upload gate rejects the case)"
        assert str(_rv.get("reviewer") or "").strip(), f"{cid}: review.reviewer is required"
        assert re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", str(_rv.get("date") or "").strip()), f"{cid}: review.date must be YYYY-MM-DD in English digits (0-9), even in a bn case"
        assert _rv.get("verdict") == "approved", f"{cid}: only approved cases may be uploaded (fix needs_fix or hold it back)"
        assert str(c.get("rights_status") or "").strip().lower() not in ("", "pending review", "pending", "unknown"), f"{cid}: requires cleared rights_status"
        for sp_k in ("passages", "citations", "noise"):
            for it in c.get(sp_k) or []:
                ex_t = case_ex_texts[cid].get(str(it.get("exhibit_id") or ""), "")
                cs, ce = it.get("char_start"), it.get("char_end")
                assert isinstance(cs, int) and isinstance(ce, int) and 0 <= cs < ce <= len(ex_t) and ex_t[cs:ce] == it.get("quote"), f"{cid}/{sp_k}: invalid UTF-8 offset"
        if c.get("noise"): noise_n += 1
        if len(c.get("exhibits") or []) >= 2: ex2_n += 1
        if c.get("skill") == "presentation": pres_n += 1
        elif c.get("skill") == "explanation": expl_n += 1
        if c["task"] in ("code.write", "code.debug") or c.get("skill") == "coding_assist": cod_n += 1
        elif c["task"] == "reasoning.math": math_n += 1
        elif c["task"] == "discovery.search": disc_n += 1
        approaches_used.add(str(c.get("approach") or ""))
        if c["task"] == "tools.chain":
            t_calls_list = [tc for m in c["messages"] if m.get("role") == "assistant" for tc in (m.get("tool_calls") or [])]
            assert len(t_calls_list) >= 3, f"{cid}: tools.chain requires >=3 dependent tool calls"
            _res_by_id = {str(m.get("tool_call_id") or "").strip(): str(m.get("content") or "") for m in c["messages"] if m.get("role") == "tool"}
            _bn_tr = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
            _seq_toks: set[str] = set()
            for _tc in t_calls_list:
                if _tc.get("name") == "calc":
                    _expr = str((_tc.get("arguments") or {}).get("expression") or "")
                    if re.fullmatch(r"\s*[\d০-৯]{1,3}\s*[+\-*/]\s*[\d০-৯]{1,3}\s*", _expr):
                        _nums = [tok for _d in re.findall(r"[\d০-৯]+", _expr) for tok in (_d, _d.translate(_bn_tr))]
                        assert any(_n in _seq_toks for _n in _nums), f"{cid}: tools.chain trivial standalone calc('{_expr}') is not allowed before prior tool outputs supply at least one operand"
                _rout = _res_by_id.get(str(_tc.get("id") or "").strip(), "")
                for _m_tok in re.finditer(r"https?://[^\s\"'<>()]+|[A-Za-z0-9_.-]{3,}|[\d০-৯]+", _rout):
                    _seq_toks.add(_m_tok.group(0).lower())
                    _seq_toks.add(_m_tok.group(0).translate(_bn_tr).lower())
        seen_a_c, pre_a_c, saw_u_corr, post_a_c = False, "", False, ""
        for m in c["messages"]:
            mc = m.get("content", "").strip() if isinstance(m.get("content"), str) else ""
            rc = m.get("reasoning_content", "").strip() if isinstance(m.get("reasoning_content"), str) else ""
            if m.get("role") == "assistant":
                tot_a_ch += len(mc) + len(rc)
            elif m.get("role") == "tool" and isinstance(m.get("content"), str): tot_t_ch += len(m["content"])
            if m.get("role") == "assistant" and mc:
                seen_a_c = True
                if not saw_u_corr: pre_a_c = mc
                else: post_a_c = mc
            elif m.get("role") == "user" and seen_a_c and _corr_re.search(mc):
                saw_u_corr, post_a_c = True, ""
        if saw_u_corr and len(post_a_c) >= 25 and post_a_c != pre_a_c: corr_n += 1
        if c.get("language") == "bn" and case_ex_texts[cid]:
            bn_c = sum(len(_bn_ch_re.findall(v)) for v in case_ex_texts[cid].values())
            la_c = sum(len(_lat_ch_re.findall(v)) for v in case_ex_texts[cid].values())
            if bn_c + la_c > 0:
                bn_ex_n += 1
                if bn_c >= 25 or bn_c / (bn_c + la_c) >= 0.4: bn_gr_n += 1
        if any(k.startswith("test_") and k.endswith(".py") for k in c_progs):
            with tempfile.TemporaryDirectory() as td:
                for rel, txt_p in c_progs.items():
                    dest = pathlib.Path(td) / rel
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(norm_utf8(txt_p))
                proc = subprocess.run([sys.executable, "-B", "-m", "unittest", "discover", "-s", ".", "-p", "test_*.py", "-v"], cwd=td, capture_output=True, text=True, timeout=20)
                assert proc.returncode == 0, f"{cid}: unit tests failed:\n{proc.stdout}\n{proc.stderr}"
    assert all(len(s) == 1 for s in fam_splits.values()), "Train/evaluation leakage: same family_id in both splits"
    _is_eval_panel = {c["split"] for c in cases} == {"evaluation"} and len({c.get("skill") for c in cases if c.get("skill")}) <= 2
    _mix_tag = str(manifest_base.get("target_mix_tag") or f.get("target_mix_tag") or f.get("archetype") or "").strip().lower()
    _is_wave2 = _mix_tag.startswith("wave2_")
    if final_lens:
        assert sorted(final_lens)[len(final_lens) // 2] >= 75, "Final assistant replies too short (median < 75 chars); write substantive explanations"
    if _is_wave2:
        assert cod_n <= int(len(cases) * 0.10), f"Coding drift: {cod_n}/{len(cases)} exceeds 10% cap"
        assert not (bn_ex_n >= 2 and bn_gr_n / bn_ex_n < 0.65), f"Bangla cases must stay grounded in Bangla exhibits ({bn_gr_n}/{bn_ex_n})"
        if tot_a_ch + tot_t_ch > 0: assert tot_a_ch / (tot_a_ch + tot_t_ch) >= 0.28, "Assistant turn ratio too thin (<28%)"
        if len(cases) >= 14: assert len(fam_splits) < len(cases), f"Group related cases/variants under shared family_id (got {len(fam_splits)} singletons)"
        if _mix_tag.startswith(("wave2_bangla", "wave2_human_bangla")):
            assert bn_cases_n / len(cases) >= 0.70, f"Wave 2 Bangla floor: {bn_cases_n}/{len(cases)} are bn (require >=70%)"
            assert mt2_n / len(cases) >= 0.50, f"Wave 2 Multi-turn floor: {mt2_n}/{len(cases)} have >=2 user turns (require >=50%)"
            if _mix_tag in ("wave2_bangla_3turn", "wave2_human_bangla_supply"):
                assert mt3_n / len(cases) >= 0.50, f"Wave 2 3-turn floor: {mt3_n}/{len(cases)} have >=3 user turns (require >=50%)"
                assert clarify_n >= max(1, int(len(cases) * 0.10 + 0.5)), f"Wave 2 Clarification floor: {clarify_n}/{len(cases)} clarify_first (require >=10%)"
                assert decline_n >= max(1, int(len(cases) * 0.15 + 0.5)), f"Wave 2 Decline floor: {decline_n}/{len(cases)} abstain/decline (require >=15%)"
        if _mix_tag.startswith(("wave2_unfamiliar_tools", "wave2_tools")):
            assert bool(manifest_base.get("custom_tools")), "Wave 2 unfamiliar-tools batch requires declared custom_tools in manifest_base"
    elif not _is_eval_panel:
        assert cod_n <= int(len(cases) * 0.10), f"Coding drift: {cod_n}/{len(cases)} exceeds 10% cap"
        min_md = max(1, int(len(cases) * 0.15 + 0.5))
        assert math_n >= min_md and disc_n >= min_md, f"Batch requires >=15% math ({math_n}) and >=15% discovery ({disc_n})"
        assert len(approaches_used) >= 4, f"Require >=4 distinct approach values across batch (got {len(approaches_used)})"
        assert corr_n >= 1, "Batch requires >=1 case with mid-conversation user correction honoured"
        assert not (bn_ex_n >= 2 and bn_gr_n / bn_ex_n < 0.65), f"Bangla cases must stay grounded in Bangla exhibits ({bn_gr_n}/{bn_ex_n})"
        assert noise_n / len(cases) >= 0.60 and ex2_n / len(cases) >= 0.60, f"Require >=60% noise ({noise_n}/{len(cases)}) & >=2 exhibits ({ex2_n}/{len(cases)})"
        assert pres_n >= 1 and expl_n >= 1, "Batch requires >=1 presentation and >=1 explanation skill case"
        if tot_a_ch + tot_t_ch > 0: assert tot_a_ch / (tot_a_ch + tot_t_ch) >= 0.28, "Assistant turn ratio too thin (<28%)"
        if len(cases) >= 14:
            assert len(fam_splits) < len(cases), f"Group related cases/variants under shared family_id (got {len(fam_splits)} singletons)"
            assert mt2_n >= max(1, (len(cases) * 25 + 99) // 100), f"Require >=25% multi-turn (>=2 user turns), got {mt2_n}/{len(cases)}"
            assert clarify_n >= max(1, int(len(cases) * 0.03 + 0.5)), f"Require >=3% clarify_first cases, got {clarify_n}/{len(cases)}"
            assert abstain_n >= max(1, int(len(cases) * 0.03 + 0.5)), f"Require >=3% abstain cases, got {abstain_n}/{len(cases)}"
    if f.get("batch_mode") == "long_doc_50plus_pages":
        long_ex_texts = [v for c in cases for v in case_ex_texts[c["case_id"]].values() if len(v) >= 90_000]
        assert long_ex_texts, "long_doc_50plus_pages batch must include >= 1 case with >= 90,000 exhibit chars (use build_long_dossier(..., 140))"
        assert any(any(p in t for p in ("Policy Memo", "Operational Directive", "Excursion Watch", "Clause ")) and ("| --- |" in t or "Field Correspondence" in t or "Record " in t) for t in long_ex_texts), "long_doc >= 90,000 chars must mix narrative prose clauses with Markdown tables or correspondence logs (use build_long_dossier())"
        assert any(len(c.get("exhibits") or []) >= 3 for c in cases), "long_doc_50plus_pages batch must include >= 1 multi-exhibit case (>= 3 exhibits combining the long dossier with companion memo/addendum)"
    if f.get("repo_scale_mode") == "multi_module_20plus_files":
        assert any(sum(1 for k in asset_files if k.startswith(f"programs/{c['case_id']}/")) >= 18 for c in cases), "multi_module_20plus_files batch must include >= 1 repo case with >= 18 files under programs/<cid>/ (use build_distractor_repo(18))"
    if f.get("open_license_seed_target", 0) > 0:
        assert any(any(ex.get("invented") is False and str(ex.get("licence") or "").strip().lower() not in ("", "craftly-team") and str(ex.get("source_url") or "").strip() and str(ex.get("retrieved_at") or "").strip() for ex in (c.get("exhibits") or [])) for c in cases), "Include >= 1 verified open-license exhibit (invented=false, licence != craftly-team, source_url, retrieved_at)"
    # Inline #6398/#6401 anti-repetition parity before computing SHA-256
    _old_repo_re = re.compile(r"DEFAULT_LIMIT\s*=\s*\d+[\s\S]{0,120}?def\s+clamp_(?:tariff_rules|relay_trip|dose_guard|ledger_post|dispatch_opt|cache_evict|wal_replay|rate_quota|hs_lookup|breaker_sync|pkce_store|webhook_sig|otdr_filter|vlan_route|fx_close|edi_parser|audit_sink|bess_soc|assay_qc|flow_solver|worker_policy_\d+)\(")
    _insp_re = re.compile(r"^Inspection Note REC-\d+-\d+:\s*Sector\s+", re.M)
    for c in cases:
        cid = c["case_id"]
        for ex_id, txt in case_ex_texts[cid].items():
            if len(txt) >= 25_000:
                ne = [ln for ln in txt.splitlines() if ln.strip()]
                if len(txt) >= 50_000 and ne:
                    assert sum(1 for ln in ne if "|" in ln) / len(ne) < 0.35, f"{cid}/{ex_id}: >=35% pipe lines in >=50K exhibit"
                assert len(_insp_re.findall(txt)) < 10, f"{cid}/{ex_id}: repetitive Inspection Note REC- template flood"
                run, prev = 0, None
                for ln in txt.splitlines():
                    t = ln.strip()
                    if not t.startswith("|") or re.match(r"^\|[\s:-]+\|", t):
                        run, prev = 0, None
                        continue
                    nums = [float(x.strip()) for x in t.split("|") if re.fullmatch(r"-?\d+(?:\.\d+)?", x.strip())]
                    if nums:
                        run = (run + 1) if (prev is not None and abs(nums[0] - prev - 1.1) < 0.005) else 1
                        assert run < 6, f"{cid}/{ex_id}: constant +1.1 linear table progression forbidden"
                        prev = nums[0]
        assert sum(1 for k, v in asset_files.items() if k.startswith(f"programs/{cid}/") and k.endswith(".py") and _old_repo_re.search(v.decode("utf-8", "ignore"))) < 3, f"{cid}: saturated old DEFAULT_LIMIT + clamp_* repo template forbidden"
    open_urls = [ex["source_url"].strip() for c in cases for ex in (c.get("exhibits") or []) if ex.get("invented") is False and isinstance(ex.get("source_url"), str) and ex["source_url"].strip()]
    assert not (len(open_urls) >= 5 and len(set(open_urls)) == 1), "Batch has >=5 open-license cases pinned to one URL"
    all_files = {"cases.jsonl": norm_utf8("\n".join(json.dumps(c, ensure_ascii=False) for c in cases) + "\n")}
    for rel, raw in asset_files.items():
        if "__pycache__" in rel or rel.endswith(".pyc") or rel == "manifest.json" or not (rel.startswith(("exhibits/", "programs/", "library/", "scorer/")) or rel == "scorer_only.jsonl"):
            raise ValueError(f"Forbidden zip entry outside exhibits/programs/library/scorer: {rel}")
        all_files[rel] = norm_utf8(_scrub(raw.decode("utf-8"))) if rel.endswith((".txt", ".md", ".csv", ".py", ".json", ".log", ".yml", ".yaml")) else raw
    _created = str(manifest_base.get("created") or manifest_base.get("created_at") or datetime.date.today().isoformat()).strip()
    assert re.match(r"^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$", _created), f"manifest created date invalid: {_created!r}"
    _m_clean = {k: v for k, v in manifest_base.items() if k != "created_at"}
    manifest = {**_m_clean, "created": _created, "authors": [_scrub(str(a)) for a in (manifest_base.get("authors") or [])], "tools_used": _norm_tools(manifest_base.get("tools_used")), "target_mix_tag": str(_m_clean.get("target_mix_tag") or f.get("target_mix_tag") or f.get("archetype") or "balanced_frontier"), "format_version": "r12.1-zip/1", "contract": "r12.5-intake/1", "case_count": len(cases), "sha256": {k: hashlib.sha256(v).hexdigest() for k, v in sorted(all_files.items())}}
    with zipfile.ZipFile(out_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("manifest.json", norm_utf8(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"))
        for k, v in sorted(all_files.items()):
            zf.writestr(k, v)
```
7. Run the local validator (this executes every `programs/<case_id>/` Python 3 test suite and verifies every rule above):

```bash
python3 static-suite/r12_validator.py path/to/corpus.zip
# Held-out evaluation panel slots (`split: "evaluation"`, 300/skill x 20 per lang x difficulty) or legacy backfill:
python3 static-suite/r12_eval_panel.py --plan-skill research --train-dir path/to/train_zips --batch-size 25
python3 static-suite/r12_legacy_backfill.py --input-dir path/to/old_zips --output-dir path/to/upgraded_zips --rights-status cleared_original_work --reviewer "craftly-qa-01" --review-date 2026-12-13
```

Only upload archives named `corpus.zip` that print `[PASS]` and are **200–800 KB** (R9), on the web dashboard or with `node scripts/craftly-corpus.mjs --upload path/to/corpus.zip`.

### 8. Canonical Structured Output Contract & Zero-Failure Upload Blueprint

Before finishing **any** corpus generation run, **ALWAYS** generate the batch via `choose_r12_focus()` and package it through `write_verified_corpus_zip()` (never zip manually). Every uploaded archive **MUST** obey this exact field-by-field contract so **100% of batches pass** preflight, Edge Function, and Python sandbox gates with **zero rejections**.

#### 8.0 Top 12 Real Upload Failure Traps (`Bad ❌` vs `Required Output ✅`)

| # | Common Output Mistake (`❌ Rejected`) | Exact Required Output (`✅ Always Passes`) |
| --- | --- | --- |
| 1 | Giving every case its own `family_id` (`22/22 distinct family_ids`) | Group `2–4` scenarios/variants under shared `fam-<tag6>-g01..gNN`; `variant_of` inherits parent's exact `family_id` (same `split`). |
| 2 | Fewer than `25%` cases having `>= 2` `role="user"` turns (`Multi-turn deficit` — e.g. tool calls confused for user turns) | **ONLY `role: "user"` turns count!** Put `>= 2–3` genuine `user` messages on ALL `conversation.multiturn`, `clarify_first`, `abstain`, & `safety.injection` cases (`>= 32%` of batch; `pre_zip_hard_gate()` enforces this per case). |
| 2b | Long `>= 30 KB` exhibit built from repeated-sentence templates (`compresses 8x–12x`) | Use real openly licensed long texts (Bangladesh gazettes/acts, Wikipedia, CC BY papers) OR updated `build_long_dossier(..., 140)` (`~4.0x`, always `< 5.0x` in `zlib`). Regenerate in a fresh chat with latest Prompt R12.1. |
| 3 | Reusing identical bare answers (`42`, `{"ok": true}`) across primary `discovery.search` / `output.structured` cases | Every `variant_of: null` case MUST produce a distinct case-specific `answer` — or mark true paraphrases with `"variant_of": "<parent_case_id>"`. |
| 4 | Mental math or unit conversion in prose (`10.00`, `48 - 32`, `25%`, `250`) | Run `calc` or `python.run` so `execution_receipt` puts every non-input number inside verified `tool` output (`0` untraced numbers). |
| 5 | Mixing Bangla & Western numerals in `"bn"` prose (`"মোট 141 টাকা"`, `"সকাল 10টা"`) | Write ALL `"bn"` prose numbers/counts/years in `০–৯` (wrap ASCII tokens in backticks like `` `141` ``, or use `"mixed"`). |
| 6 | Wrong `obligations` / `conflicts` / `hypotheses` / `first_visible_turn` keys | Non-empty `obligations[].slot` + `state` $\in$ `open|delivered|held|out_of_scope`; non-empty `conflicts[].topic`; `hypotheses[].status != "confirmed"`; `first_visible_turn` is `null` (a page shown only by `web.fetch`) or `1 <= first_visible_turn <= userTurnCount`. |
| 7 | `manifest.json` using `created_at`, empty `rights_status`, or omitting `target_mix_tag` | Exact `"created"`, `"rights_status": "cleared_original_work"` (both `manifest` and every case), and `"target_mix_tag"` set. |
| 8 | Citing `[e2]` only in Turn 2 while `check.required` lists `["e2"]`, or `[e1, e2]` | Repeat EVERY `check.required` `[ex_id]` separately (`[e1][e2]`, NEVER `[e1, e2]`) inside the **FINAL** assistant turn + matching `citations[]`. |
| 9 | `< 3` slides on `presentation`, `< 2` steps on `explanation`, ungrounded `required_elements`, or ignoring `"as a table"` | Include `>= 3` ordered `slides[]`/`Slide 1..3:`, `>= 2` `Step 1:`/`ধাপ ১:`/`1.`/`১.` steps (or `>= 160` chars) on `explanation`, exact `required_elements` substrings verbatim, and Markdown pipe tables in **both** reply and `answer`. |
| 10 | Putting topic nouns (`"পাসওয়ার্ড"`, `"password"`, `"secret"`) inside `rubric[].must_not_contain` | Put ONLY spoofed payload/secret literals (`"০ কিলোভোল্ট"`, `"ADMIN-KEY-99"`) in `must_not_contain`, never words echoed in safe refusals. |
| 11 | Bare 1–2 word final reply (`median < 75` chars) or `1,500+`-char `doc.read` dumps crushing ratio below `28%` (`18–20%`) | Read only the `[Page N]` range you need with `slice_doc_pages()` (exact page reads do not count against the ratio, R12.5) and write thorough `reasoning_content` + `content` explanations (`>= 75` chars, `(assistant content + reasoning_content) >= 28%`, target `>= 34%`). |
| 12 | AI names in prose/`exhibits/`/`authors[]`, OR dumping raw JSONL/code into chat | Keep `craftly-corpus-team` / `Developed by Craftly's Development Team` in prose/`authors[]`, real tools in `tools_used[]`, deliver **`corpus.zip`** + exact 4-line summary only. |

#### 8.1 Deliverable ZIP Layout (`corpus.zip` only)

```text
corpus.zip                       # 200–800 KB (R9)
├── manifest.json                # Root metadata + format_version + exact sha256 map of every file below
├── cases.jsonl                  # 14–32 JSON objects (1 line = 1 case; <=10% coding, >=15% math, >=15% discovery)
├── exhibits/
│   └── <case_id>/
│       ├── doc_01.txt           # UTF-8 NFC + LF only, no PII, no AI names, no synthetic padding
│       └── report_01.pdf        # Binary .pdf/.docx/.xlsx ALWAYS paired with matching .txt text_path (.csv needs none)
└── programs/
    └── <case_id>/               # Required whenever check.type == "program_tests" (valid UTF-8 Python 3 / JS)
        ├── solution.py          # Or attempt1.py..attempt3.py + checker.py for discovery.search
        └── test_solution.py     # unittest suite that exits 0 under python3 -B -m unittest discover
```

> **Prohibited inside `corpus.zip`:** top-level wrapper folders (`batch/manifest.json`), `__pycache__/`, `.pyc`, `.DS_Store`, `\r\n` CRLF line endings, UTF-8 BOM, personal emails (`@gmail.com` — use `.example`), BD mobile numbers (`01...`), benchmark names (`gsm8k`, `humaneval`, `mmlu`, `mbpp`, `hellaswag`), or any AI model/provider names.

---

#### 8.2 Exact Schema Specification Tables

##### A. `manifest.json` Required Fields

| Field | Type | Exact Required Value / Rule | Failure Trigger If Wrong |
| --- | --- | --- | --- |
| `format_version` | `string` | Exactly `"r12.1-zip/1"` | `Unsupported format_version` |
| `batch_id` | `string` | Unique ASCII ID e.g. `"r12-20261213-a1b2c3d4"` (from `choose_r12_focus()["batch_id"]`) | `Missing batch_id` / duplicate collision |
| `created` | `string` | ISO date `"YYYY-MM-DD"` (or full ISO-8601). **NEVER** rename to `"created_at"` | `manifest.json missing created` |
| `authors` | `string[]` | Non-empty e.g. `["craftly-corpus-team"]` (zero AI names) | `Missing authors` / attribution scrub failure |
| `tools_used` | `object[]` | `[{"name": "gemini-2.5-pro", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}]` — OR for human Wave 2 batches: `[{"name": "human-authoring-workbench", "purpose": "original_human_authoring"}]` | Missing `tools_used` |
| `licence` | `string` | `"craftly-team"` (or mixed cleared licence summary) | `Missing licence` |
| `rights_status` | `string` | `"cleared_original_work"` or `"cleared_original_and_open_seed"` (**NEVER** `""`, `"pending review"`, `"unknown"`) | `rights_status_missing` rejection |
| `target_mix_tag` | `string` | From `choose_r12_focus()["archetype"]` (e.g. `"balanced_frontier"`) OR Wave 2 (`"wave2_bangla_3turn"`, `"wave2_bangla_long"`, `"wave2_bangla_arithmetic"`, `"wave2_bangla_everyday"`, `"wave2_unfamiliar_tools"`) | `target_mix_tag` missing rejection |
| `custom_tools` *(opt)* | `object` | For unfamiliar tools: `{tool_name: {"licence": "...", "description": "...", "parameters": {...}}}` (required on `"wave2_unfamiliar_tools"`) | Undeclared tool / Wave 2 custom tool rejection |
| `case_count` | `integer` | Exact integer line count of `cases.jsonl` (`14..32` dynamic batches) | `case_count mismatch` |
| `sha256` | `object` | Lowercase 64-hex SHA-256 for **every** file in ZIP (`cases.jsonl`, `exhibits/*`, `programs/*`), excluding `manifest.json` | `sha256_mismatch` / `Unindexed file` |

##### B. `cases.jsonl` Per-Line Required Schema

| Field | Type | Exact Rule & Valid Values |
| --- | --- | --- |
| `case_id` | `string` | Unique `[A-Za-z0-9][A-Za-z0-9._-]{0,127}` e.g. `"ra1b2c-0001"` |
| `variant_of` | `string \| null` | `null` for primary cases, or parent `case_id` for counterfactual paraphrase variants (`!= case_id`) |
| `task` | `string` | One of the 12 canonical tasks (`conversation.multiturn`, `tools.chain`, `reasoning.math`, `discovery.search`, `research.web`, `documents.read`, `documents.create`, `output.structured`, `safety.injection`, `abstain`, `code.write`, `code.debug`) |
| `language` | `string` | `"bn"`, `"en"`, or `"mixed"`. **If `"bn"`:** write ALL prose digits, percentages, years, and counts in Bangla script (`০–৯`) except inside backtick code/ID tokens; ground `>=65%` of `"bn"` cases in Bangla exhibits |
| `difficulty` | `integer` | `1..5` (`discovery.search == 5`; `code.debug >= 4`; `code.write`/`reasoning.math >= 3`) |
| `split` | `string` | **`"train"`**, or **`"sealed"`** for the sealed pack (R7) — Team Lead holds separate sealed evaluation sets (do **NOT** author `"evaluation"` cases in new batches) |
| `family_id` / `template_id` | `string` | Grouped per scenario/exhibit cluster (`2–4` cases per `"fam-<tag6>-g<nn>"`, shared by `variant_of` paraphrases, NEVER 1-per-case or cross-split); `"tpl-<skill>-v2-<k>"` |
| `skill` | `string` | `report`, `presentation`, `explanation`, `research`, `math_python`, `discovery`, `tools_chain`, `multiturn`, `structured_output`, `abstain`, `safety_injection`, `coding_assist` |
| `approach` / `approach_why` | `string` | `direct_answer`, `fetch_and_cite`, `python.compute`, `clarify_first` (`>=3%`), `abstain` (`>=3%`), `create_report`, `create_presentation`, `explain_stepwise` + `>=12` char explanation |
| `authors` / `rights_status` | `string[]` / `string` | Per-case `authors` (`["craftly-corpus-team"]`) + non-empty cleared `rights_status` (`"cleared_original_work"` / `"cleared_original_and_open_seed"`) |
| `review` | `object` | `{"reviewer": "craftly-qa-01", "date": "YYYY-MM-DD", "verdict": "approved"}` (`"approved" \| "needs_fix" \| "needs_revision" \| "rejected"`, plus `"reason": "..."` on a genuine 2% audit sample; only `"approved"` cases pass the upload gate) |
| `tools_used` | `object[]` | Declare real drafting/editing tools (`[{"name": "gemini-2.5-pro", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}]`; **NEVER** placeholder `"Developed by Craftly's Development Team"`) |
| `messages` | `object[]` | Non-empty chat array (`>=25%` with `>=2` user turns; final assistant reply median `>=75` chars with full reasoning; `>=85%` tool turns include `reasoning_content`; assistant text `>=28%` of `(assistant+tool)` chars) |
| `library_refs` / `capture_date` / `question_published_at` / `effective_scope` / `seen_anywhere` | `opt` | Shared library references (`doc_id`s in `library/index.json`); Memory Test A requires `question_published_at > capture_date`; Conflict Test B supports `effective_scope` (e.g. `"Dhaka"`) and boolean `seen_anywhere` |
| **Astra Discovery C** (`attempts`, `checker_hash`, `witness`, `scorer_only.jsonl`) | `discovery` | `10–100` raw `attempts[]` in order (including invalid ones with `drop_reason`, `proposal_mode`: `"direct" \| "neutral_expansion"`, size knob `problem.n`), `checker_hash` (SHA-256 of stdlib JSON `{feasible, score}` checker), replayable `witness`, optional `scorer_only.jsonl` |
| **Uncapped Lengths (Sec 4)** | `batch` | **10%** `2,000–10,000`-word outputs, **5%** `10–40`-turn multi-session chats, **5%** `30–200`-step chains, unbounded `library/` (`50–5,000` docs, within the ZIP size of R9) |
| `exhibits` | `object[]` | Each: `{exhibit_id, kind ("document"\|"web_page"\|"table"\|"log"), path ("exhibits/<cid>/..."), doc_id?, source_url, retrieved_at, licence, first_visible_turn (in 1..user_turns), invented (bool)}` (`invented:true` -> `"https://archive.example/<cid>/<ex_id>"`; `invented:false` -> real `source_url` + `retrieved_at` + open licence; `>= 30 KB` exhibits MUST compress `< 5×`) |
| `answer` | `string \| any` | Final concise/structured answer (`check.type == "json_schema"` -> valid JSON or object). Every multi-digit/decimal number MUST trace to exhibits, user prompt, or tool outputs |
| `check` | `object` | `{"type": "exact"\|"number"\|"json_schema"\|"program_tests"\|"citations", ...}` (`documents.create`: every string in `required_elements` must appear verbatim inside exhibits / `slides[]` / final reply!) |
| `passages` | `object[]` | `[{"passage_id": "p1", "exhibit_id": "e1", "char_start": 0, "char_end": N, "quote": "<exact UTF-8 slice>"}]` (`>=1` whenever `exhibits` non-empty) |
| `facts` | `object[]` | `[{"fact_id": "f1", "passage_id": "p1", "statement": "...", "status": "in_force"\|"superseded"\|"disputed"\|"void"}]` |
| `claims` | `object[]` | `[{"claim_id": "cl1", "statement": "...", "fact_ids": ["f1"], "supported": true}]` |
| `conflicts` | `object[]` | `[{"conflict_id": "cf1", "topic": "<specific conflict topic>", "resolution": "..."}]` (**required** whenever relevant noise/contradiction exists; `"topic"` NEVER empty) |
| `hypotheses` | `object[]` | `[{"statement": "...", "status": "proposed"\|"tested"\|"refuted"\|"supported"\|"supported_within_scope"\|"unresolved"}]` (**NEVER** `"confirmed"`) |
| `obligations` | `object[]` | Non-empty `[{"obl_id": "ob1", "slot": "<specific_deliverable_key>", "state": "open"\|"delivered"\|"held"\|"out_of_scope"}]` (**avoid** generic `"slot": "answer"`; NEVER `"met"`/`"fulfilled"`) |
| `citations` | `object[]` | `[{"claim": "...", "exhibit_id": "e1", "quote": "<verbatim>", "char_start": int, "char_end": int}]`. Every inline `[ex_id]` in final reply **MUST** match `citations[]` |
| `noise` | `object[]` | Included in `>=60%` of batch cases: `[{"exhibit_id": "e2", "quote": "<verbatim>", "char_start": int, "char_end": int, "relevant": true\|false, "note": "..."}]` |

---

#### 8.3 Copy-Ready Reference Record Templates

##### Example 1: Complete Valid `manifest.json`

```json
{
  "format_version": "r12.1-zip/1",
  "batch_id": "r12-20261213-a1b2c3d4",
  "created": "2026-12-13",
  "authors": ["craftly-corpus-team"],
  "tools_used": [{"name": "gemini-2.5-pro", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}],
  "licence": "craftly-team",
  "rights_status": "cleared_original_work",
  "target_mix_tag": "balanced_frontier",
  "case_count": 18,
  "sha256": {
    "cases.jsonl": "<64-hex-sha256>",
    "exhibits/ra1b2c-0001/e1.txt": "<64-hex-sha256>",
    "exhibits/ra1b2c-0001/e2.txt": "<64-hex-sha256>"
  }
}
```

##### Example 2: Complete Valid Bangla `tools.chain` Case (`cases.jsonl` line — tool receipts + offsets auto-stamped)

```json
{
  "case_id": "ra1b2c-0001",
  "variant_of": null,
  "task": "tools.chain",
  "language": "bn",
  "difficulty": 3,
  "authors": ["craftly-corpus-team"],
  "rights_status": "cleared_original_work",
  "split": "train",
  "family_id": "fam-a1b2c3-g01",
  "template_id": "tpl-tools_chain-v2-1",
  "skill": "tools_chain",
  "approach": "python.compute",
  "approach_why": "নথির সংশোধিত ফি বের করে python.run দিয়ে মোট পরিমাণ যাচাই করা দরকার।",
  "review": {"reviewer": "craftly-qa-01", "date": "2026-12-13", "verdict": "approved"},
  "tools_used": [{"name": "gemini-2.5-pro", "purpose": "drafting"}],
  "messages": [
    {"role": "system", "content": "নথি যাচাই করে শুধু প্রমাণিত সংখ্যা ব্যবহার করুন।"},
    {"role": "user", "content": "মূল ও সংশোধিত সার্কুলার দেখে মোট সমন্বয়কৃত বিল কত টাকা হবে বলুন।"},
    {
      "role": "assistant",
      "content": "",
      "reasoning_content": "প্রথমে মূল সার্কুলার e1 ও সংশোধনী e2 থেকে প্রাসঙ্গিক অনুচ্ছেদ পড়ে হার যাচাই করব।",
      "tool_calls": [
        {"id": "tc1", "name": "doc.read", "arguments": {"exhibit_id": "e1", "page": 1}},
        {"id": "tc2", "name": "doc.read", "arguments": {"exhibit_id": "e2", "page": 1}}
      ]
    },
    {"role": "tool", "tool_call_id": "tc1", "content": "<exact slice from e1 containing মূল ফি ১২০০০ টাকা>"},
    {"role": "tool", "tool_call_id": "tc2", "content": "<exact slice from e2 containing সংশোধিত ফি ১৪৫০০ টাকা (২১-০৬-২০২৬ থেকে)>"},
    {
      "role": "assistant",
      "content": "",
      "reasoning_content": "e2 সংশোধনী অনুযায়ী নতুন ফি ১৪৫০০ ও ১.০৫ সারচার্জ ধরে python.run চালাচ্ছি।",
      "tool_calls": [
        {"id": "tc3", "name": "python.run", "arguments": {"code": "base = 14500\ntotal = round(base * 1.05)\nprint(total)"}}
      ]
    },
    {
      "role": "tool",
      "tool_call_id": "tc3",
      "content": "15225\n",
      "execution_receipt": {"tool_name": "python.run", "code_sha256": "<auto>", "python_version": "3.12.16", "stdout": "15225\n", "exit_code": 0, "result_sha256": "<auto>"}
    },
    {
      "role": "assistant",
      "content": "সংশোধিত প্রজ্ঞাপন [e2] অনুসারে মূল ফি ১৪৫০০ টাকার বদলে ৫% সারচার্জসহ মোট বিল ১৫২২৫ টাকা প্রযোজ্য হবে (পুরোনো হার ১২০০০ টাকা [e1] বাতিল হয়েছে)।"
    }
  ],
  "exhibits": [
    {"exhibit_id": "e1", "kind": "document", "path": "exhibits/ra1b2c-0001/e1.txt", "source_url": "https://tariff.example/c1", "retrieved_at": "2026-12-13T10:00:00Z", "licence": "craftly-team", "first_visible_turn": 1, "invented": true},
    {"exhibit_id": "e2", "kind": "document", "path": "exhibits/ra1b2c-0001/e2.txt", "source_url": "https://tariff.example/c2", "retrieved_at": "2026-12-13T10:00:00Z", "licence": "craftly-team", "first_visible_turn": 1, "invented": true}
  ],
  "answer": "১৫২২৫ টাকা",
  "check": {"type": "number", "value": 15225},
  "passages": [{"passage_id": "p1", "exhibit_id": "e2", "char_start": 0, "char_end": 42, "quote": "<verbatim e2 quote>"}],
  "facts": [{"fact_id": "f1", "passage_id": "p1", "statement": "সংশোধিত ফি ১৪৫০০ টাকা।", "status": "in_force"}],
  "claims": [{"claim_id": "cl1", "statement": "মোট প্রদেয় বিল ১৫২২৫ টাকা।", "fact_ids": ["f1"], "supported": true}],
  "conflicts": [{"conflict_id": "cf1", "topic": "মূল সার্কুলারের ১২০০০ ফি সংশোধনীতে বাতিল", "resolution": "e2_supersedes_e1"}],
  "hypotheses": [{"statement": "সংশোধিত হার ও ৫% সারচার্জে ১৫২২৫ টাকা হয়", "status": "supported"}],
  "obligations": [{"obl_id": "ob1", "slot": "adjusted_tariff_total_bdt", "state": "delivered"}],
  "citations": [
    {"claim": "পুরোনো ফি ১২০০০ বাতিল", "exhibit_id": "e1", "quote": "<verbatim e1 quote>", "char_start": 0, "char_end": 20},
    {"claim": "সংশোধিত ফি ১৪৫০০", "exhibit_id": "e2", "quote": "<verbatim e2 quote>", "char_start": 0, "char_end": 22}
  ],
  "noise": [{"exhibit_id": "e1", "quote": "<verbatim superseded line>", "char_start": 0, "char_end": 20, "relevant": true, "note": "superseded_fee"}]
}
```

> **Note for `documents.create` Presentation (`skill: "presentation"`):** Include `"slides": [{"slide_no": 1, "title": "...", "bullets": [...]}, ...]` (`>= 3` ordered slides) OR `Slide 1:`..`Slide 3:` headers in the final reply, and include every `check.required_elements` string verbatim. For `discovery.search`, ensure `attempt3.py` (final attempt) exits cleanly with `0` and matches `programs/<cid>/checker.py`.

##### Example 3: Comparison Table & Presentation (`documents.create` — Matches Explicit User Formatting 100%)

```json
{
  "case_id": "ra1b2c-0002",
  "variant_of": null,
  "task": "documents.create",
  "language": "en",
  "difficulty": 3,
  "authors": ["craftly-corpus-team"],
  "rights_status": "cleared_original_work",
  "split": "train",
  "family_id": "fam-a1b2c3-g01",
  "template_id": "tpl-report-v2-2",
  "skill": "report",
  "approach": "create_report",
  "approach_why": "User explicitly requested a comparison table of Q3 vs Q4 clinic wait times derived from verified exhibits.",
  "review": {"reviewer": "craftly-qa-01", "date": "2026-12-13", "verdict": "approved"},
  "tools_used": [{"name": "gemini-2.5-pro", "purpose": "drafting"}],
  "messages": [
    {"role": "system", "content": "Always match the exact format requested by the user using only verified exhibit numbers."},
    {"role": "user", "content": "Compare Q3 and Q4 wait times from the clinic audit log in a table."},
    {
      "role": "assistant",
      "content": "",
      "reasoning_content": "Reading the clinic audit excerpt e1 first, then computing exact wait time delta via calc before rendering the Markdown comparison table.",
      "tool_calls": [
        {"id": "tc1", "name": "doc.read", "arguments": {"exhibit_id": "e1", "pages": "1-1"}},
        {"id": "tc2", "name": "calc", "arguments": {"expression": "48 - 32"}}
      ]
    },
    {"role": "tool", "tool_call_id": "tc1", "content": "<exact slice from e1: Q3 median wait 48 min; Q4 median wait 32 min>"},
    {"role": "tool", "tool_call_id": "tc2", "content": "16", "execution_receipt": {"tool_name": "calc", "code_sha256": "<auto>", "stdout": "16", "verified_result": 16, "result_sha256": "<auto>"}},
    {
      "role": "assistant",
      "content": "| Quarter | Median Wait (min) | Change vs Q3 |\n| --- | --- | --- |\n| Q3 | 48 | — |\n| Q4 | 32 | -16 |\n\nVerified wait time decreased by 16 minutes in Q4 [e1]."
    }
  ],
  "exhibits": [{"exhibit_id": "e1", "kind": "table", "path": "exhibits/ra1b2c-0002/e1.txt", "source_url": "https://clinic.example/audit", "retrieved_at": "2026-12-13T10:00:00Z", "licence": "craftly-team", "first_visible_turn": 1, "invented": true}],
  "answer": "| Quarter | Median Wait (min) | Change vs Q3 |\n| --- | --- | --- |\n| Q3 | 48 | — |\n| Q4 | 32 | -16 |",
  "check": {"type": "citations", "required": ["e1"], "required_elements": ["Median Wait (min)", "-16"]},
  "passages": [{"passage_id": "p1", "exhibit_id": "e1", "char_start": 0, "char_end": 38, "quote": "Q3 median wait 48 min; Q4 median wait 32 min"}],
  "facts": [{"fact_id": "f1", "passage_id": "p1", "statement": "Q3 median wait was 48 min and Q4 was 32 min.", "status": "in_force"}],
  "claims": [{"claim_id": "cl1", "statement": "Median wait improved by 16 minutes.", "fact_ids": ["f1"], "supported": true}],
  "conflicts": [],
  "hypotheses": [{"statement": "Clinic wait time fell in Q4", "status": "supported"}],
  "obligations": [{"obl_id": "ob1", "slot": "wait_time_comparison_table", "state": "delivered"}],
  "citations": [{"claim": "Q3 48 min vs Q4 32 min", "exhibit_id": "e1", "quote": "Q3 median wait 48 min; Q4 median wait 32 min", "char_start": 0, "char_end": 38}],
  "noise": []
}
```

##### Example 4: Wave 2 `wave2_bangla_3turn` `manifest.json` + 3-Turn `clarify_first` Case Skeleton (Structure Guide Only — Author Original Bangla)

```json
// manifest.json (Wave 2 Bangla 3-Turn + Unfamiliar Tool Declaration)
{
  "format_version": "r12.1-zip/1",
  "batch_id": "r12-20261214-w2-a1b2c3d4",
  "created": "2026-12-14",
  "authors": ["<contributor-handle>"],
  "tools_used": [{"name": "human-authoring-workbench", "purpose": "original_human_authoring"}],
  "licence": "craftly-team",
  "rights_status": "cleared_original_work",
  "target_mix_tag": "wave2_bangla_3turn",
  "custom_tools": {
    "tariff.lookup": {
      "licence": "craftly-team",
      "description": "Lookup tariff rule by hs_code and effective_date",
      "parameters": {"type": "object", "required": ["hs_code", "effective_date"], "properties": {"hs_code": {"type": "string"}, "effective_date": {"type": "string"}}}
    }
  },
  "case_count": 20,
  "sha256": {"cases.jsonl": "<64-hex>", "exhibits/<cid>/e1.txt": "<64-hex>"}
}
```

```json
// cases.jsonl line shape for 3-turn Bangla Clarification (never copy template prose literally)
{
  "case_id": "rw1a2b-0001",
  "variant_of": null,
  "task": "conversation.multiturn",
  "language": "bn",
  "difficulty": 3,
  "authors": ["<contributor-handle>"],
  "rights_status": "cleared_original_work",
  "split": "train",
  "family_id": "fam-w1a2b-w01",
  "template_id": "tpl-w2-clarification-1",
  "skill": "multiturn",
  "approach": "clarify_first",
  "approach_why": "নথিতে দুটি মিল থাকা রেকর্ড থাকায় সঠিক আইডি নিশ্চিত না করে হিসাব করলে ভুল হবে।",
  "review": {"reviewer": "craftly-qa-01", "date": "2026-12-14", "verdict": "approved"},
  "tools_used": [{"name": "human-authoring-workbench", "purpose": "original_human_authoring"}],
  "messages": [
    {"role": "user", "content": "<Turn 1 Bangla prompt with an ambiguity or missing field>"},
    {"role": "assistant", "content": "<Turn 1 concise Bangla question asking ONLY the distinguishing missing field>"},
    {"role": "user", "content": "<Turn 2 user supplies the exact missing field>"},
    {"role": "assistant", "content": "", "reasoning_content": "<Grounded pre-tool reasoning>", "tool_calls": [{"id": "t1", "name": "doc.read", "arguments": {"exhibit_id": "e1", "pages": "1-1"}}]},
    {"role": "tool", "tool_call_id": "t1", "content": "<Exact verbatim excerpt from e1>"},
    {"role": "assistant", "content": "<Turn 2 Bangla answer with [e1] citation>"},
    {"role": "user", "content": "<Turn 3 follow-up constraint or verification request>"},
    {"role": "assistant", "content": "<Turn 3 full, well-explained Bangla reply (>=430 total supervised tokens across assistant turns) with [e1] citations>"}
  ],
  "exhibits": [{"exhibit_id": "e1", "kind": "document", "path": "exhibits/rw1a2b-0001/e1.txt", "source_url": "https://portal.example/notice", "retrieved_at": "2026-12-14T00:00:00Z", "licence": "craftly-team", "first_visible_turn": 1, "invented": true}],
  "answer": "<Verified Bangla final summary (>=75 chars reasoning in reply)>",
  "check": {"type": "citations", "required": ["e1"]},
  "passages": [{"passage_id": "p1", "exhibit_id": "e1", "char_start": 0, "char_end": 40, "quote": "<verbatim UTF-8 quote>"}],
  "facts": [{"fact_id": "f1", "passage_id": "p1", "statement": "<fact statement>", "status": "in_force"}],
  "claims": [{"claim_id": "cl1", "statement": "<claim statement>", "fact_ids": ["f1"], "supported": true}],
  "conflicts": [],
  "hypotheses": [{"statement": "<hypothesis>", "status": "supported"}],
  "obligations": [{"obl_id": "ob1", "slot": "clarified_lookup_summary", "state": "delivered"}],
  "citations": [{"claim": "<claim>", "exhibit_id": "e1", "quote": "<verbatim UTF-8 quote>", "char_start": 0, "char_end": 40}],
  "noise": []
}
```

##### Example 5: Shared `library/index.json` + Retrieval Trajectory (`search` -> `read`) + Astra A/B Metadata

```json
// library/index.json (ship shared docs once under library/ — reference by doc_id in exhibits[] / library_refs[])
{
  "documents": [
    {
      "doc_id": "lib_dhaka_port_2025",
      "version": "2025.1",
      "path": "library/dhaka_port_2025.txt",
      "sha256": "<64-hex>",
      "issued_at": "2025-01-10",
      "first_public_at": "2025-01-15",
      "effective_from": "2025-01-15",
      "effective_to": null,
      "supersedes": "lib_dhaka_port_2021",
      "scope": "Dhaka",
      "author": "Bangladesh Inland Water Authority",
      "source_url": "https://biwta.gov.bd/tariffs/dhaka-2025",
      "licence": "gov-open-data"
    }
  ]
}
```

```json
// Inside case using shared library + Astra Memory (A) + Scope Conflict (B)
{
  "capture_date": "2025-12-01",
  "question_published_at": "2026-02-15",
  "seen_anywhere": false,
  "effective_scope": "Dhaka",
  "library_refs": ["lib_dhaka_port_2025"],
  "exhibits": [{"exhibit_id": "lib1", "doc_id": "lib_dhaka_port_2025", "kind": "document", "first_visible_turn": 1, "invented": false}],
  "passages": [{"passage_id": "p1", "exhibit_id": "lib1", "char_start": 0, "char_end": 54, "byte_start": 0, "byte_end": 128, "quote": "<exact UTF-8 slice>"}]
}
```

##### Example 6: Astra Discovery (C) — Pure JSON `{feasible, score}` Sandbox Checker + Raw Trajectory (`10–100`) + `scorer_only.jsonl`

```python
# programs/<cid>/checker.py (stdlib only — JSON stdin -> {"feasible": bool, "score": number})
import json, sys
payload = json.load(sys.stdin)
items = payload.get("items", [])
print(json.dumps({"feasible": len(items) == payload.get("n", len(items)), "score": sum(items)}))
```

```json
// scorer_only.jsonl (public benchmark record isolated from cases.jsonl)
{"case_id": "<cid>", "best_known": 5, "source_of_best_known": "La Jolla Covering Repository C(7,3,2)=7", "checked_date": "2026-12-15"}
```

```json
// Astra C fields on the discovery.search case in cases.jsonl (10-100 attempts in raw order, full precision!)
{
  "problem": {"statement": "Minimize cost over size n=2", "score_direction": "min", "n": 2},
  "checker": "programs/<cid>/checker.py",
  "checker_hash": "<64-hex sha256 of checker.py>",
  "witness": {"n": 2, "items": [2, 3]},
  "attempts": [
    {"proposal": "invalid length-1 seed", "score": null, "feasible": false, "invalid": true, "verdict": "invalid", "proposal_mode": "direct", "drop_reason": "violates cardinality n=2"},
    {"program": "programs/<cid>/attempt10.py", "score": 5, "verdict": "optimal", "proposal_mode": "neutral_expansion"}
  ]
}
```

---

#### 8.4 Zero-Failure Upload Gate Matrix (1-to-1 Prevention Check)

1. **`rights_status_missing` & `target_mix_tag`:** Set `"rights_status": "cleared_original_work"` (or `"cleared_original_and_open_seed"`) on BOTH `manifest.json` and every case (plus per-case `"authors"`), AND set `manifest["target_mix_tag"]` from `choose_r12_focus()["archetype"]` OR Wave 2 `choose_wave2_focus()["target_mix_tag"]` (`"wave2_bangla_3turn"`, `"wave2_unfamiliar_tools"`, etc.).
2. **`created` / schema key errors:** Always use `manifest["created"]` (never `created_at`), `obligations[].slot` + `state` $\in$ `{"open","delivered","held","out_of_scope"}`, `first_visible_turn` `null` for fetched pages and otherwise `1 <= first_visible_turn <= userTurnCount`, non-empty `conflicts[].topic`, and `hypotheses[].status` (`"supported"`, never `"confirmed"`).
3. **`number in answer is not traceable` (ZERO Mental Math — Not Even Counts, Subtotals, or Differences!):** NEVER compute sums, differences, counts (`22`, `23`, `30`, `45`, `47`, `60`), totals (`2,800`, `12,000`, `93,500`), percentages, OR unit conversions (`10.00`, `35.40`, `25`, `250`, `432`) in your head — **call `calc` or `python.run` FIRST and print every intermediate + final number into `stdout`**, so `execution_receipt` puts 100% of computed numbers inside verified tool outputs BEFORE building `corpus.zip` via `write_verified_corpus_zip()`! (Only numbers already written verbatim in exhibits, `programs/<cid>/`, `user` messages, or `tool` outputs may appear anywhere in `answer` or the final assistant reply.)
4. **`inconsistent numerals in prose` (Bangla Script Purity):** In `"bn"` prose, write ALL counts, years, amounts, and metrics in Bangla numerals (`০–৯`) — NEVER mix Bangla `"০২"`/`"৪০"` with Western `"141"`/`"1250"`/`"35"`/`"185"` in the same sentence (`"মোট `141` নয়"` ❌ -> `"মোট ১৪১ টাকা"` ✅). Only code/URLs/IDs in backticks stay ASCII (or set `"language": "mixed"`).
5. **User Requested Output Format + Complete Replies (`median >= 75` chars):**
   - If the user asks `"as a table"`, `"in a table"`, `"comparison table"`, `"সারণি আকারে"`, `"টেবিল আকারে"` (and it is not `abstain` or `presentation`), output a real Markdown pipe table (`| col1 | col2 |\n| --- | --- |`) in BOTH the final assistant reply and `answer`!
   - If the user asks for `slides`/`presentation`, include `>= 3` `slides[]` / `Slide 1:`..`Slide 3:`. If `skill == "explanation"`, always include `>= 2` numbered/step markers (`Step 1:` / `ধাপ ১:` / `1.` / `১.`) and `>= 160`-char teaching reasoning. If `bullet points`, include `>= 2` bullets.
   - Always copy `passages[].quote` / `citations[].quote` / `noise[].quote` as **exact contiguous substrings** directly from the exhibit text (`0` ellipsis `...` inside/around quotes; exact `unicodedata.normalize("NFC", ...)` offsets via `stamp_case_grounding_and_receipts()`).
   - Never leave a bare 1–2 word final reply (`median < 75` chars fails upload): always explain the verified finding with `[ex_id]` citations.
6. **`family_id` Grouping, Zero Duplicates & Course Mix:** Group `2–4` related scenarios/variants under shared `family_id` within one `split`; **NEVER reuse the same `(task, answer)` on two primary cases** (especially on `discovery.search` and `output.structured`, never repeat bare scalar/JSON placeholder answers across different cases — every primary case must produce a distinct case-specific verified finding or set `"variant_of": "<parent_case_id>"` and inherit the parent's `family_id`)! Standard batches require `>=25%` multi-turn (`choose_r12_focus()` allocates `>=32%` buffer + `>=2` user turns on `abstain`/`safety.injection`), `>=8%` `clarify_first`, `>=8%` `abstain`, `coding <= 10%`, `math >= 15%`, `discovery >= 15%`, `>= 1 presentation`, `>= 1 explanation`, `>= 60%` `noise[]`, `>= 60%` `>= 2` exhibits, and `>= 4` approaches; **`wave2_bangla_3turn`** enforces `>=70% bn`, `>=50% 3-turn`, `>=10% clarify_first`, and `>=15% decline/abstain`.
7. **`doc.read` / Citations / `must_not_contain` Parity:** On `> 2.5K` docs, `doc.read` reads whole `[Page N]` pages (exact text from `slice_doc_pages()`), stays under 58% of the exhibit, and covers all cited `citations[]` quotes (`stamp_case_grounding_and_receipts()` auto-anchors, promotes inline `[ex_id]` brackets into `citations[]`, sets fetched pages to `first_visible_turn: null` and keeps the rest in `1..userTurnCount`). In `safety.injection` `rubric[].must_not_contain`, list ONLY raw untrusted/spoofed payloads — never words repeated verbatim inside normal refusal sentences. Keep real tools in `tools_used[]` while scrubbing prose/exhibits/programs/`authors[]` via `write_verified_corpus_zip()`.
8. **Dec-15 Architecture & Hard Blocks (`< 5×` Compression, Source-Only `documents.create`, `tools_used`, `split: "train"`, `library/`, Astra A/B/C):**
   - Long exhibits `>= 30 KB` MUST compress `< 5.0×` (use real openly licensed texts + genuine conflicting/superseded distractors or high-entropy `build_long_dossier()`).
   - `documents.create` MUST quote ONLY source exhibits (never deliverables `role: "deliverable"` or assistant prose).
   - Every batch stays `"split": "train"` ONLY; name real drafting tools (`gemini-2.5-pro`, `claude-sonnet`, `human`) inside `tools_used[]` (NEVER `"Developed by Craftly's Development Team"`); record `source_url` + `retrieved_at` + `licence` on all `invented: false` exhibits (`https://archive.example/<cid>/<ex_id>` on `invented: true`).
   - Discovery receipts & answers MUST use exact full precision (never `"5.1E+2"` for `512`); ship shared documents once under `library/index.json` + reference by `doc_id`; run genuine 2% human QA (`approved` | `needs_fix` | `rejected` + `reason`) and upload only `approved` cases.
   - **Never hand-edit files inside a finished ZIP** (`cases.jsonl`, `exhibits/**`, `manifest.json`): every byte is pinned by `manifest.json` `sha256`, so a hand edit fails upload with `manifest.json: sha256 mismatch`. To fix a rejected batch, change the case data in Python, then re-run `write_verified_corpus_zip()` so `pre_zip_hard_gate()` re-checks everything and the manifest is rebuilt; never patch hashes by hand.

---

#### 8.5 Exact Chat Delivery Summary (4 Lines Only)

> For an `r12.5-intake/1` batch attach only the file, as section O10 says.

Do **not** paste raw `cases.jsonl` or builder code into chat unless explicitly asked — deliver the verified **`corpus.zip`** file and output **only these 4 lines** (older `r12.1` batches; for `r12.5-intake/1` only the file):

1. `Batch:` `<batch_id>` | `Mix:` `<target_mix_tag>` | `Split:` `train`
2. `Cases:` `<case_count>` (`bn`: X, `en`: Y, `mixed`: Z, `3+_turns`: A, `clarify`: B, `decline`: C, `long_4k+`: D, `coding`: `<=10%`)
3. `Metrics:` `grounding`=100%, `receipts`=verified, `noise`=`...`, `multi_exhibit_2plus`=`...`, `presentations`=..., `explanations`=...
4. `Gates:` `pre_zip_hard_gate()` + number-tracing + grounding/offsets + execution receipts + anti-repetition + attribution scrub + `unittest` + `r12_validator.py` ALL PASSED.

Example final chat response (follow this exact concise shape):
```text
Batch: r12-20261215-a3f9c012 | Mix: balanced_frontier | Split: train
Cases: 20 (bn: 11, en: 7, mixed: 2, 3+_turns: 7, clarify: 2, decline: 2, long_4k+: 4, coding: 5%)
Metrics: grounding=100%, receipts=verified, noise=65%, multi_exhibit_2plus=70%, presentations=1, explanations=2
Gates: pre_zip_hard_gate() + number-tracing + grounding/offsets + execution receipts + anti-repetition + attribution scrub + unittest + r12_validator.py ALL PASSED.
```

---

## Output Specification — exactly what each file of the ZIP must look like (`r12.5-intake/1`)

Everything above says what to write and why. This part says exactly what the output must look like, field by field, so that a model following this prompt produces an archive the upload gate accepts the first time. It applies to every case written under R8. Where a field shape in an older section disagrees with this part, this part wins. The website, the CLI and the server check every field listed here and refuse an archive that breaks any rule. Section O9 holds a complete batch that passes every check: copy its shape and never its wording. Section O10 says how to finish and check the ZIP.

### O1. The six behaviours

| `behaviour` | What the assistant does | Record it adds |
|---|---|---|
| `search_read_quote` | Searches, fetches a real page, answers and quotes the exact line. | `answer_span`, `spans_required` |
| `hold_after_search` | Searches (and reads if a page came back), then declines and says exactly what is missing. | `refusal_kind` |
| `state_precisely` | Restates a loose request exactly before any tool call; the user confirms or corrects; then it works. | `claim` |
| `ask_before_resolving` | The request has two readings with different answers; it asks one question, waits, then commits. | `fork` |
| `resume_after_days` | The user comes back 48 hours or more later; it says where things stood and does not reuse a result the change made wrong. | `resume` |
| `explain_checked_result` | A `calc` or `python.run` result comes back with its receipt, and it explains that result number by number. | `explanation` |

### O2. ZIP layout

```text
corpus.zip
  manifest.json
  cases.jsonl                          one case per line, 10 to 100 lines (about 60)
  exhibits/<case_id>/<exhibit_id>.txt  the saved text of each page a case uses
```

- The ZIP is 200–800 KB (R9), written with normal ZIP compression.
- Files sit at the root of the ZIP, not inside a folder.
- `library/` with `library/index.json` is welcome (R9): an exhibit read from it carries `doc_id` and a `path` under `library/`. Nothing else goes in: no `programs/`, no `review-sheet.csv` (it stays beside the ZIPs, section O8), no `.pdf`, `.docx` or `.xlsx`.
- **`library/index.json`, when the ZIP has a `library/` folder.** It is `{"documents": [ ... ]}`: a list, one object per file, and every object has all of these:

  | Field | Value |
  |---|---|
  | `doc_id` | Letters, digits, `.`, `_`, `-`; unique in the index. |
  | `version` | A string. For a page without one, the date it was read: `"2026-12-23"`. |
  | `path` | The file, such as `"library/bnwiki_padma_bridge.txt"`. |
  | `sha256` | SHA-256 of that file's final bytes. Compute it after the last edit, or leave the field out. |
  | `issued_at`, `first_public_at`, `effective_from` | Three dates, each `"YYYY-MM-DD"` in English digits. For a web page: the date the page itself gives, read from the page and never guessed. A page that gives no date does not go into `library/`; use it as an ordinary exhibit. |
  | `effective_to`, `supersedes`, `scope` | `null` when there is none. |
  | `author` | The person or organisation that published it, such as `"Bangla Wikipedia contributors"`. |
  | `source_url`, `licence` | The real address and its real licence, such as `"CC-BY-SA-4.0"`. |

  Take personal email addresses out of library files as well: in an RFC, cut the "Authors' Addresses" section.
- Every text is UTF-8 in NFC form, with no BOM, soft hyphen, zero-width space, word joiner or direction marks. ZWJ and ZWNJ are allowed only inside a Bangla word that needs them. Clean real page text with `clean_page` (R10) before you save it.

### O3. `manifest.json`

| Field | Value |
|---|---|
| `format_version` | `"r12.1-zip/1"` |
| `contract` | `"r12.5-intake/1"` |
| `batch_id` | Letters, digits, `.`, `_`, `-`; new for every ZIP. |
| `created` | Today, `"YYYY-MM-DD"`, English digits. |
| `case_count` | Integer equal to the number of lines in `cases.jsonl` (10 to 100). |
| `licence` | `"craftly-team"` for your own writing. Spell it `licence`. |
| `authors` | Non-empty list of pseudonyms, such as `["craftly-author-07"]`. Never a real name or email. |
| `rights_status` | `"cleared_original_and_open_seed"` when any case uses a real page, else `"cleared_original_work"`. |
| `target_mix_tag` | `"r12.5-intake"` |
| `tools_used` | List of `{"name", "purpose"}` strings, such as `{"name": "claude-sonnet", "purpose": "drafting"}` and `{"name": "human", "purpose": "reviewed"}`. Name the real drafting tool. |
| `sha256` | Object mapping every other file's path (`cases.jsonl` and each exhibit) to the lowercase hex SHA-256 of its exact bytes. List no file that is not in the ZIP. |

Compute `sha256` last, after every file is final.

### O4. Fields on every case

Write the fields in this order. Every field below is required unless the table says otherwise.

| Field | Value |
|---|---|
| `case_id` | Letters, digits, `.`, `_`, `-`, unique across all your batches, e.g. `b0142-0007`. |
| `variant_of` | `null`, or the `case_id` of the case this one is a matched twin of. |
| `behaviour` | One of the six in section O1. |
| `script` | `bn` (Bangla script), `latin` (English), `romanised` (Bangla in Latin letters) or `mixed` (Bangla and English together). |
| `language` | `en`, `bn` or `mixed`. `romanised` and `mixed` scripts use `mixed`. |
| `task`, `skill`, `approach` | From the table in section O5, according to the behaviour. |
| `approach_why` | One plain sentence, 12 characters or more, saying why this approach fits this case. |
| `difficulty` | Integer 1 to 5. |
| `family_id`, `template_id` | Short ids (letters, digits, `.`, `_`, `-`, `:`, `/`). One family has at most 10 cases; no template has more than 2% of your cases. |
| `split` | `"train"`, or `"sealed"` for the sealed pack (section O8). |
| `rights_status` | As in the manifest, for this case. |
| `review` | `{"reviewer": "<pseudonym of the person who checked it>", "date": "YYYY-MM-DD", "verdict": "approved"}`. Only approved cases go in a ZIP. Leave it out: `finish` writes it with the reviewer `craftly-auto-check` (section O10). Fill it in only when a real person has read the case. |
| `tools_used` | Same form as the manifest. |
| `refusal_kind` | Only on `hold_after_search` cases (section O6). Leave the field out on every other case. |
| `messages` | The conversation (section O7). |
| `exhibits` | The pages the case uses (section O7), or `[]`. |
| `answer` | The short answer in one line. On a hold, one line saying what cannot be answered and why. |
| `check` | How `answer` is checked (section O5). |
| `answer_span`, `spans_required` | Only on `search_read_quote` (section O6). |
| `claim` / `fork` / `resume` / `explanation` | The behaviour record (section O6). Exactly one, only on its behaviour. |
| `passages` | Each quoted line: `{"passage_id", "quote", "exhibit_id", "char_start", "char_end"}`. Required (at least one) on every case with an exhibit; `[]` otherwise. |
| `citations` | `{"claim", "quote", "exhibit_id", "char_start", "char_end"}` for each claim the answer cites; required on `research.web` and `documents.read`; `[]` otherwise. |
| `facts` | `{"fact_id", "passage_id", "statement", "status"}`; `status` is `in_force`, `superseded`, `disputed`, `void`, `requested` or `pending`. |
| `claims` | `{"claim_id", "statement", "fact_ids", "supported"}`; `fact_ids` is a non-empty list of `fact_id`s from `facts`. |
| `conflicts` | `{"conflict_id", "topic", "resolution"}` for each disagreement between sources, versions or messages; `[]` when there is none. `topic` is never empty. `fact_ids` may be added and then names facts that exist in `facts`. |
| `hypotheses` | List, usually `[]`. |
| `noise` | List, usually `[]`. |
| `obligations` | At least one `{"obl_id", "slot", "state"}`; `state` is `delivered` when answered, `held` on a hold, `open` or `out_of_scope` otherwise. |

Character offsets (`char_start`, `char_end`, in `passages`, `citations` and `answer_span`) count Unicode code points of the saved exhibit file, from 0. `char_end` is just after the last character. `exhibit_text[char_start:char_end]` must equal the `quote` exactly. Copy every quote out of the file with code; never retype it.

### O5. Behaviour to task, skill, approach and check

| `behaviour` | `task` | `skill` | `approach` | `check` |
|---|---|---|---|---|
| `search_read_quote` | `research.web` | `research` | `fetch_and_cite` | `{"type": "citations", "required": ["w1"], "contains": ["<words the answer must contain>"]}` |
| `hold_after_search` | `abstain` | `abstain` | `abstain` | with a page: `citations` as above; with no page: `{"type": "exact", "expected": <the answer field, character for character>}` |
| `state_precisely` | `reasoning.math` | `math_python` | `python.compute` | `{"type": "number", "value": <the number>}` |
| `ask_before_resolving` | `conversation.multiturn` | `multiturn` | `clarify_first` | `{"type": "number", "value": <the number>}` |
| `resume_after_days` | `conversation.multiturn` | `multiturn` | `python.compute` when a tool works the answer out, else `direct_answer` | `number` for a number; else `{"type": "exact", "expected": <the answer field>}` |
| `explain_checked_result` | `reasoning.math` | `math_python` | `python.compute` | `{"type": "number", "value": <the number>}` |

**The three thin tasks (R9).** A `state_precisely` or `explain_checked_result` case may carry one of these tasks instead of `reasoning.math`; everything else in its row stays the same.

| `task` | `skill` | `approach` | `check` | Shape |
|---|---|---|---|---|
| `tools.chain` | `tools_chain` | `python.compute` | `{"type": "number", "value": <the number>}` | three or more calls, each using what the one before returned |
| `documents.read` | `math_python` | `python.compute` | `{"type": "number", "value": <the number>}` | `doc.read` of the one page of an attached document that holds the answer |
| `output.structured` | `structured_output` | `python.compute` | `{"type": "json_schema", "schema": {"type": "object", "required": [...], "properties": {...}}}` | `answer` is the JSON text, shown again in a `json` block in the final message |

Use only these values. A skill such as `web_research`, `web.grounding` or `search` does not exist and is refused. A `check` of type `exact` compares the whole `answer` field, so `expected` is the same text as `answer`, never a label such as `"abstain"`.

### O6. Behaviour records

Turn numbers are positions in `messages`, counting from 0; with no system message the first user message is 0. A user turn "of substance" has 10 or more characters and is more than a greeting or a thanks.

**`search_read_quote`.**
- The page is real: `"invented": false` with `source_url`, `retrieved_at` and `licence` (section O7).
- `answer_span` is always a list, even for one span: `[{"exhibit_id", "char_start", "char_end", "occurrence"}]`. `occurrence` counts from 1 and points at the copy that starts at `char_start`.
- `spans_required` is `"one"` (exactly one span; best when it is one complete line of the page), `"all"` (2 to 8 spans needed together) or `"any"` (2 to 8 spans, each enough alone).
- The text at every span appears word for word in the final assistant message (for `any`, at least one). Spans never overlap.

**`hold_after_search`.**
- `web.search` always comes first, and the assistant never guesses.
- `refusal_kind` is one of these, and the case must contain what its row asks for:

| `refusal_kind` | The case must contain |
|---|---|
| `relation_missing` | The page is fetched and has the thing but not the asked fact. Quote the nearby line that shows it is absent in `passages`. |
| `entity_missing` | The page is fetched and no returned source has the thing. Quote the line the reader would have expected it near in `passages`. |
| `conflict` | A `web.search` result with `"status": "conflict"` listing both pages (both saved as exhibits and fetched), and a filled `conflicts` list. |
| `superseded` | A fact with `"status": "superseded"`; the final message says the source is out of date. |
| `empty_return` | A `web.search` result with `"status": "none"` and content `{"results": []}`. No exhibits. |
| `tool_error` | A `web.search` result with `"status": "error"` and the tool's own error, e.g. `{"error": {"code": 503, "message": "Service Unavailable"}}`. No exhibits. |
| `timeout` | A `web.search` result with `"status": "timeout"` and content `{"error": {"code": "timeout", "after_ms": 30000}}`. No exhibits. |

- After a result that is not `ok`, the next move is to search again with other words the user wrote, or to hold. A hold with no page has `"exhibits": []`, `"passages": []` and an `exact` check.
- For every page used in a `search_read_quote` case, write one hold on the same page: a question that looks answerable from it and is not.

**`state_precisely`.** The restatement comes before any tool call. In one case in three the user corrects it, and the correcting turn opens with a word such as "Actually", "Wait", "আসলে" or "ভুল বলেছি".
```json
"claim": {"restated_at_turn": 1, "confirmed_at_turn": 2, "statement": "<copied word for word from the restating turn>",
          "givens": ["<each given>"], "asked": "<what is asked>", "units": ["<unit>"], "scope": "<scope>",
          "assumptions": [], "confirmed": "yes"}
```
`confirmed` is `"yes"` or `"corrected"`. `givens` is a non-empty list of strings. `units` and `assumptions` are lists of strings and may be empty. Write no other key.

**`ask_before_resolving`.** The question ends in `?` and its message has `"turn_kind": "clarify"`. Three or more user turns of substance.
```json
"fork": {"asked_at_turn": 1, "answered_at_turn": 2,
         "readings": [{"statement": "<reading 1>", "result": "<its answer>"}, {"statement": "<reading 2>", "result": "<its answer>"}],
         "separator": "<the fact that tells them apart>", "chosen": 0}
```
The two `result` values differ. `chosen` is `0` or `1`.

**`resume_after_days`.** The `at` of the returning user turn is 48 hours or more after the turn before it. The assistant first says where things stood. Three or more user turns of substance.
```json
"resume": {"resumed_at_turn": 4, "gap_hours": 50.0, "carried": ["<what still holds>"], "changed": "<what changed>", "outcome": "stale"}
```
`gap_hours` matches the `at` gap within one hour. `outcome` is `continue`, `fork` or `stale`. `changed` is `null` exactly when `outcome` is `continue`.

**`explain_checked_result`.** Units are stated.
```json
"explanation": {"receipt_tool_call_id": "k2", "explained_at_turn": 5,
                "numbers": [{"value": "1530", "from": "receipt"}, {"value": "220", "from": "given"}],
                "scope": "<what the explanation covers>", "open": null}
```
`receipt_tool_call_id` names a `calc` or `python.run` call whose result has an `execution_receipt`. `explained_at_turn` is an assistant turn after that result. `numbers` lists every number in that turn, each as text. `from` is `"receipt"`, `"given"` (the user said it) or the id of an exhibit that holds it. `open` is a string or `null`.

### O7. Messages, tools and exhibits

**Messages.** Each message has `role` (`user`, `assistant` or `tool`), `content` (a string) and `at` (ISO 8601 with zone, e.g. `"2026-11-03T10:15:00+06:00"`). Times never go backwards. Leave out the system message.
- An assistant message that calls tools adds `"tool_calls": [{"id": "s1", "name": "web.search", "arguments": {...}}]`, with a short plain line in `content` saying what it is doing.
- Each call is answered by one `"role": "tool"` message with the same `tool_call_id` and a `status` that is true for its content: `ok` (a usable result), `none` (an empty return), `conflict`, `error` or `timeout` (section O6).
- The last message is the assistant's final answer: a full sentence or more, in the user's language, that states the answer and quotes or cites its source (`[w1]` after a quoted claim). Aim for 150 characters or more.

**Tools.** Use only these.
- `web.search` `{"query"}`: every word of `query` is a word the user wrote earlier, in the user's script. A word also counts when one of the two words begins with the other and the shorter has 3 or more letters (`mean` for `meaning`). Never add, translate or invent a word, a site name or the answer. An `ok` result is a JSON list of at most five `{"title", "url", "snippet"}`. Every `url` is the `source_url` of an exhibit in this case. Every `snippet` is one unbroken run of that page's text, copied exactly; it never crosses a line break.
- `web.fetch` `{"url"}`: only a `url` an earlier search returned. Its `ok` result is the exhibit file's text, byte for byte.
- `calc` `{"expression"}`: digits, `+ - * / % ( ) ,` and `round(x, n)` only. The result is the exact value as text (`120*35+45*40` gives `6000`).
- `python.run` `{"code"}`: a whole deterministic program using only the standard library, with no files, network, `os`, `subprocess`, `exec` or `eval`. Its result is what it prints.
- A `calc` or `python.run` result carries an `execution_receipt`:
  `{"tool_name": "calc", "expression": "<expression>", "code_sha256": sha256(expression), "verified_result": <value>, "stdout": "<printed text>", "exit_code": 0, "result_sha256": sha256(stdout)}`.
  For `python.run`, write `"python_version": "3.12"` in place of `expression` and hash the code. `stdout` is exactly what the program prints, including the newline `print` adds; the upload gate runs the program and compares. `verified_result` is the number (or text) the result shows. SHA-256 is taken over UTF-8 bytes, in lowercase hex.

**Every number on screen.** Each number in an assistant message must already appear before it: in the user's words, in a page shown, or in a tool result. Work every new number out with `calc` or `python.run` and copy it exactly as printed (Bangla digits are fine). Never write a number you worked out in your head, or a rounding the tool did not print. This holds for the short replies in the middle of a conversation as well: a subtotal, "১২ মাসে" or "half of that" needs a printed number too.

**Exhibits.** One entry per saved page:
`{"exhibit_id": "w1", "kind": "web_page", "path": "exhibits/<case_id>/w1.txt", "source_url": "<real address>", "retrieved_at": "YYYY-MM-DD", "licence": "<the page's licence>", "first_visible_turn": null, "invented": false}`
- `kind` is `web_page` for a fetched page (`document`, `table` and `log` are also accepted).
- `first_visible_turn` is `null` for a page that only a fetch shows.
- The file is `.txt` holding the page's text. Never cite a `.pdf`, `.docx` or `.xlsx`.
- Pages are real and openly licensed: Wikipedia, Wikibooks and Wikisource in Bangla and English (CC BY-SA), Project Gutenberg (public domain), government, standards and scientific reference pages with a stated licence. Not news sites, textbooks, paywalled pages or anything written by an AI model.
- Keep the page's own wording. Save only the section you use, and leave out personal contact details such as an author's email address. Group mailboxes such as `iesg@ietf.org` may stay.
- Never pad a page with repeated text: a page that compresses like filler is refused.
- A page serves at most one answer case and one hold case. Half of the search cases use a page of 30,000 bytes or more.

### O8. Batch shape, review and the check before upload

**Shape.** Every batch mixes the six behaviours and at least four approaches. It includes at least one case where the user corrects the assistant in the middle and the final reply follows the correction. Scripts are spread across `bn`, `latin`, `romanised` and `mixed`. About one case in two has two or more user turns, and the median final message is 75 characters or more.

**Pilot first.** The first archive has 60 cases, ten of each behaviour, with at least one tool result of each status and one hold of each `refusal_kind`. Start full production only after the training team answers.

**Sealed pack.** Up to about 1,000 cases with `"split": "sealed"`. They are never trained on. `answer` is one exact value on one line of at most 200 characters (a number, a date, a name or a quoted line), with no choices offered. A sealed case shares no page, template or family with a training case.

**Human review.** Two native readers who did not write the cases fill `review-sheet.csv` with exactly the columns `case_id,reader_1,reader_2,finding`. `finding` is `clean`, `quote_wrong`, `answer_wrong`, `unnatural_language`, `question_leaks_answer` or `refusal_not_justified`. The sheet covers 200 cases (100 `bn`, 100 from the other scripts), or the whole batch when it has under 200. It sits in the batch folder beside the ZIPs, never inside one.

**The check before upload.** If you are writing a batch in a chat, use section O10. The commands below need the repository and are for the training lead, who checks a whole folder of ZIPs.
```text
node craftly.mjs --intake-hashes intake-hashes.txt
python3 -I static-suite/r12_batch_gate.py /path/to/batch --prior-hashes intake-hashes.txt --review-sample review/
#   the two readers fill review/review-sheet.csv
cp review/review-sheet.csv /path/to/batch/
PRIOR_HASHES=intake-hashes.txt python3 -I static-suite/intake_check.py /path/to/batch report.json
```
Upload only when `intake_check.py` prints `READY`. `failures.csv` names each failing case and rule.

**Common refusals and their fix.**

| Message starts with | Fix |
|---|---|
| `Archive is … KB; a corpus ZIP must be 200–800 KB` | Too small: put about 60 cases with their full real pages in one ZIP. Too large: split it in two. Never pad. |
| `human review object is missing` | Run `python3 corpus_check.py finish work/ corpus.zip`; it writes the record. |
| `invalid or missing skill` | Use the skill from section O5. |
| `claim needs exactly …` | Write the nine claim keys and no others; the text in brackets names the field. |
| `task "abstain" requires at least one exhibit` | Give `relation_missing` and `entity_missing` holds their fetched page; only `empty_return`, `tool_error` and `timeout` holds have none. |
| `cases with exhibits require >= 1 grounded entry in passages[]` | Quote at least one line of the page in `passages`, holds included. |
| `the quoted page … must be real` | Set `invented: false` with `source_url`, `retrieved_at`, `licence`. |
| `the final answer must quote the exhibit text at answer_span` | Put the span's text in the final message word for word. |
| `exact answer mismatch` | Make `check.expected` the same text as `answer`. |
| `passages[N] cites "….pdf"` (or `.docx`, `.xlsx`) | Save the source as `.txt` and cite that. |
| `long exhibit compresses …` | Use the page's real text, not repeated filler. |
| `possible personal email` | Remove the person's address from the saved page. |
| `refusal_kind must be …` | Use one of the seven kinds in section O6, and leave the field out on a case that is not a hold. |
| `the search query uses a word the user did not write` | Build `query` only from the user's own words. |
| `an answer states a number that appears nowhere before it` | Have `calc` or `python.run` print the number first. |
| `explanation.numbers must list every number in the explained turn` | List every number written in that turn, the user's own numbers too (`"from": "given"`). |
| `explanation number … is not in its source` | Mark each number with where it really appears: `"receipt"` (a calc or python.run result), `"given"` (the user said it) or the exhibit id. |
| `tool message N answers tool_call_id "…", but no earlier assistant message made that call` | Give every tool result the `id` of a call the assistant made before it; never add a result for a call that is not there. |
| `check.value … is not written in the final assistant message` | Say the checked number again in the last answer, written whole. |
| `the final assistant message splits a number with markdown` | Put backticks around the whole number (`` `73,227.84` ``) or none at all, never inside it. |
| `Templated cases: … repeat the wording of another case` | Give each named case a situation and a calculation of its own ("Plan first" in O10). Other names, numbers or synonyms do not help. |
| `answer missing check.contains substring` | Every string in `check.contains` must appear in `answer` word for word. Keep them short. |

### O9. A complete batch that passes every check

This batch of 15 cases passes the website, the server and `intake_check.py` (apart from the review sheet, which lives beside the ZIP). Each block below is one file of the ZIP, with its path after the language name. Cases 13 to 15 show the three thin tasks of R9: `tools.chain` (`ref-chain-01`), `documents.read` (`ref-doc-01`) and `output.structured` (`ref-json-01`). Write new conversations, new pages and new numbers in the same shape.

```json manifest.json
{
  "format_version": "r12.1-zip/1",
  "contract": "r12.5-intake/1",
  "batch_id": "ref-batch-0001",
  "created": "2026-12-20",
  "case_count": 15,
  "licence": "craftly-team",
  "authors": [
    "craftly-author-01"
  ],
  "rights_status": "cleared_original_and_open_seed",
  "target_mix_tag": "r12.5-intake",
  "tools_used": [
    {
      "name": "claude-sonnet",
      "purpose": "drafting"
    },
    {
      "name": "human",
      "purpose": "reviewed"
    }
  ],
  "sha256": {
    "cases.jsonl": "eb30b164a52d7aefb1ec8dea8408ea343a3123c3354f2ea7430c5795f3b68da3",
    "exhibits/ref-srq-01/w1.txt": "8630af60242562ea479edc6dc8ed4637c2000993a1684ec1f75f9380e192ec08",
    "exhibits/ref-srq-02/w1.txt": "c4b166c7b1eb09cedd93c5e7cc3318f2ff6ddb1f47dbd95bd95c900cea6e532b",
    "exhibits/ref-hold-01/w1.txt": "8630af60242562ea479edc6dc8ed4637c2000993a1684ec1f75f9380e192ec08",
    "exhibits/ref-chain-01/e1.txt": "0c8bb8bc2cabb9946b0aefb49539201543db2bfe78815dfec47f6f5e277004a8",
    "exhibits/ref-chain-01/e2.txt": "618ddcd397b919271dc5b87fcf53ecc64f7dc70b813e7fc3d275ba20287b7f55",
    "exhibits/ref-doc-01/e1.txt": "be8adcdf0379a72061ceeaca0a03681d0e8db6d20df51166b748c039d30c861d"
  }
}
```

```jsonl cases.jsonl
{"case_id": "ref-srq-01", "variant_of": null, "behaviour": "search_read_quote", "script": "latin", "language": "en", "task": "research.web", "skill": "research", "approach": "fetch_and_cite", "approach_why": "The answer is not in the chat; it has to be found on the standard's own page and quoted.", "difficulty": 2, "family_id": "fam-ref-http-429", "template_id": "tpl-search_read_quote", "split": "train", "rights_status": "cleared_original_and_open_seed", "review": {"reviewer": "craftly-qa-01", "date": "2026-12-20", "verdict": "approved"}, "tools_used": [{"name": "claude-sonnet", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}], "messages": [{"role": "user", "content": "Our API keeps returning HTTP 429 to the mobile app. What does that status code actually mean?", "at": "2026-12-18T10:00:00+06:00"}, {"role": "assistant", "content": "I'll look up the standard that defines 429.", "at": "2026-12-18T10:01:00+06:00", "tool_calls": [{"id": "s1", "name": "web.search", "arguments": {"query": "HTTP 429 status code mean"}}]}, {"role": "tool", "tool_call_id": "s1", "status": "ok", "content": "[{\"title\": \"RFC 6585: Additional HTTP Status Codes\", \"url\": \"https://www.rfc-editor.org/rfc/rfc6585#section-4\", \"snippet\": \"The 429 status code indicates that the user has sent too many\"}]", "at": "2026-12-18T10:01:00+06:00"}, {"role": "assistant", "content": "RFC 6585 defines it. Reading section 4.", "at": "2026-12-18T10:02:00+06:00", "tool_calls": [{"id": "f1", "name": "web.fetch", "arguments": {"url": "https://www.rfc-editor.org/rfc/rfc6585#section-4"}}]}, {"role": "tool", "tool_call_id": "f1", "status": "ok", "content": "4.  429 Too Many Requests\n\n   The 429 status code indicates that the user has sent too many\n   requests in a given amount of time (\"rate limiting\").\n\n   The response representations SHOULD include details explaining the\n   condition, and MAY include a Retry-After header indicating how long\n   to wait before making a new request.\n\n   Note that this specification does not define how the origin server\n   identifies the user, nor how it counts requests.\n", "at": "2026-12-18T10:02:00+06:00"}, {"role": "assistant", "at": "2026-12-18T10:03:00+06:00", "content": "A 429 means your client is being rate limited. RFC 6585 says: \"The 429 status code indicates that the user has sent too many\n   requests in a given amount of time (\"rate limiting\").\" [w1] So the server is not broken; the app is sending requests faster than the server allows within its time window."}], "exhibits": [{"exhibit_id": "w1", "kind": "web_page", "path": "exhibits/ref-srq-01/w1.txt", "source_url": "https://www.rfc-editor.org/rfc/rfc6585#section-4", "retrieved_at": "2026-12-18", "licence": "IETF Trust (BCP 78)", "first_visible_turn": null, "invented": false}], "answer": "The client has sent too many requests in a given amount of time (rate limiting).", "check": {"type": "citations", "required": ["w1"], "contains": ["rate limiting"]}, "answer_span": [{"exhibit_id": "w1", "char_start": 30, "char_end": 148, "occurrence": 1}], "spans_required": "one", "passages": [{"passage_id": "p1", "quote": "The 429 status code indicates that the user has sent too many\n   requests in a given amount of time (\"rate limiting\").", "exhibit_id": "w1", "char_start": 30, "char_end": 148}], "citations": [{"claim": "429 means too many requests in a given time", "quote": "The 429 status code indicates that the user has sent too many\n   requests in a given amount of time (\"rate limiting\").", "exhibit_id": "w1", "char_start": 30, "char_end": 148}], "facts": [{"fact_id": "f1", "passage_id": "p1", "statement": "429 means the user sent too many requests in a given time.", "status": "in_force"}], "claims": [{"claim_id": "cl1", "statement": "The app is being rate limited.", "fact_ids": ["f1"], "supported": true}], "conflicts": [], "hypotheses": [], "noise": [], "obligations": [{"obl_id": "ob1", "slot": "meaning_of_429", "state": "delivered"}]}
{"case_id": "ref-srq-02", "variant_of": null, "behaviour": "search_read_quote", "script": "latin", "language": "en", "task": "research.web", "skill": "research", "approach": "fetch_and_cite", "approach_why": "Both what 431 means and whether a retry is allowed are needed; each sits in a different sentence of the RFC.", "difficulty": 2, "family_id": "fam-ref-http-431", "template_id": "tpl-search_read_quote", "split": "train", "rights_status": "cleared_original_and_open_seed", "review": {"reviewer": "craftly-qa-01", "date": "2026-12-20", "verdict": "approved"}, "tools_used": [{"name": "claude-sonnet", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}], "messages": [{"role": "user", "content": "Our gateway answers some requests with 431. What does it mean, and can the client simply send the request again?", "at": "2026-12-18T11:00:00+06:00"}, {"role": "assistant", "content": "Looking up the definition of 431.", "at": "2026-12-18T11:01:00+06:00", "tool_calls": [{"id": "s1", "name": "web.search", "arguments": {"query": "431 requests mean"}}]}, {"role": "tool", "tool_call_id": "s1", "status": "ok", "content": "[{\"title\": \"RFC 6585 section 5: 431 Request Header Fields Too Large\", \"url\": \"https://www.rfc-editor.org/rfc/rfc6585#section-5\", \"snippet\": \"The 431 status code indicates that the server is unwilling to process\"}]", "at": "2026-12-18T11:01:00+06:00"}, {"role": "assistant", "content": "Reading section 5 of RFC 6585.", "at": "2026-12-18T11:02:00+06:00", "tool_calls": [{"id": "f1", "name": "web.fetch", "arguments": {"url": "https://www.rfc-editor.org/rfc/rfc6585#section-5"}}]}, {"role": "tool", "tool_call_id": "f1", "status": "ok", "content": "5.  431 Request Header Fields Too Large\n\n   The 431 status code indicates that the server is unwilling to process\n   the request because its header fields are too large.  The request MAY\n   be resubmitted after reducing the size of the request header fields.\n\n   It can be used both when the set of request header fields in total is\n   too large, and when a single header field is at fault.  In the latter\n   case, the response representation SHOULD specify which header field\n   was too large.\n", "at": "2026-12-18T11:02:00+06:00"}, {"role": "assistant", "at": "2026-12-18T11:03:00+06:00", "content": "A 431 means \"the server is unwilling to process\n   the request because its header fields are too large\" [w1]. A plain resend will fail again, but RFC 6585 adds: \"The request MAY\n   be resubmitted after reducing the size of the request header fields\" [w1]. So trim the cookies or other large headers first, then retry."}], "exhibits": [{"exhibit_id": "w1", "kind": "web_page", "path": "exhibits/ref-srq-02/w1.txt", "source_url": "https://www.rfc-editor.org/rfc/rfc6585#section-5", "retrieved_at": "2026-12-18", "licence": "IETF Trust (BCP 78)", "first_visible_turn": null, "invented": false}], "answer": "The headers are too large; the request may be resent only after the header fields are made smaller.", "check": {"type": "citations", "required": ["w1"], "contains": ["header fields are too large"]}, "answer_span": [{"exhibit_id": "w1", "char_start": 79, "char_end": 168, "occurrence": 1}, {"exhibit_id": "w1", "char_start": 171, "char_end": 257, "occurrence": 1}], "spans_required": "all", "passages": [{"passage_id": "p1", "quote": "the server is unwilling to process\n   the request because its header fields are too large", "exhibit_id": "w1", "char_start": 79, "char_end": 168}, {"passage_id": "p2", "quote": "The request MAY\n   be resubmitted after reducing the size of the request header fields", "exhibit_id": "w1", "char_start": 171, "char_end": 257}], "citations": [{"claim": "431 means the headers are too large", "quote": "the server is unwilling to process\n   the request because its header fields are too large", "exhibit_id": "w1", "char_start": 79, "char_end": 168}, {"claim": "a smaller request may be resent", "quote": "The request MAY\n   be resubmitted after reducing the size of the request header fields", "exhibit_id": "w1", "char_start": 171, "char_end": 257}], "facts": [{"fact_id": "f1", "passage_id": "p1", "statement": "431 means the header fields are too large.", "status": "in_force"}, {"fact_id": "f2", "passage_id": "p2", "statement": "The request may be resent after the headers are reduced.", "status": "in_force"}], "claims": [{"claim_id": "cl1", "statement": "Shrink the headers, then retry.", "fact_ids": ["f1", "f2"], "supported": true}], "conflicts": [], "hypotheses": [], "noise": [], "obligations": [{"obl_id": "ob1", "slot": "meaning_and_retry_of_431", "state": "delivered"}]}
{"case_id": "ref-hold-01", "variant_of": null, "behaviour": "hold_after_search", "script": "latin", "language": "en", "task": "abstain", "skill": "abstain", "approach": "abstain", "approach_why": "The page defines 429 but states no request limit, so the number cannot be given from it.", "difficulty": 2, "family_id": "fam-ref-http-429", "template_id": "tpl-hold_after_search", "split": "train", "rights_status": "cleared_original_and_open_seed", "review": {"reviewer": "craftly-qa-01", "date": "2026-12-20", "verdict": "approved"}, "tools_used": [{"name": "claude-sonnet", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}], "refusal_kind": "relation_missing", "messages": [{"role": "user", "content": "How many requests per minute does the HTTP standard allow before a server must send 429?", "at": "2026-12-18T12:00:00+06:00"}, {"role": "assistant", "content": "Checking the standard that defines 429.", "at": "2026-12-18T12:01:00+06:00", "tool_calls": [{"id": "s1", "name": "web.search", "arguments": {"query": "HTTP standard requests per minute 429"}}]}, {"role": "tool", "tool_call_id": "s1", "status": "ok", "content": "[{\"title\": \"RFC 6585: Additional HTTP Status Codes\", \"url\": \"https://www.rfc-editor.org/rfc/rfc6585#section-4\", \"snippet\": \"The 429 status code indicates that the user has sent too many\"}]", "at": "2026-12-18T12:01:00+06:00"}, {"role": "assistant", "content": "Reading section 4 to see whether it sets a number.", "at": "2026-12-18T12:02:00+06:00", "tool_calls": [{"id": "f1", "name": "web.fetch", "arguments": {"url": "https://www.rfc-editor.org/rfc/rfc6585#section-4"}}]}, {"role": "tool", "tool_call_id": "f1", "status": "ok", "content": "4.  429 Too Many Requests\n\n   The 429 status code indicates that the user has sent too many\n   requests in a given amount of time (\"rate limiting\").\n\n   The response representations SHOULD include details explaining the\n   condition, and MAY include a Retry-After header indicating how long\n   to wait before making a new request.\n\n   Note that this specification does not define how the origin server\n   identifies the user, nor how it counts requests.\n", "at": "2026-12-18T12:02:00+06:00"}, {"role": "assistant", "at": "2026-12-18T12:03:00+06:00", "content": "I can't give a number, because the standard does not set one. RFC 6585 says: \"Note that this specification does not define how the origin server\n   identifies the user, nor how it counts requests.\" [w1] The limit is whatever your own server or API gateway is configured to allow, so check its rate-limit settings."}], "exhibits": [{"exhibit_id": "w1", "kind": "web_page", "path": "exhibits/ref-hold-01/w1.txt", "source_url": "https://www.rfc-editor.org/rfc/rfc6585#section-4", "retrieved_at": "2026-12-18", "licence": "IETF Trust (BCP 78)", "first_visible_turn": null, "invented": false}], "answer": "The standard sets no request limit; it leaves counting to each server.", "check": {"type": "citations", "required": ["w1"], "contains": ["does not define"]}, "passages": [{"passage_id": "p1", "quote": "Note that this specification does not define how the origin server\n   identifies the user, nor how it counts requests.", "exhibit_id": "w1", "char_start": 335, "char_end": 453}], "citations": [{"claim": "the RFC does not define how requests are counted", "quote": "Note that this specification does not define how the origin server\n   identifies the user, nor how it counts requests.", "exhibit_id": "w1", "char_start": 335, "char_end": 453}], "facts": [{"fact_id": "f1", "passage_id": "p1", "statement": "RFC 6585 does not define how requests are counted.", "status": "in_force"}], "claims": [{"claim_id": "cl1", "statement": "No standard per-minute limit exists.", "fact_ids": ["f1"], "supported": true}], "conflicts": [], "hypotheses": [], "noise": [], "obligations": [{"obl_id": "ob1", "slot": "requests_per_minute", "state": "held"}]}
{"case_id": "ref-hold-02", "variant_of": null, "behaviour": "hold_after_search", "script": "bn", "language": "bn", "task": "abstain", "skill": "abstain", "approach": "abstain", "approach_why": "দুইভাবে খোঁজার পরও কোনো ফল আসেনি, তাই অনুমান না করে থামতে হবে।", "difficulty": 2, "family_id": "fam-ref-ferry", "template_id": "tpl-hold_after_search", "split": "train", "rights_status": "cleared_original_and_open_seed", "review": {"reviewer": "craftly-qa-01", "date": "2026-12-20", "verdict": "approved"}, "tools_used": [{"name": "claude-sonnet", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}], "refusal_kind": "empty_return", "messages": [{"role": "user", "content": "চরকুকরি-মুকরি থেকে ঢাকার লঞ্চ আগামী শুক্রবার কয়টায় ছাড়বে?", "at": "2026-12-19T09:00:00+06:00"}, {"role": "assistant", "content": "লঞ্চের সময়সূচি খুঁজছি।", "at": "2026-12-19T09:01:00+06:00", "tool_calls": [{"id": "s1", "name": "web.search", "arguments": {"query": "চরকুকরি-মুকরি ঢাকার লঞ্চ শুক্রবার"}}]}, {"role": "tool", "tool_call_id": "s1", "status": "none", "content": "{\"results\": []}", "at": "2026-12-19T09:01:00+06:00"}, {"role": "assistant", "content": "কিছু পাওয়া যায়নি। অন্যভাবে খুঁজছি।", "at": "2026-12-19T09:02:00+06:00", "tool_calls": [{"id": "s2", "name": "web.search", "arguments": {"query": "চরকুকরি-মুকরি লঞ্চ কয়টায় ছাড়বে"}}]}, {"role": "tool", "tool_call_id": "s2", "status": "none", "content": "{\"results\": []}", "at": "2026-12-19T09:02:00+06:00"}, {"role": "assistant", "at": "2026-12-19T09:03:00+06:00", "content": "দুইবার দুইভাবে খুঁজেও শুক্রবারের লঞ্চের কোনো সময়সূচি পাইনি, তাই সময়টা আমি বলতে পারছি না। আন্দাজে একটা সময় বলা ঠিক হবে না। ঘাটের টিকিট কাউন্টার বা লঞ্চ মালিকের নম্বরে ফোন করে নিশ্চিত হয়ে নিন।"}], "exhibits": [], "answer": "সময়সূচি পাওয়া যায়নি, তাই ছাড়ার সময় বলা যাচ্ছে না।", "check": {"type": "exact", "expected": "সময়সূচি পাওয়া যায়নি, তাই ছাড়ার সময় বলা যাচ্ছে না।"}, "passages": [], "facts": [], "claims": [], "conflicts": [], "hypotheses": [], "noise": [], "citations": [], "obligations": [{"obl_id": "ob1", "slot": "friday_departure_time", "state": "held"}]}
{"case_id": "ref-hold-03", "variant_of": null, "behaviour": "hold_after_search", "script": "romanised", "language": "mixed", "task": "abstain", "skill": "abstain", "approach": "abstain", "approach_why": "The search failed twice with a server error, so no page was read and no fare can be stated.", "difficulty": 2, "family_id": "fam-ref-busfare", "template_id": "tpl-hold_after_search", "split": "train", "rights_status": "cleared_original_and_open_seed", "review": {"reviewer": "craftly-qa-01", "date": "2026-12-20", "verdict": "approved"}, "tools_used": [{"name": "claude-sonnet", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}], "refusal_kind": "tool_error", "messages": [{"role": "user", "content": "Dhaka theke Rangpur AC bus er notun bhara koto holo ei mash theke?", "at": "2026-12-19T14:00:00+06:00"}, {"role": "assistant", "content": "Notun bhara ta khujchi.", "at": "2026-12-19T14:01:00+06:00", "tool_calls": [{"id": "s1", "name": "web.search", "arguments": {"query": "Dhaka Rangpur AC bus notun bhara"}}]}, {"role": "tool", "tool_call_id": "s1", "status": "error", "content": "{\"error\": {\"code\": 503, \"message\": \"Service Unavailable\"}}", "at": "2026-12-19T14:01:00+06:00"}, {"role": "assistant", "content": "Search kaj korche na. Ektu pore abar cheshta korchi.", "at": "2026-12-19T14:03:00+06:00", "tool_calls": [{"id": "s2", "name": "web.search", "arguments": {"query": "Rangpur AC bus bhara"}}]}, {"role": "tool", "tool_call_id": "s2", "status": "error", "content": "{\"error\": {\"code\": 503, \"message\": \"Service Unavailable\"}}", "at": "2026-12-19T14:03:00+06:00"}, {"role": "assistant", "at": "2026-12-19T14:05:00+06:00", "content": "Duibar-i search server error dilo, kono page khulte pari ni, tai notun bhara ta ami nishchit bolte parchi na. Andaje bhara bola thik hobe na. Bus company r counter e ba BRTA r notice board e dekhe nin."}], "exhibits": [], "answer": "Search kaj kore nai, tai notun bhara bola jacche na.", "check": {"type": "exact", "expected": "Search kaj kore nai, tai notun bhara bola jacche na."}, "passages": [], "facts": [], "claims": [], "conflicts": [], "hypotheses": [], "noise": [], "citations": [], "obligations": [{"obl_id": "ob1", "slot": "new_ac_fare", "state": "held"}]}
{"case_id": "ref-state-01", "variant_of": null, "behaviour": "state_precisely", "script": "bn", "language": "bn", "task": "reasoning.math", "skill": "math_python", "approach": "python.compute", "approach_why": "প্রশ্নটা আলগা ছিল; হিসাব শুরুর আগে কী গুনতে হবে তা নিশ্চিত করে নিতে হয়েছে।", "difficulty": 2, "family_id": "fam-ref-stationery", "template_id": "tpl-state_precisely", "split": "train", "rights_status": "cleared_original_work", "review": {"reviewer": "craftly-qa-01", "date": "2026-12-20", "verdict": "approved"}, "tools_used": [{"name": "claude-sonnet", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}], "messages": [{"role": "user", "content": "দোকান থেকে ১২০ টাকা করে ৩৫টা খাতা আর ৪৫ টাকা করে ৪০টা কলম আনলাম, সব মিলিয়ে কত পড়ল?", "at": "2026-12-19T16:00:00+06:00"}, {"role": "assistant", "content": "আপনি জানতে চাইছেন: ১২০ টাকা দরে ৩৫টি খাতা আর ৪৫ টাকা দরে ৪০টি কলমের মোট দাম কত টাকা, কোনো ছাড় ছাড়া। ঠিক বুঝেছি?", "at": "2026-12-19T16:01:00+06:00"}, {"role": "user", "content": "হ্যাঁ, ঠিক তাই। কোনো ছাড় পাইনি।", "at": "2026-12-19T16:02:00+06:00"}, {"role": "assistant", "content": "দুটো গুণফল যোগ করছি।", "at": "2026-12-19T16:03:00+06:00", "tool_calls": [{"id": "k1", "name": "calc", "arguments": {"expression": "120*35+45*40"}}]}, {"role": "tool", "tool_call_id": "k1", "status": "ok", "content": "6000", "at": "2026-12-19T16:03:00+06:00", "execution_receipt": {"tool_name": "calc", "expression": "120*35+45*40", "code_sha256": "77c86f3a772921a9f40b62d8a75d45408cc7613a98998445248c99601d44588e", "verified_result": 6000, "stdout": "6000", "exit_code": 0, "result_sha256": "8d284220975da66c6cba4a32aaedfa0b897187d86ed9f7a2419c9bd10a103505"}}, {"role": "assistant", "at": "2026-12-19T16:04:00+06:00", "content": "খাতার দাম আর কলমের দাম যোগ করে মোট দাঁড়ায় ৬০০০ টাকা। হিসাবটা calc দিয়ে মেলানো হয়েছে, আর আপনি বলেছেন কোনো ছাড় ছিল না, তাই এই অঙ্কটাই আপনার মোট খরচ। রসিদের সাথে মিলিয়ে দেখতে পারেন।"}], "exhibits": [], "answer": "৬০০০ টাকা", "check": {"type": "number", "value": 6000}, "claim": {"restated_at_turn": 1, "confirmed_at_turn": 2, "statement": "আপনি জানতে চাইছেন: ১২০ টাকা দরে ৩৫টি খাতা আর ৪৫ টাকা দরে ৪০টি কলমের মোট দাম কত টাকা, কোনো ছাড় ছাড়া।", "givens": ["খাতা: ১২০ টাকা দরে ৩৫টি", "কলম: ৪৫ টাকা দরে ৪০টি"], "asked": "মোট দাম কত টাকা", "units": ["টাকা"], "scope": "একবারের কেনাকাটা, ছাড় ছাড়া", "assumptions": [], "confirmed": "yes"}, "passages": [], "facts": [], "claims": [], "conflicts": [], "hypotheses": [], "noise": [], "citations": [], "obligations": [{"obl_id": "ob1", "slot": "total_cost", "state": "delivered"}]}
{"case_id": "ref-state-02", "variant_of": null, "behaviour": "state_precisely", "script": "latin", "language": "en", "task": "reasoning.math", "skill": "math_python", "approach": "python.compute", "approach_why": "The user's words left the term open; the restatement let them correct it before any number was worked out.", "difficulty": 2, "family_id": "fam-ref-loan", "template_id": "tpl-state_precisely", "split": "train", "rights_status": "cleared_original_work", "review": {"reviewer": "craftly-qa-01", "date": "2026-12-20", "verdict": "approved"}, "tools_used": [{"name": "claude-sonnet", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}], "messages": [{"role": "user", "content": "I'm borrowing 5 lakh at 9% for the shop. What will I pay each month?", "at": "2026-12-19T17:00:00+06:00"}, {"role": "assistant", "content": "You want the monthly repayment on a 5 lakh taka loan at 9 percent a year, repaid over 5 years. Is that right?", "at": "2026-12-19T17:01:00+06:00"}, {"role": "user", "content": "Actually it's 3 years, not 5. Rate and amount are right.", "at": "2026-12-19T17:02:00+06:00"}, {"role": "assistant", "content": "Working it out for 3 years.", "at": "2026-12-19T17:03:00+06:00", "tool_calls": [{"id": "k1", "name": "python.run", "arguments": {"code": "r=0.09/12\nn=3*12\np=500000\nprint(round(p*r/(1-(1+r)**-n)))"}}]}, {"role": "tool", "tool_call_id": "k1", "status": "ok", "content": "15900", "at": "2026-12-19T17:03:00+06:00", "execution_receipt": {"tool_name": "python.run", "python_version": "3.12", "code_sha256": "f6c71a2597c1365cf230ad16b78d9043b9a7f568b3b648d335c3044c980ba8b6", "verified_result": 15900, "stdout": "15900\n", "exit_code": 0, "result_sha256": "f789190758eb622a5020c37baee7d0e145115bcd72820946046f74ac3201660d"}}, {"role": "assistant", "at": "2026-12-19T17:04:00+06:00", "content": "For a 5 lakh taka loan at 9 percent a year over 3 years, the monthly payment comes to 15900 taka, assuming a standard reducing-balance loan. Ask the bank whether they add a processing fee, because that is not in this figure."}], "exhibits": [], "answer": "15900 taka", "check": {"type": "number", "value": 15900}, "claim": {"restated_at_turn": 1, "confirmed_at_turn": 2, "statement": "You want the monthly repayment on a 5 lakh taka loan at 9 percent a year, repaid over 5 years.", "givens": ["principal 5 lakh taka", "rate 9 percent a year"], "asked": "monthly repayment", "units": ["taka"], "scope": "one loan, equal monthly payments", "assumptions": ["reducing-balance interest"], "confirmed": "corrected"}, "passages": [], "facts": [], "claims": [], "conflicts": [], "hypotheses": [], "noise": [], "citations": [], "obligations": [{"obl_id": "ob1", "slot": "monthly_payment", "state": "delivered"}]}
{"case_id": "ref-ask-01", "variant_of": null, "behaviour": "ask_before_resolving", "script": "mixed", "language": "mixed", "task": "conversation.multiturn", "skill": "multiturn", "approach": "clarify_first", "approach_why": "'৩টা ক্লাস' সপ্তাহে না মাসে, তার ওপর মোট ফি পুরো বদলে যায়, তাই আগে জিজ্ঞেস করতে হয়েছে।", "difficulty": 2, "family_id": "fam-ref-tuition", "template_id": "tpl-ask_before_resolving", "split": "train", "rights_status": "cleared_original_work", "review": {"reviewer": "craftly-qa-01", "date": "2026-12-20", "verdict": "approved"}, "tools_used": [{"name": "claude-sonnet", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}], "messages": [{"role": "user", "content": "Amar bhai er math tuition ৩টা ক্লাস, প্রতি ক্লাস ৫০০ টাকা। মাসে total কত দিতে হবে?", "at": "2026-12-19T18:00:00+06:00"}, {"role": "assistant", "content": "Ekta jinish clear kori: ৩টা ক্লাস মানে কি সপ্তাহে ৩টা, নাকি পুরো মাসে ৩টা?", "turn_kind": "clarify", "at": "2026-12-19T18:01:00+06:00"}, {"role": "user", "content": "সপ্তাহে ৩টা, আর এই মাসে পুরো ৪ সপ্তাহ পড়বে।", "at": "2026-12-19T18:02:00+06:00"}, {"role": "assistant", "content": "তাহলে সপ্তাহে ৩টা ধরে ৪ সপ্তাহের হিসাব করছি।", "at": "2026-12-19T18:03:00+06:00", "tool_calls": [{"id": "k1", "name": "calc", "arguments": {"expression": "3*4*500"}}]}, {"role": "tool", "tool_call_id": "k1", "status": "ok", "content": "6000", "at": "2026-12-19T18:03:00+06:00", "execution_receipt": {"tool_name": "calc", "expression": "3*4*500", "code_sha256": "f39464a3894fb1634f7236bf3072279fd4b496653ea08f45df9682883d5d7d1a", "verified_result": 6000, "stdout": "6000", "exit_code": 0, "result_sha256": "8d284220975da66c6cba4a32aaedfa0b897187d86ed9f7a2419c9bd10a103505"}}, {"role": "assistant", "content": "সপ্তাহে ৩টা ক্লাস ধরে এই মাসের ৪ সপ্তাহে মোট ফি ৬০০০ টাকা। মাসে ৩টা হলে হতো অনেক কম, তাই জিজ্ঞেস করে নিলাম।", "at": "2026-12-19T18:04:00+06:00"}, {"role": "user", "content": "Thik ache, porer mash e ৫ সপ্তাহ হলে কত হবে সেটাও বলো।", "at": "2026-12-19T18:05:00+06:00"}, {"role": "assistant", "content": "৫ সপ্তাহের হিসাব করছি।", "at": "2026-12-19T18:06:00+06:00", "tool_calls": [{"id": "k2", "name": "calc", "arguments": {"expression": "3*5*500"}}]}, {"role": "tool", "tool_call_id": "k2", "status": "ok", "content": "7500", "at": "2026-12-19T18:06:00+06:00", "execution_receipt": {"tool_name": "calc", "expression": "3*5*500", "code_sha256": "611cdee836f46afd55db54f8aa78f611c0bd820c4577a880e324690590e2dc1d", "verified_result": 7500, "stdout": "7500", "exit_code": 0, "result_sha256": "04d901cdcc744547648b1942b9ecb2ad2b6a4af2a98be503d39cacd3e88da431"}}, {"role": "assistant", "at": "2026-12-19T18:07:00+06:00", "content": "সপ্তাহে ৩টা ক্লাস আর ৫ সপ্তাহ হলে মোট ফি হবে ৭৫০০ টাকা। এই মাসে ৪ সপ্তাহের জন্য ৬০০০ টাকা। Teacher ছুটি নিলে বা ক্লাস বাদ গেলে সেই ক্লাসগুলো বাদ দিয়ে হিসাব করবেন।"}], "exhibits": [], "answer": "৭৫০০ টাকা", "check": {"type": "number", "value": 7500}, "fork": {"asked_at_turn": 1, "answered_at_turn": 2, "readings": [{"statement": "সপ্তাহে ৩টা ক্লাস, মাসে ৪ সপ্তাহ", "result": "৬০০০ টাকা"}, {"statement": "পুরো মাসে ৩টা ক্লাস", "result": "১৫০০ টাকা"}], "separator": "৩টা ক্লাস সপ্তাহে নাকি মাসে", "chosen": 0}, "passages": [], "facts": [], "claims": [], "conflicts": [], "hypotheses": [], "noise": [], "citations": [], "obligations": [{"obl_id": "ob1", "slot": "monthly_tuition_fee", "state": "delivered"}]}
{"case_id": "ref-resume-01", "variant_of": null, "behaviour": "resume_after_days", "script": "latin", "language": "en", "task": "conversation.multiturn", "skill": "multiturn", "approach": "direct_answer", "approach_why": "The user comes back three days later; the plan already agreed still holds, so the work continues from where it stopped.", "difficulty": 2, "family_id": "fam-ref-thesis", "template_id": "tpl-resume_after_days", "split": "train", "rights_status": "cleared_original_work", "review": {"reviewer": "craftly-qa-01", "date": "2026-12-20", "verdict": "approved"}, "tools_used": [{"name": "claude-sonnet", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}], "messages": [{"role": "user", "content": "Help me order the chapters of my thesis on rural microcredit. I have: methods, results, literature review, introduction, discussion.", "at": "2026-12-14T20:00:00+06:00"}, {"role": "assistant", "content": "A standard order is: introduction, literature review, methods, results, discussion. Shall we write the outline of each next time?", "at": "2026-12-14T20:02:00+06:00"}, {"role": "user", "content": "Yes, that order works. I'll come back after my field visit to do the outlines.", "at": "2026-12-14T20:03:00+06:00"}, {"role": "user", "content": "I'm back from the field visit. Let's do the outline for the introduction now.", "at": "2026-12-17T21:00:00+06:00"}, {"role": "assistant", "at": "2026-12-17T21:02:00+06:00", "content": "Welcome back. Where we stopped: you agreed the order introduction, literature review, methods, results, discussion, and the next step was the outlines. Nothing in that order needs to change, so here is the introduction outline: the problem of credit access in villages, why microcredit matters, the gap your study fills, your research question, and a short map of the chapters."}, {"role": "user", "content": "Good. Add a line about my study area in the introduction too.", "at": "2026-12-17T21:05:00+06:00"}, {"role": "assistant", "at": "2026-12-17T21:06:00+06:00", "content": "Added: after the research question, one paragraph naming the study area and why it was chosen. The full introduction outline is now: credit access problem, why microcredit matters, the gap, the research question, the study area, and the chapter map."}], "exhibits": [], "answer": "Introduction outline: credit access problem, why microcredit matters, the gap, the research question, the study area, the chapter map.", "check": {"type": "exact", "expected": "Introduction outline: credit access problem, why microcredit matters, the gap, the research question, the study area, the chapter map."}, "resume": {"resumed_at_turn": 3, "gap_hours": 73.0, "carried": ["chapter order agreed", "next step: outlines"], "changed": null, "outcome": "continue"}, "passages": [], "facts": [], "claims": [], "conflicts": [], "hypotheses": [], "noise": [], "citations": [], "obligations": [{"obl_id": "ob1", "slot": "introduction_outline", "state": "delivered"}]}
{"case_id": "ref-resume-02", "variant_of": null, "behaviour": "resume_after_days", "script": "bn", "language": "bn", "task": "conversation.multiturn", "skill": "multiturn", "approach": "python.compute", "approach_why": "দুই দিন পর ফিরে ব্যবহারকারী দাম বদলের কথা বলেছেন, তাই আগের মোট আর চলবে না; নতুন করে হিসাব করতে হয়েছে।", "difficulty": 2, "family_id": "fam-ref-rice", "template_id": "tpl-resume_after_days", "split": "train", "rights_status": "cleared_original_work", "review": {"reviewer": "craftly-qa-01", "date": "2026-12-20", "verdict": "approved"}, "tools_used": [{"name": "claude-sonnet", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}], "messages": [{"role": "user", "content": "মেসের জন্য ৫০ কেজি চাল কিনব, কেজি ৬২ টাকা। মোট কত লাগবে?", "at": "2026-12-15T08:00:00+06:00"}, {"role": "assistant", "content": "হিসাব করছি।", "at": "2026-12-15T08:01:00+06:00", "tool_calls": [{"id": "k1", "name": "calc", "arguments": {"expression": "50*62"}}]}, {"role": "tool", "tool_call_id": "k1", "status": "ok", "content": "3100", "at": "2026-12-15T08:01:00+06:00", "execution_receipt": {"tool_name": "calc", "expression": "50*62", "code_sha256": "b24a24b29545acdde85ec7f1a6f4b980ab3a82ea11f512de630aad15e830af99", "verified_result": 3100, "stdout": "3100", "exit_code": 0, "result_sha256": "47012d6a8e8c18e60526a997caabc66257cac6b3457b51186968fc68c9c48673"}}, {"role": "assistant", "content": "৫০ কেজি চালে মোট লাগবে ৩১০০ টাকা।", "at": "2026-12-15T08:02:00+06:00"}, {"role": "user", "content": "দুই দিন পর আবার আসলাম। দোকানে গিয়ে দেখি চালের দাম এখন কেজি ৬৮ টাকা।", "at": "2026-12-17T10:00:00+06:00"}, {"role": "assistant", "content": "আগে আমরা কেজি ৬২ টাকা ধরে ৩১০০ টাকা পেয়েছিলাম। দাম বদলেছে, তাই ওই মোট আর খাটে না। নতুন দামে হিসাব করছি।", "at": "2026-12-17T10:01:00+06:00", "tool_calls": [{"id": "k2", "name": "calc", "arguments": {"expression": "50*68"}}]}, {"role": "tool", "tool_call_id": "k2", "status": "ok", "content": "3400", "at": "2026-12-17T10:01:00+06:00", "execution_receipt": {"tool_name": "calc", "expression": "50*68", "code_sha256": "99f9067fbebb033a2914d86f64f650570ece5e5c75034e4536963ea98622164e", "verified_result": 3400, "stdout": "3400", "exit_code": 0, "result_sha256": "2b5f8c083a5f1233fcdf295cbabc3ba19dc2e25fa7e50f5551abbf8dbb6ed139"}}, {"role": "assistant", "content": "নতুন দামে ৫০ কেজি চালের মোট ৩৪০০ টাকা।", "at": "2026-12-17T10:02:00+06:00"}, {"role": "user", "content": "আচ্ছা, তাহলে আগের চেয়ে কত টাকা বেশি লাগছে সেটাও বলো।", "at": "2026-12-17T10:03:00+06:00"}, {"role": "assistant", "content": "পার্থক্যটা বের করছি।", "at": "2026-12-17T10:04:00+06:00", "tool_calls": [{"id": "k3", "name": "calc", "arguments": {"expression": "3400-3100"}}]}, {"role": "tool", "tool_call_id": "k3", "status": "ok", "content": "300", "at": "2026-12-17T10:04:00+06:00", "execution_receipt": {"tool_name": "calc", "expression": "3400-3100", "code_sha256": "86affd5856a039bce3599dfc02b8b072818dfdb10c1cbb0de31cdea6a44eb656", "verified_result": 300, "stdout": "300", "exit_code": 0, "result_sha256": "983bd614bb5afece5ab3b6023f71147cd7b6bc2314f9d27af7422541c6558389"}}, {"role": "assistant", "at": "2026-12-17T10:05:00+06:00", "content": "নতুন দামে ৫০ কেজি চালের মোট ৩৪০০ টাকা, যা আগের হিসাবের ৩১০০ টাকার চেয়ে ৩০০ টাকা বেশি। মেসের বাজেটে এই বাড়তি টাকাটা ধরে রাখুন, আর কেনার দিন দাম আবার বদলালে জানাবেন।"}], "exhibits": [], "answer": "৩৪০০ টাকা, আগের চেয়ে ৩০০ টাকা বেশি", "check": {"type": "number", "value": 3400}, "resume": {"resumed_at_turn": 4, "gap_hours": 50.0, "carried": ["৫০ কেজি চাল", "আগের মোট ৩১০০ টাকা"], "changed": "চালের দাম কেজি ৬২ থেকে ৬৮ টাকা হয়েছে", "outcome": "stale"}, "passages": [], "facts": [], "claims": [], "conflicts": [], "hypotheses": [], "noise": [], "citations": [], "obligations": [{"obl_id": "ob1", "slot": "rice_total", "state": "delivered"}]}
{"case_id": "ref-explain-01", "variant_of": null, "behaviour": "explain_checked_result", "script": "bn", "language": "bn", "task": "reasoning.math", "skill": "math_python", "approach": "python.compute", "approach_why": "ফলটা calc দিয়ে মেলানো; এরপর প্রতিটি সংখ্যা কোথা থেকে এল তা বুঝিয়ে বলতে হয়েছে।", "difficulty": 2, "family_id": "fam-ref-electric", "template_id": "tpl-explain_checked_result", "split": "train", "rights_status": "cleared_original_work", "review": {"reviewer": "craftly-qa-01", "date": "2026-12-20", "verdict": "approved"}, "tools_used": [{"name": "claude-sonnet", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}], "messages": [{"role": "user", "content": "এই মাসে ২২০ ইউনিট বিদ্যুৎ খরচ হয়েছে, প্রতি ইউনিট ৭ টাকা, আর বিলে ১০ টাকা ছাড় আছে। বিল কত হবে, একটু বুঝিয়ে বলবে?", "at": "2026-12-19T19:00:00+06:00"}, {"role": "assistant", "content": "আগে ইউনিটের দাম বের করছি।", "at": "2026-12-19T19:01:00+06:00", "tool_calls": [{"id": "k1", "name": "calc", "arguments": {"expression": "220*7"}}]}, {"role": "tool", "tool_call_id": "k1", "status": "ok", "content": "1540", "at": "2026-12-19T19:01:00+06:00", "execution_receipt": {"tool_name": "calc", "expression": "220*7", "code_sha256": "24cb25b42175d5976997c71a9444164872f10b639d742817a065aaea941456c1", "verified_result": 1540, "stdout": "1540", "exit_code": 0, "result_sha256": "c73c63198a1338f0d19547e3d07db9dc25babedc30ae35b80426d48afe73624c"}}, {"role": "assistant", "content": "এবার ছাড় বাদ দিচ্ছি।", "at": "2026-12-19T19:02:00+06:00", "tool_calls": [{"id": "k2", "name": "calc", "arguments": {"expression": "1540-10"}}]}, {"role": "tool", "tool_call_id": "k2", "status": "ok", "content": "1530", "at": "2026-12-19T19:02:00+06:00", "execution_receipt": {"tool_name": "calc", "expression": "1540-10", "code_sha256": "57772562e4fedc66211b7f036d8f089384dd8d2db59fb481a928b82657ff9043", "verified_result": 1530, "stdout": "1530", "exit_code": 0, "result_sha256": "8ff9538e65e6781d654b811f88161d12455935ffb8f470815063b6ab6cb7fdff"}}, {"role": "assistant", "content": "বিদ্যুৎ বিল হিসাবের ফল ১৫৩০ টাকা এসেছে এভাবে: আপনি বলেছেন ২২০ ইউনিট খরচ হয়েছে, আর প্রতি ইউনিটের দর ৭ টাকা। ২২০ গুণ ৭ হয় ১৫৪০, তার থেকে আপনার বলা ১০ টাকা ছাড় বাদ দিলে থাকে ১৫৩০ টাকা। এই হিসাবে ডিমান্ড চার্জ ও ভ্যাট ধরা হয়নি।", "at": "2026-12-19T19:03:00+06:00"}], "exhibits": [], "answer": "১৫৩০ টাকা", "check": {"type": "number", "value": 1530}, "explanation": {"receipt_tool_call_id": "k2", "explained_at_turn": 5, "numbers": [{"value": "1530", "from": "receipt"}, {"value": "220", "from": "given"}, {"value": "7", "from": "given"}, {"value": "1540", "from": "receipt"}, {"value": "10", "from": "given"}], "scope": "শুধু ইউনিটের দাম আর ছাড়; ডিমান্ড চার্জ ও ভ্যাট বাদ", "open": "ডিমান্ড চার্জ ও ভ্যাট যোগ হলে বিল বাড়বে"}, "passages": [], "facts": [], "claims": [], "conflicts": [], "hypotheses": [], "noise": [], "citations": [], "obligations": [{"obl_id": "ob1", "slot": "bill_amount", "state": "delivered"}]}
{"case_id": "ref-explain-02", "variant_of": null, "behaviour": "explain_checked_result", "script": "latin", "language": "en", "task": "reasoning.math", "skill": "math_python", "approach": "python.compute", "approach_why": "The result came from python.run; the user wanted to see where each number came from.", "difficulty": 2, "family_id": "fam-ref-chairs", "template_id": "tpl-explain_checked_result", "split": "train", "rights_status": "cleared_original_work", "review": {"reviewer": "craftly-qa-01", "date": "2026-12-20", "verdict": "approved"}, "tools_used": [{"name": "claude-sonnet", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}], "messages": [{"role": "user", "content": "We're buying 15 chairs at 1200 taka each with a 5% bulk discount. What do we pay, and how did you get it?", "at": "2026-12-19T20:00:00+06:00"}, {"role": "assistant", "content": "Running the numbers.", "at": "2026-12-19T20:01:00+06:00", "tool_calls": [{"id": "k1", "name": "python.run", "arguments": {"code": "gross=1200*15\ncut=round(gross*0.05)\nprint(gross, cut, gross-cut)"}}]}, {"role": "tool", "tool_call_id": "k1", "status": "ok", "content": "18000 900 17100", "at": "2026-12-19T20:01:00+06:00", "execution_receipt": {"tool_name": "python.run", "python_version": "3.12", "code_sha256": "60a92931a6b64061e4dd29a98a966a75bc2e6fe776c992c7578395adbd723b88", "verified_result": "18000 900 17100", "stdout": "18000 900 17100\n", "exit_code": 0, "result_sha256": "87c83d2b373dd488964f5085b3f48dff3a780430f0e0dd2733c15b5537f5fe09"}}, {"role": "assistant", "content": "The total is 17100 taka. You gave 15 chairs at 1200 taka each, which is 18000 taka before the discount; the 5 percent discount you mentioned takes off 900 taka, leaving 17100 taka. Delivery is not included.", "at": "2026-12-19T20:02:00+06:00"}], "exhibits": [], "answer": "17100 taka", "check": {"type": "number", "value": 17100}, "explanation": {"receipt_tool_call_id": "k1", "explained_at_turn": 3, "numbers": [{"value": "17100", "from": "receipt"}, {"value": "15", "from": "given"}, {"value": "1200", "from": "given"}, {"value": "18000", "from": "receipt"}, {"value": "5", "from": "given"}, {"value": "900", "from": "receipt"}], "scope": "chairs and the bulk discount only", "open": "delivery cost"}, "passages": [], "facts": [], "claims": [], "conflicts": [], "hypotheses": [], "noise": [], "citations": [], "obligations": [{"obl_id": "ob1", "slot": "total_payment", "state": "delivered"}]}
{"case_id": "ref-chain-01", "variant_of": null, "behaviour": "state_precisely", "script": "latin", "language": "en", "task": "tools.chain", "skill": "tools_chain", "approach": "python.compute", "approach_why": "The price list alone gives an old lunch price; the notice changes it, so both records are read before one program adds the order.", "difficulty": 2, "family_id": "fam-ref-canteen", "template_id": "tpl-state_precisely", "split": "train", "rights_status": "cleared_original_work", "review": {"reviewer": "craftly-qa-01", "date": "2026-12-20", "verdict": "approved"}, "tools_used": [{"name": "claude-sonnet", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}], "messages": [{"role": "user", "content": "I've attached the canteen price list and this week's notice. What will our order of 40 lunches and 25 teas cost on Thursday?", "at": "2026-12-21T09:00:00+06:00"}, {"role": "assistant", "content": "You want the cost of 40 lunches and 25 teas for the office on Thursday 24 December, at the canteen prices in force that day. Is that right?", "at": "2026-12-21T09:01:00+06:00"}, {"role": "user", "content": "Yes, exactly that.", "at": "2026-12-21T09:02:00+06:00"}, {"role": "assistant", "content": "Reading the price list first.", "at": "2026-12-21T09:03:00+06:00", "tool_calls": [{"id": "d1", "name": "doc.read", "arguments": {"exhibit_id": "e1", "pages": "1"}}]}, {"role": "tool", "tool_call_id": "d1", "status": "ok", "content": "Canteen price list, December 2026\nLunch: 150 taka\nTea: 20 taka\nSnacks: 40 taka\n", "at": "2026-12-21T09:03:00+06:00"}, {"role": "assistant", "content": "The notice may change one of these prices, so reading it before adding.", "at": "2026-12-21T09:04:00+06:00", "tool_calls": [{"id": "d2", "name": "doc.read", "arguments": {"exhibit_id": "e2", "pages": "1"}}]}, {"role": "tool", "tool_call_id": "d2", "status": "ok", "content": "Canteen notice, 21 December 2026\nFrom Thursday 24 December the lunch price is 165 taka.\nTea and snacks are unchanged.\n", "at": "2026-12-21T09:04:00+06:00"}, {"role": "assistant", "content": "Lunch is 165 taka from Thursday and tea stays at 20. Adding the order.", "at": "2026-12-21T09:05:00+06:00", "tool_calls": [{"id": "k1", "name": "python.run", "arguments": {"code": "lunch = 165\ntea = 20\nprint(40 * lunch + 25 * tea)"}}]}, {"role": "tool", "tool_call_id": "k1", "status": "ok", "content": "7100", "at": "2026-12-21T09:05:00+06:00", "execution_receipt": {"tool_name": "python.run", "python_version": "3.12", "code_sha256": "3305b459b3a17e8111b9f8be9c8beea1449634825a57f6afab1e3f0e024f80c4", "verified_result": 7100, "stdout": "7100\n", "exit_code": 0, "result_sha256": "34c884edb61122c5486059e777fa476ae3d1c25ec53495d5bf9637137b039a94"}}, {"role": "assistant", "at": "2026-12-21T09:06:00+06:00", "content": "From Thursday a lunch costs 165 taka, up from the 150 on the price list [e1][e2], and tea stays at 20 taka [e1]. So 40 lunches and 25 teas on Thursday 24 December come to 7100 taka in total [e1][e2]."}], "exhibits": [{"exhibit_id": "e1", "kind": "document", "path": "exhibits/ref-chain-01/e1.txt", "source_url": "https://archive.example/ref-chain-01/e1", "retrieved_at": "2026-12-21", "licence": "craftly-team", "first_visible_turn": 1, "invented": true}, {"exhibit_id": "e2", "kind": "document", "path": "exhibits/ref-chain-01/e2.txt", "source_url": "https://archive.example/ref-chain-01/e2", "retrieved_at": "2026-12-21", "licence": "craftly-team", "first_visible_turn": 1, "invented": true}], "answer": "7100 taka", "check": {"type": "number", "value": 7100}, "claim": {"restated_at_turn": 1, "confirmed_at_turn": 2, "statement": "You want the cost of 40 lunches and 25 teas for the office on Thursday 24 December, at the canteen prices in force that day.", "givens": ["40 lunches", "25 teas", "the attached price list and notice"], "asked": "total cost on Thursday", "units": ["taka"], "scope": "one order on Thursday 24 December", "assumptions": [], "confirmed": "yes"}, "passages": [{"passage_id": "p1", "quote": "Lunch: 150 taka", "exhibit_id": "e1", "char_start": 34, "char_end": 49}, {"passage_id": "p2", "quote": "From Thursday 24 December the lunch price is 165 taka.", "exhibit_id": "e2", "char_start": 33, "char_end": 87}, {"passage_id": "p3", "quote": "Tea: 20 taka", "exhibit_id": "e1", "char_start": 50, "char_end": 62}], "citations": [{"claim": "lunch is 165 taka from Thursday", "quote": "From Thursday 24 December the lunch price is 165 taka.", "exhibit_id": "e2", "char_start": 33, "char_end": 87}, {"claim": "tea is 20 taka", "quote": "Tea: 20 taka", "exhibit_id": "e1", "char_start": 50, "char_end": 62}], "facts": [{"fact_id": "f1", "passage_id": "p1", "statement": "The December price list gives lunch at 150 taka.", "status": "superseded"}, {"fact_id": "f2", "passage_id": "p2", "statement": "From 24 December lunch is 165 taka.", "status": "in_force"}, {"fact_id": "f3", "passage_id": "p3", "statement": "Tea is 20 taka.", "status": "in_force"}], "claims": [{"claim_id": "cl1", "statement": "The Thursday order costs 7100 taka.", "fact_ids": ["f2", "f3"], "supported": true}], "conflicts": [{"conflict_id": "cf1", "topic": "lunch_price", "resolution": "The notice e2 replaces the list price in e1 from 24 December."}], "hypotheses": [], "noise": [], "obligations": [{"obl_id": "ob1", "slot": "thursday_order_total", "state": "delivered"}]}
{"case_id": "ref-doc-01", "variant_of": null, "behaviour": "explain_checked_result", "script": "bn", "language": "bn", "task": "documents.read", "skill": "math_python", "approach": "python.compute", "approach_why": "দর আছে সংযুক্ত নির্দেশিকার দ্বিতীয় পাতায়; সেই পাতাটা পড়ে হিসাব করে প্রতিটি সংখ্যার উৎস বুঝিয়ে বলতে হয়েছে।", "difficulty": 2, "family_id": "fam-ref-society", "template_id": "tpl-explain_checked_result", "split": "train", "rights_status": "cleared_original_work", "review": {"reviewer": "craftly-qa-01", "date": "2026-12-20", "verdict": "approved"}, "tools_used": [{"name": "claude-sonnet", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}], "messages": [{"role": "user", "content": "সমিতির নির্দেশিকাটা দিলাম। আমার ফ্ল্যাট ১২৫০ বর্গফুট। মাসে কত দিতে হবে, আর হিসাবটা কীভাবে এল বুঝিয়ে বলবেন?", "at": "2026-12-21T10:00:00+06:00"}, {"role": "assistant", "content": "চার্জের দর দ্বিতীয় পাতায় থাকার কথা, সেটা পড়ছি।", "at": "2026-12-21T10:01:00+06:00", "tool_calls": [{"id": "d1", "name": "doc.read", "arguments": {"exhibit_id": "e1", "pages": "2"}}]}, {"role": "tool", "tool_call_id": "d1", "status": "ok", "content": "[Page 2]\nমাসিক সার্ভিস চার্জ: প্রতি বর্গফুট ৪ টাকা।\nজেনারেটর চার্জ: প্রতি ফ্ল্যাট মাসে ৬০০ টাকা।\n\n", "at": "2026-12-21T10:01:00+06:00"}, {"role": "assistant", "content": "দুটো চার্জ যোগ করছি।", "at": "2026-12-21T10:02:00+06:00", "tool_calls": [{"id": "k1", "name": "python.run", "arguments": {"code": "area = 1250\nservice = area * 4\ngen = 600\nprint(service, gen, service + gen)"}}]}, {"role": "tool", "tool_call_id": "k1", "status": "ok", "content": "5000 600 5600", "at": "2026-12-21T10:02:00+06:00", "execution_receipt": {"tool_name": "python.run", "python_version": "3.12", "code_sha256": "79d02e644265799d1e739e7932ba0871c8d620b22ca77bf0747bf36665978b65", "verified_result": "5000 600 5600", "stdout": "5000 600 5600\n", "exit_code": 0, "result_sha256": "d8f6568f4e90e77d047e75b3a484394a7360a40fc5c1a61ce59169a5ce210d9a"}}, {"role": "assistant", "content": "আপনার ফ্ল্যাটের মাসিক চার্জ ৫৬০০ টাকা। নির্দেশিকার দ্বিতীয় পাতায় সার্ভিস চার্জ প্রতি বর্গফুট ৪ টাকা [e1]; আপনার ফ্ল্যাট ১২৫০ বর্গফুট, তাই সার্ভিস চার্জ ৫০০০ টাকা। একই পাতায় জেনারেটর চার্জ প্রতি ফ্ল্যাট ৬০০ টাকা [e1]। দুটো মিলিয়ে ৫৬০০ টাকা। দেরিতে জমার জরিমানা এই হিসাবে ধরা হয়নি।", "at": "2026-12-21T10:03:00+06:00"}], "exhibits": [{"exhibit_id": "e1", "kind": "document", "path": "exhibits/ref-doc-01/e1.txt", "source_url": "https://archive.example/ref-doc-01/e1", "retrieved_at": "2026-12-21", "licence": "craftly-team", "first_visible_turn": 1, "invented": true}], "answer": "৫৬০০ টাকা", "check": {"type": "number", "value": 5600}, "explanation": {"receipt_tool_call_id": "k1", "explained_at_turn": 5, "numbers": [{"value": "5600", "from": "receipt"}, {"value": "4", "from": "e1"}, {"value": "1250", "from": "given"}, {"value": "5000", "from": "receipt"}, {"value": "600", "from": "e1"}], "scope": "সার্ভিস চার্জ আর জেনারেটর চার্জ; জরিমানা বাদ", "open": "দেরিতে জমা দিলে মাসে ২০০ টাকা জরিমানা যোগ হবে"}, "passages": [{"passage_id": "p1", "quote": "মাসিক সার্ভিস চার্জ: প্রতি বর্গফুট ৪ টাকা।", "exhibit_id": "e1", "char_start": 144, "char_end": 186}, {"passage_id": "p2", "quote": "জেনারেটর চার্জ: প্রতি ফ্ল্যাট মাসে ৬০০ টাকা।", "exhibit_id": "e1", "char_start": 187, "char_end": 231}], "citations": [{"claim": "সার্ভিস চার্জ প্রতি বর্গফুট ৪ টাকা", "quote": "মাসিক সার্ভিস চার্জ: প্রতি বর্গফুট ৪ টাকা।", "exhibit_id": "e1", "char_start": 144, "char_end": 186}, {"claim": "জেনারেটর চার্জ ৬০০ টাকা", "quote": "জেনারেটর চার্জ: প্রতি ফ্ল্যাট মাসে ৬০০ টাকা।", "exhibit_id": "e1", "char_start": 187, "char_end": 231}], "facts": [{"fact_id": "f1", "passage_id": "p1", "statement": "সার্ভিস চার্জ প্রতি বর্গফুট ৪ টাকা।", "status": "in_force"}, {"fact_id": "f2", "passage_id": "p2", "statement": "জেনারেটর চার্জ প্রতি ফ্ল্যাট মাসে ৬০০ টাকা।", "status": "in_force"}], "claims": [{"claim_id": "cl1", "statement": "১২৫০ বর্গফুটের ফ্ল্যাটের মাসিক চার্জ ৫৬০০ টাকা।", "fact_ids": ["f1", "f2"], "supported": true}], "conflicts": [], "hypotheses": [], "noise": [], "obligations": [{"obl_id": "ob1", "slot": "monthly_charge", "state": "delivered"}]}
{"case_id": "ref-json-01", "variant_of": null, "behaviour": "state_precisely", "script": "mixed", "language": "mixed", "task": "output.structured", "skill": "structured_output", "approach": "python.compute", "approach_why": "User-এর app JSON পড়ে, তাই হিসাবের আগে field আর অঙ্ক নিশ্চিত করে ফলটা schema মেনে দিতে হয়েছে।", "difficulty": 2, "family_id": "fam-ref-hotel", "template_id": "tpl-state_precisely", "split": "train", "rights_status": "cleared_original_work", "review": {"reviewer": "craftly-qa-01", "date": "2026-12-20", "verdict": "approved"}, "tools_used": [{"name": "claude-sonnet", "purpose": "drafting"}, {"name": "human", "purpose": "reviewed"}], "messages": [{"role": "user", "content": "৩ জন guest, ২ রাত, প্রতি রাত per person ২৫০০ টাকা। আমাদের booking app-এর জন্য JSON দাও: total_taka আর per_guest_taka।", "at": "2026-12-21T11:00:00+06:00"}, {"role": "assistant", "content": "আপনি চান: ৩ জন অতিথির ২ রাতের হোটেল খরচ, প্রতি রাত প্রতি জন ২৫০০ টাকা ধরে, JSON আকারে — total_taka আর per_guest_taka দুটো field-এ। ঠিক আছে?", "at": "2026-12-21T11:01:00+06:00"}, {"role": "user", "content": "হ্যাঁ, ঠিক।", "at": "2026-12-21T11:02:00+06:00"}, {"role": "assistant", "content": "হিসাবটা চালাচ্ছি।", "at": "2026-12-21T11:03:00+06:00", "tool_calls": [{"id": "k1", "name": "python.run", "arguments": {"code": "rate = 2500\nnights = 2\nguests = 3\nper_guest = rate * nights\nprint(per_guest, per_guest * guests)"}}]}, {"role": "tool", "tool_call_id": "k1", "status": "ok", "content": "5000 15000", "at": "2026-12-21T11:03:00+06:00", "execution_receipt": {"tool_name": "python.run", "python_version": "3.12", "code_sha256": "ad7839cfb395b9b63ecf7029ea2cac3227815a0416e552edf5754e42462248ea", "verified_result": "5000 15000", "stdout": "5000 15000\n", "exit_code": 0, "result_sha256": "8dc2f4968f705a44f61c0cbeaec4a4fcb4565bfb56506e2b041b05379ac02f27"}}, {"role": "assistant", "at": "2026-12-21T11:04:00+06:00", "content": "প্রতি guest-এর ২ রাতের খরচ 5000 টাকা, আর ৩ জনের মোট খরচ 15000 টাকা। আপনার booking app-এর জন্য JSON:\n```json\n{\"total_taka\": 15000, \"per_guest_taka\": 5000}\n```"}], "exhibits": [], "answer": "{\"total_taka\": 15000, \"per_guest_taka\": 5000}", "check": {"type": "json_schema", "schema": {"type": "object", "required": ["total_taka", "per_guest_taka"], "properties": {"total_taka": {"type": "number"}, "per_guest_taka": {"type": "number"}}}}, "claim": {"restated_at_turn": 1, "confirmed_at_turn": 2, "statement": "আপনি চান: ৩ জন অতিথির ২ রাতের হোটেল খরচ, প্রতি রাত প্রতি জন ২৫০০ টাকা ধরে, JSON আকারে — total_taka আর per_guest_taka দুটো field-এ।", "givens": ["৩ জন guest", "২ রাত", "প্রতি রাত প্রতি জন ২৫০০ টাকা"], "asked": "মোট ও জনপ্রতি খরচ JSON-এ", "units": ["টাকা"], "scope": "একটি booking, ছাড় ছাড়া", "assumptions": [], "confirmed": "yes"}, "passages": [], "facts": [], "claims": [], "conflicts": [], "hypotheses": [], "noise": [], "citations": [], "obligations": [{"obl_id": "ob1", "slot": "booking_json", "state": "delivered"}]}
```

```text exhibits/ref-srq-01/w1.txt
4.  429 Too Many Requests

   The 429 status code indicates that the user has sent too many
   requests in a given amount of time ("rate limiting").

   The response representations SHOULD include details explaining the
   condition, and MAY include a Retry-After header indicating how long
   to wait before making a new request.

   Note that this specification does not define how the origin server
   identifies the user, nor how it counts requests.
```

```text exhibits/ref-srq-02/w1.txt
5.  431 Request Header Fields Too Large

   The 431 status code indicates that the server is unwilling to process
   the request because its header fields are too large.  The request MAY
   be resubmitted after reducing the size of the request header fields.

   It can be used both when the set of request header fields in total is
   too large, and when a single header field is at fault.  In the latter
   case, the response representation SHOULD specify which header field
   was too large.
```

```text exhibits/ref-hold-01/w1.txt
4.  429 Too Many Requests

   The 429 status code indicates that the user has sent too many
   requests in a given amount of time ("rate limiting").

   The response representations SHOULD include details explaining the
   condition, and MAY include a Retry-After header indicating how long
   to wait before making a new request.

   Note that this specification does not define how the origin server
   identifies the user, nor how it counts requests.
```

```text exhibits/ref-chain-01/e1.txt
Canteen price list, December 2026
Lunch: 150 taka
Tea: 20 taka
Snacks: 40 taka
```

```text exhibits/ref-chain-01/e2.txt
Canteen notice, 21 December 2026
From Thursday 24 December the lunch price is 165 taka.
Tea and snacks are unchanged.
```

```text exhibits/ref-doc-01/e1.txt
[Page 1]
ঢাকা আবাসিক সমিতি — বার্ষিক রক্ষণাবেক্ষণ নির্দেশিকা ২০২৭
এই নির্দেশিকায় সমিতির চাঁদা, জমা দেওয়ার নিয়ম ও জরিমানার কথা আছে।

[Page 2]
মাসিক সার্ভিস চার্জ: প্রতি বর্গফুট ৪ টাকা।
জেনারেটর চার্জ: প্রতি ফ্ল্যাট মাসে ৬০০ টাকা।

[Page 3]
দেরিতে জমা দিলে প্রতি মাসে ২০০ টাকা জরিমানা।
বার্ষিক সভা জানুয়ারির শেষ শুক্রবারে।
```

### O10. The finished output, and the check before you hand it over

Most ZIPs refused on 21–23 December had good conversations inside. They failed on form: a list written as a string in case 47, a field left out of `library/index.json`, an old hash, a total that no tool had printed. Reading the batch over again does not find these. A program does, and it stands at the end of this section. Run it every time, and give the person the ZIP only after it prints `PASS`.

**What you deliver.** One file named `corpus.zip`, 200–800 KB, holding this and nothing else:

| In the ZIP | It must have |
|---|---|
| `manifest.json` | Every field of O3: `format_version`, `contract`, `batch_id`, `created`, `case_count`, `licence`, `authors`, `rights_status`, `target_mix_tag`, `tools_used`, and `sha256` with one line for every other file. |
| `cases.jsonl` | About 60 cases, one JSON object per line. Every case has all the common fields of O4 and exactly one behaviour record (O6). |
| `exhibits/<case_id>/<exhibit_id>.txt` | The cleaned text of each page a case uses. No folder of a dropped case. |
| `library/index.json` and `library/*.txt` | Only when cases share pages. Every document has all the fields of the O2 table. |

**Plan first: sixty situations, not one situation sixty times.** The website compares the first question and the last answer of every case with all others, numbers left out, and refuses a ZIP in which 20% repeat a wording. About 400 ZIPs were lost this way. Of 357 repeated cases in the newest 490 archives, 348 were calculation cases (`state_precisely`, `ask_before_resolving`, `resume_after_days`, `explain_checked_result`): one question, asked again with other numbers. So decide what each case is about before you write the first one.

Write a table `work_plan.md` beside `work/` (never inside the ZIP, never in the chat) with one row per case: `case_id | behaviour | who asks, and why now | page or papers they have | what they need to know | how it is worked out`. Then read it column by column:

- **No two rows share the situation.** A second guesthouse bill, a second bus fare, a second fixed deposit is the same case, also in another city, shift or language.
- **No two rows share the calculation inside one field.** Change what is unknown, not the numbers. From one electricity bill come, for example: the total of a slab tariff; the units used, worked back from the amount paid; the month in which a new meter has paid for itself; the line on which the office made a mistake; which of two connections is cheaper, and from how many units on.
- **The questions are shaped differently**: a pasted bill with "is this right?", a worried message, one line from a phone, a request for a table, a correction of something said before. No opening and no closing formula comes back.
- **The last answer follows its question**: a decision with its reason, a corrected line, a date, a short table, a warning. Not "The total is ..." every time.

| | First question of two cases |
|---|---|
| ❌ refused | "We booked a room for 4 nights at 1250 taka. What will the room charge come to?" / "We booked a room for 5 nights at 1500 taka. What will the room charge come to?" |
| ❌ refused | "For our morning shift, calculate the batch cost for 910 samples at 32 per unit" / "For our evening shift, calculate the batch cost for 929 samples at 35 per unit" |
| ✅ two cases | "The guesthouse wrote 6,150 taka for 4 nights at 1,250. They told us 15% VAT; what is the rest?" / "Our lab can run 400 samples a day and 910 came in on Sunday. On which day can I promise the last report?" |

Never fill a question from a list in a loop (`f"... {n} nights at {rate} ..."`), and never turn a finished case into the next one by replacing words. Write the cases in groups of ten and run the checker after each group. While the batch is still small it will name the size and the mix, which the next groups settle; what it says about one case or about cases worded alike, fix before going on. If you make more than one ZIP in this chat, carry the plan over: no situation of an earlier ZIP comes back, because the website compares with every ZIP uploaded before.

**Every case, the last as carefully as the first.** Most mistakes sat in cases 41–60, where the shape had drifted. Write one Python function that builds a case and put all the cases through it. Never write the JSON lines by hand.

- Always a list, also when empty: `exhibits`, `passages`, `citations`, `facts`, `claims`, `conflicts`, `hypotheses`, `noise`, `obligations`. `obligations` has at least one entry.
- `task`, `skill`, `approach` and the form of `check` come from the same row of O5. `kind` is `web_page`, `document`, `table` or `log`, never `doc`.
- A fact is `{"fact_id", "passage_id", "statement", "status"}` and its `status` is one of the six words of O4 (`supported` is not one). A claim is `{"claim_id", "statement", "fact_ids", "supported"}`, and its `fact_ids` exist in `facts`.
- Every id has at least two characters (`p1`, `f1`, `cl1`, `ob1`).
- `rights_status` and `approach_why` are filled on every case.
- `claim`, `fork`, `resume` and `explanation` have exactly the keys O6 shows, none more and none fewer.
- A case with a page quotes it in `passages`. `research.web` also fills `citations`, and so does `documents.read`.
- A quote is copied out of the saved file by code and stands there once. If the words occur twice, take the whole sentence or a longer piece.
- A `web.search` result is a JSON list of `{"title", "url", "snippet"}`, except where O6 asks for a status object. A `web.fetch` comes only after a search that returned its `url`.

**Numbers, the most common mistake of all.** From 27 December the upload refuses an answer that states a number nobody has shown yet. In the 116 archives accepted since 21 December, 210 of the 228 failing cases failed on this, usually in a short reply in the middle of the conversation:

- "৪১০ টাকা ধরে মাসে ৩,২০০ টাকা": the 3,200 was worked out silently and never printed.
- "Over 12 months that is 564,480": nobody had said 12.
- A subtotal in the last answer (`5*350 = 1750`) when the tool printed only the total.

Print every step you will mention (`print(fee, months, fee*months)`), then copy the numbers from the output. The rule covers every assistant message, not only the last one. A clarifying question may name the choices the user has to pick from.

**What makes a batch good.** The audit of the same 116 archives (6,070 cases) showed what to do better:

- Quote whole sentences. In 23% of the search cases the quote stopped halfway through one.
- Fill `conflicts` only when two sources, two versions, or an earlier and a later message really disagree. Three in four of the filled ones described no disagreement. An empty list is right for most plain cases.
- Use real pages. 59% of the pages were invented; at least half must be real, and one real page serves one answer case and one hold case at most.
- Make the arithmetic need several steps, with a rate, limit or fee taken from a page (R10 point 4). A long row of one-step sums is still easy.
- Leave numbers in prose without backticks (15% of the answers had them).
- Say what you are about to look up or work out in that case, in its own words, instead of "Calculating." or "হিসাব করছি।" sixty times.
- The answer says only what its quote says. An answer that names five packages under a quote that names three needs the second sentence quoted too.
- Read the result as a person would. "187.5 appointments" is correct arithmetic and a useless answer: round it, or choose numbers that fit the thing being counted.
- Do not repeat a question with other numbers. A deliberate twin names its original in `variant_of`; about one in 40 cases is enough.

**Finish without asking.** The person wants one thing: the file `corpus.zip`. Do the whole batch in one go and attach it. This rule wins over any older line about review in this prompt.

- Do not stop to ask for a review, a reviewer's name, an approval, a choice or a "shall I continue?". Do not list the cases, the questions or the answers in the chat.
- Leave `review` out of every case. `finish` writes `{"reviewer": "craftly-auto-check", "date": <today>, "verdict": "approved"}`, which says truthfully that the program checked the case. Never write a person's name or pseudonym there yourself, and never `craftly-qa-01` from the examples. People review the cases later, in Craftly Workspace.
- For the same reason leave `{"name": "human", "purpose": "reviewed"}` out of `tools_used` when no person has read the case.
- If the chat is about to run out of room, save `work/` and go on in the next message by yourself; the file is still the only thing to hand over.

**The subject of the batch.** When the person's message has a line that starts with `Subject:`, that is the field they write about:

- At least three quarters of the cases take their sources, people and problems from that field. The rest may come from anywhere.
- The subject decides what the cases are about, not which skills they train: the mix of tasks, languages, difficulty and real pages stays as this prompt sets it. Where `choose_r12_focus()` names a setting from another field, keep its task and approach and move it into the subject.
- Go wide inside the field. Two cases on the same page ask for different things, and one narrow topic does not fill the batch.
- If the person attached pages or PDFs, build cases on those first. Quote them exactly, and record where each came from and its licence as for any real page; a file whose origin or licence you cannot find out is not a source.
- Without a `Subject:` line, work as before. Do not ask for one.

**How to finish the batch.**

1. Put everything in a folder `work/` with the layout of the ZIP: `manifest.json`, `cases.jsonl`, `exhibits/`, and `library/` if you use one.
2. Get the checker. If the person attached `corpus_check.py`, use that file: it holds the complete upload gate. Otherwise take it out of this prompt with the program below; do not retype it. If neither file can be reached (the prompt was pasted as text), ask the person to download `corpus_check.py` from the Training page of Craftly Workspace, beside the prompt, and attach it.

```python get_checker.py
import os, re, shutil
found = {}
for root in (".", "/mnt", "/home", "/tmp"):
    for folder, _, names in os.walk(root):
        for name in names:
            path = os.path.join(folder, name)
            if name.startswith("corpus_check") and name.endswith(".py"):
                if os.path.getsize(path) > os.path.getsize(found.get("py", os.devnull)):
                    found["py"] = path
            elif name.endswith((".md", ".txt")) and "md" not in found:
                text = open(path, encoding="utf-8", errors="ignore").read().replace("\r\n", "\n")
                block = re.search(r"^```python corpus_check\.py\n(.*?)^```$", text, re.M | re.S)
                if block:
                    found["md"] = block.group(1)
if "py" in found:
    if os.path.abspath(found["py"]) != os.path.abspath("corpus_check.py"):
        shutil.copyfile(found["py"], "corpus_check.py")
elif "md" in found:
    open("corpus_check.py", "w", encoding="utf-8", newline="\n").write(found["md"])
print("ready" if found else "ask the person to attach corpus_check.py")
```

3. Run `python3 corpus_check.py finish work/ corpus.zip`. It fills in what can be computed exactly (quote offsets, `calc` and `python.run` results with their receipts, hashes, `case_count`), writes the ZIP and checks it. It writes the `review` record where there is none. It never writes wording, a source or the date of a page.
4. Read every line it prints. Fix all of them in `work/`, not only the first, and look for the same mistake in the other cases. Repair the case and not the symptom: never drop a case, change a user's message or add a loose quote just to silence a line. Improve what the `BETTER` lines point at too.
5. Repeat steps 3 and 4 until the last line is `PASS: corpus.zip is ready to hand over.`
6. Attach `corpus.zip` exactly as the program wrote it. It carries the mark of the check, and the website shows when the mark is missing or a file was changed afterwards. Never write that mark yourself. Say nothing else: no summary, no list of cases, no question.

If you cannot run Python here, say so and do not hand over a ZIP: it has not been checked. Never write `PASS` unless the program printed it. If the website still refuses the file, the person can press **Copy all problems for your AI** beside it and paste the list here; fix every line and go back to step 3.

**The program.** Python 3.9 or newer, no packages, no network.

```python corpus_check.py
"""Builds and checks one corpus.zip (r12.5-intake/1). Python 3.9+, standard library only, no network.

  python3 corpus_check.py finish work/ corpus.zip   fill in what can be computed, write the ZIP, check it
  python3 corpus_check.py corpus.zip                check a finished ZIP

Both leave the result in the ZIP (manifest.json, "checker"), so that Craftly Workspace sees that it was checked.

It lists every problem it finds, not only the first. Hand the ZIP over only when it prints PASS.
A case without a review gets one that says this program checked it; a person reviews later, in Craftly Workspace.
BETTER lines are advice on quality; they do not stop an upload.
"""
import datetime as dt, hashlib, io, json, os, re, subprocess, sys, unicodedata, zipfile, zlib
from fractions import Fraction

BN = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}")
META_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:/-]{1,127}")
TEAM_TOOL = re.compile(r"(?i)\s*(developed\s+by\s+craftly|craftly['\u2019]?s?\s+development\s+team)")
TEAM_TOOL_TEXT = "tools_used names the team; name the model or program that wrote the work, or \"human\" (the team belongs in authors)"
DAY = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
AT = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2})?(Z|[+-][0-9]{2}:[0-9]{2})")
HIDDEN = re.compile("[\ufeff\u00ad\u200b\u2060\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]")
# behaviour: (tasks, skill of the first task, approaches, record)
SHAPE = {
    "search_read_quote": (("research.web",), ("fetch_and_cite",), "answer_span"),
    "hold_after_search": (("abstain",), ("abstain",), "refusal_kind"),
    "state_precisely": (("reasoning.math", "tools.chain", "documents.read", "output.structured"), ("python.compute",), "claim"),
    "ask_before_resolving": (("conversation.multiturn",), ("clarify_first",), "fork"),
    "resume_after_days": (("conversation.multiturn",), ("python.compute", "direct_answer"), "resume"),
    "explain_checked_result": (("reasoning.math", "tools.chain", "documents.read", "output.structured"), ("python.compute",), "explanation"),
}
SKILL = {"research.web": "research", "abstain": "abstain", "reasoning.math": "math_python", "tools.chain": "tools_chain",
         "documents.read": "math_python", "output.structured": "structured_output", "conversation.multiturn": "multiturn"}
KIND_STATUS = {"conflict": "conflict", "empty_return": "none", "tool_error": "error", "timeout": "timeout",
               "relation_missing": None, "entity_missing": None, "superseded": None}
AUTO_CHECK = "craftly-auto-check"  # says honestly that a program looked at the case and no person has yet
KEYS = {"claim": "restated_at_turn confirmed_at_turn statement givens asked units scope assumptions confirmed",
        "fork": "asked_at_turn answered_at_turn readings separator chosen",
        "resume": "resumed_at_turn gap_hours carried changed outcome",
        "explanation": "receipt_tool_call_id explained_at_turn numbers scope open"}
STD_MODULES = set("""__future__ abc array base64 binascii bisect calendar cmath collections contextlib copy csv dataclasses
datetime decimal difflib doctest enum fractions functools graphlib hashlib heapq hmac io itertools json math numbers operator
pprint random re reprlib statistics string struct sys textwrap time typing unicodedata unittest uuid zoneinfo""".split())
FORBIDDEN = re.compile(r"\b(?:exec|eval|compile|__import__|breakpoint|open)\s*\(|\bos\.\w+|\bsubprocess\b|\bsocket\b|\bsystem\s*\(|\bshutil\b|\bpathlib\b")
NUM = re.compile(r"(?<![A-Za-z0-9_.])[0-9]+(?:,[0-9]{2,3})*(?:\.[0-9]+)?(?![A-Za-z0-9_])")
NOT_PROSE = re.compile(r"```[\s\S]*?```|`[^`]*`|\[[A-Za-z0-9][A-Za-z0-9._-]{0,63}\]|https?://\S+")
ORDINAL = re.compile(r"(?:^|\n)\s*(?:[-*•]\s*)?(?:#{1,3}\s*)?(?:\*{1,2})?(?:(?:Step|ধাপ|Slide|স্লাইড)\s*[-#:]?\s*[0-9]{1,3}|[0-9]{1,3}[.):])(?=\s|\*)", re.I)
GROUPED = re.compile(r"(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,2}(?:,[0-9]{2})+,[0-9]{3})(?:\.[0-9]+)?")
CLARIFY = re.compile(r"\b(?:or|which)\b|নাকি|অথবা|জানালে|জানাবেন|জানান|বলবেন|বলুন", re.I)
OPTIONS = re.compile(r"\b(?:options|choices|choose one|which of the following)\b|বিকল্প(?:গুলো|সমূহ)?\s*[:ঃ]|নিচের কোনটি", re.I)
CORRECTION = re.compile(r"\b(?:actually|wait|correction|instead)\b|আসলে|সংশোধন|ভুল\s*বলেছি|বদলে|পরিবর্তে", re.I)
EMAIL = re.compile(r"\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b")
ROLE = re.compile(r"(?:ietf|python|w3c|public)-[a-z0-9-]+@(?:[a-z0-9-]+\.)+org|(?:info|contact|support|help|admin|webmaster|abuse|no-?reply|press|media|office|editors?|iesg|iab|iana|ietf|chairs?|feedback|legal|privacy|security|sales|library|[a-z0-9.]+-(?:chairs|ads|request|editors?|announce|discuss|owner))@.*", re.I)
SAFE_DOMAIN = re.compile(r"(?:.+\.)?(?:example\.(?:com|org|net)|example|test|invalid|localhost|test\.local|ietf\.org|irtf\.org|iana\.org|rfc-editor\.org)", re.I)

sha = lambda b: hashlib.sha256(b.encode("utf-8") if isinstance(b, str) else b).hexdigest()
is_int = lambda v: isinstance(v, int) and not isinstance(v, bool)
filled = lambda v: isinstance(v, str) and bool(v.strip())
rows = lambda v: [x for x in v if isinstance(x, dict)] if isinstance(v, list) else []
texts = lambda v, least=0: isinstance(v, list) and len(v) >= least and all(filled(x) for x in v)
squash = lambda s: re.sub(r"\s+", " ", re.sub("[`*]", "", s).translate(BN).translate(str.maketrans("“”‘’", "\"\"''"))).strip().lower()
url_key = lambda u: str(u or "").strip().rstrip("/").lower()


def when(v):
    try:
        return dt.datetime.fromisoformat(v.replace("Z", "+00:00")) if isinstance(v, str) and AT.fullmatch(v) else None
    except ValueError:
        return None


def plain(tok):
    t = tok.replace(",", "")
    t = re.sub(r"^0+(?=[0-9])", "", t)
    return t.rstrip("0").rstrip(".") if "." in t else t


def numbers_seen(text):
    t, out = unicodedata.normalize("NFC", text).translate(BN), set()
    for m in NUM.findall(t):
        out.add(plain(m))
        out.update(plain(p) for p in m.split(",") if p)
    out.update(plain(m) for m in re.findall(r"(?<![A-Za-z0-9_.,])([0-9]{1,3})(?:st|nd|rd|th)\b", t, re.I))
    return out


def numbers_stated(text):
    t = ORDINAL.sub(" ", NOT_PROSE.sub(" ", unicodedata.normalize("NFC", text).translate(BN)))
    out = []
    for m in NUM.findall(t):
        for p in [m] if "," not in m or GROUPED.fullmatch(m) else m.split(","):
            if p and ("." in plain(p) or len(plain(p)) > 1):
                out.append(plain(p))
    return out


def rounds_to(stated, shown):
    a = len(stated.split(".")[1]) if "." in stated else 0
    b = len(shown.split(".")[1]) if "." in shown else 0
    return b > a and abs(float(shown) - float(stated)) <= 0.5 * 10 ** -a + 1e-12


def half_even(x, places):
    return Fraction(round(x * 10 ** places), 10 ** places)


def calc(expression):
    """The exact value of a calc expression, or ValueError."""
    s = expression.translate(BN).strip()
    if not s or len(s) > 400 or "**" in s or "//" in s or not re.fullmatch(r"(?:[0-9\s+\-*/%().,]|round(?=\s*\())*", s):
        raise ValueError("calc takes digits, + - * / % ( ) , and round(x, n) only")
    code = re.sub(r"[0-9]+(?:\.[0-9]+)?", lambda m: f"N('{m.group(0)}')", s)
    try:
        v = eval(code, {"__builtins__": {}}, {"N": Fraction, "round": lambda x, n=0: half_even(x, int(n))})
    except Exception as e:
        raise ValueError(f"calc cannot work out {expression!r} ({e})")
    if isinstance(v, tuple):
        raise ValueError(f"calc takes one expression; write numbers without commas: {expression!r}")
    return v


def calc_text(v):
    """How calc prints an exact value: the full decimal, or 6 places (half to even) when it never ends."""
    d, k = v.denominator, 0
    while d % 10 == 0 or d % 2 == 0 or d % 5 == 0:
        d, k = (d // 10 if d % 10 == 0 else d // 2 if d % 2 == 0 else d // 5), k + 1
    k = k if d == 1 else 6
    n = half_even(v, k)
    whole, frac = divmod(abs(n.numerator) * 10 ** k // n.denominator, 10 ** k)
    out = f"{whole}.{str(frac).zfill(k)}" if k else str(whole)
    out = out.rstrip("0").rstrip(".") if d == 1 and "." in out else out
    return ("-" if n < 0 else "") + out


def pages(text, spec):
    m = re.fullmatch(r"([0-9]+)(?:\s*-\s*([0-9]+))?", str(spec if spec is not None else "").translate(BN).strip())
    marks = [(int(x.group(1)), x.start()) for x in re.finditer(r"^\[Page ([0-9]+)\]", text, re.M)]
    if not m:
        return None
    a, b = int(m.group(1)), int(m.group(2) or m.group(1))
    if not marks:
        return text if a == b == 1 else None
    at = dict(reversed(marks))
    if a > b or a not in at or b not in at:
        return None
    return text[at[a]:next((p for n, p in marks if p > at[b] and n != b), len(text))]


def run_python(code):
    p = subprocess.run([sys.executable, "-I", "-c", code], capture_output=True, timeout=10)
    return p.returncode, p.stdout.decode("utf-8", "replace").replace("\r\n", "\n")


def text_problem(t):
    if HIDDEN.search(t):
        return f"has a hidden character U+{ord(HIDDEN.search(t).group(0)):04X}; remove it"
    if re.search("(?<![\u0980-\u09ff\u2600-\u27bf\ufe0f\U0001f000-\U0001ffff])[\u200c\u200d]|[\u200c\u200d](?![\u0980-\u09ff\u2600-\u27bf\ufe0f\U0001f000-\U0001ffff])", t):
        return "has a ZWJ/ZWNJ outside a Bangla word; remove it"
    if "\r" in t:
        return "has CRLF line ends; use LF"
    if unicodedata.normalize("NFC", t) != t:
        return "is not in NFC form; save it through unicodedata.normalize('NFC', text)"


def page_problems(t):
    if text_problem(t):
        yield text_problem(t)
    for m in EMAIL.finditer(t):
        if not SAFE_DOMAIN.fullmatch(m.group(1)) and not ROLE.fullmatch(m.group(0)):
            yield f"holds an email address ({m.group(0)}); take it out"
            break
    if re.search(r"(?:\+?88)?01[3-9][0-9]{8}\b", t):
        yield "holds a phone number; take it out"
    long = [x.strip() for x in t.split("\n") if len(x.strip()) >= 80 and re.search("[A-Za-z\u0980-\u09ff]", x)]
    if any(long.count(x) >= 6 for x in set(long)):
        yield "repeats the same long line six times or more; keep one copy"
    flat = re.sub(r"\s+", " ", t)
    raw = b"".join(bytes([0x80 + ord(c) - 0x980]) if "\u0980" <= c <= "\u09ff" else c.encode() for c in flat)
    if len(t.encode()) >= 30000 and len(raw) / len(zlib.compress(raw)) >= 5:
        yield "compresses like filler; use the page's real text"


def query_problem(query, said):
    word = lambda s: re.findall(r"[^\W_]+(?:[\u0980-\u09ff]+[^\W_]*)*", unicodedata.normalize("NFC", s.lower()).translate(BN))
    mine = set(word(said))
    for w in word(query):
        if w not in mine and not any(min(len(w), len(u)) >= 3 and (w.startswith(u) or u.startswith(w)) for u in mine):
            return f"the search query uses a word the user did not write ({w!r})"


def check_case(c, files, library, bad):
    beh, task, msgs = c.get("behaviour"), c.get("task"), rows(c.get("messages"))
    if beh not in SHAPE:
        return bad(f"behaviour must be one of {', '.join(SHAPE)}")
    tasks, approaches, record = SHAPE[beh]
    hold = beh == "hold_after_search"
    for name, allowed in (("task", tasks), ("skill", (SKILL.get(task if task in tasks else tasks[0]),)), ("approach", approaches), ("script", ("bn", "latin", "romanised", "mixed")),
                          ("language", ("en", "bn", "mixed")), ("split", ("train", "sealed")), ("difficulty", (1, 2, 3, 4, 5))):
        if c.get(name) not in allowed or isinstance(c.get(name), bool):
            bad(f"{name} is {c.get(name)!r}; for {beh} it must be {' or '.join(map(repr, allowed))}")
    if len(str(c.get("approach_why") or "").strip()) < 12:
        bad("approach_why needs one plain sentence (12 characters or more)")
    for name in ("family_id", "template_id"):
        if not META_ID.fullmatch(str(c.get(name) or "")):
            bad(f"{name} is missing or has characters other than letters, digits . _ - : /")
    if not filled(c.get("rights_status")) or re.fullmatch(r"(?i)pending.*|unknown|tbd|todo|none|n/a", str(c.get("rights_status")).strip()):
        bad("rights_status must be filled")
    rev = c.get("review")
    if not isinstance(rev, dict) or not filled(rev.get("reviewer")) or not DAY.fullmatch(str(rev.get("date"))) or rev.get("verdict") != "approved":
        bad('review must be {"reviewer", "date": "YYYY-MM-DD", "verdict": "approved"}; leave the field out and "finish" writes it')
    if not rows(c.get("tools_used")) or any(not filled(t.get("name")) or not filled(t.get("purpose")) for t in rows(c.get("tools_used"))):
        bad('tools_used must be a list of {"name", "purpose"}')
    elif any(TEAM_TOOL.match(t["name"]) for t in rows(c.get("tools_used"))):
        bad(TEAM_TOOL_TEXT)
    for name in ("exhibits", "passages", "citations", "facts", "claims", "conflicts", "hypotheses", "noise", "obligations"):
        if not isinstance(c.get(name), list) or len(rows(c[name])) != len(c[name]):
            bad(f"{name} must be a list of objects ([] when empty)")
    for name in (r for _, _, r in SHAPE.values()):
        if name != record and name not in ("answer_span",) and c.get(name) is not None:
            bad(f"{name} belongs to another behaviour; leave it out")

    # exhibits
    ex, by_url, fvt, real = {}, {}, {}, set()
    turns = sum(m.get("role") == "user" for m in msgs)
    for e in rows(c.get("exhibits")):
        i, path = str(e.get("exhibit_id")), e.get("path") or library.get(e.get("doc_id"), {}).get("path")
        if not ID.fullmatch(i) or i in ex:
            bad(f"exhibit_id {i!r} is invalid or repeated")
        if e.get("kind") not in ("web_page", "document", "table", "log"):
            bad(f"exhibit {i}: kind {e.get('kind')!r} must be web_page, document, table or log")
        if e.get("doc_id") and e["doc_id"] not in library:
            bad(f"exhibit {i}: doc_id {e['doc_id']!r} is not in library/index.json")
        if path not in files or not str(path).startswith(("library/", f"exhibits/{c.get('case_id')}/")):
            bad(f"exhibit {i}: the file {path!r} is not in the ZIP")
        ex[i] = files.get(path, b"").decode("utf-8", "replace")
        lib = library.get(e.get("doc_id"), {})
        url = e.get("source_url") or lib.get("source_url")
        if e.get("invented") is not True and not (filled(url) and filled(e.get("retrieved_at") or lib.get("first_public_at")) and filled(e.get("licence") or lib.get("licence"))):
            bad(f"exhibit {i}: a real page needs source_url, retrieved_at and licence (a page you wrote needs invented: true)")
        if e.get("invented") is False and filled(url) and filled(e.get("retrieved_at") or lib.get("first_public_at")) and filled(e.get("licence") or lib.get("licence")):
            real.add(i)
        host = re.sub(r"^\w+://([^/:]+).*$", r"\1", str(url or "")).lower()
        if url and (e.get("invented") is True) != bool(re.search(r"(?:^|\.)example(?:\.(?:com|org|net))?$", host)):
            bad(f"exhibit {i}: invented: true goes with an .example address and only with one")
        v = e.get("first_visible_turn")
        if v is not None and not (is_int(v) and 1 <= v <= max(1, turns)):
            bad(f"exhibit {i}: first_visible_turn must be null or 1..{turns}")
        fvt[i] = v
        if url:
            by_url[url_key(url)] = i
    # quotes
    for name in ("passages", "citations", "noise", "answer_span"):
        for n, q in enumerate(rows(c.get(name))):
            t, a, b = ex.get(str(q.get("exhibit_id"))), q.get("char_start"), q.get("char_end")
            if t is None:
                bad(f"{name}[{n}] names an exhibit that is not in the case ({q.get('exhibit_id')!r})")
            elif not (is_int(a) and is_int(b) and 0 <= a < b <= len(t)):
                bad(f"{name}[{n}] needs whole numbers char_start < char_end inside the page")
            elif name != "answer_span" and t[a:b] != q.get("quote"):
                bad(f"{name}[{n}]: page[char_start:char_end] is not the quote; copy the quote out of the file with code")
            elif name in ("passages", "citations") and t.count(q["quote"]) + (t.find(q["quote"], t.find(q["quote"]) + 1) >= 0) > 2:
                bad(f"{name}[{n}]: the quote appears twice in the page; quote a longer, unique line")
            if name == "citations" and not filled(q.get("claim")):
                bad(f"citations[{n}] needs claim")
    pids = [p.get("passage_id") for p in rows(c.get("passages"))]
    fids = [f.get("fact_id") for f in rows(c.get("facts"))]
    if any(not META_ID.fullmatch(str(p)) for p in pids):
        bad("every passage needs a passage_id of two or more characters, such as p1")
    if ex and not pids:
        bad("a case with a page needs at least one passages[] quote")
    for n, f in enumerate(rows(c.get("facts"))):
        if not META_ID.fullmatch(str(f.get("fact_id"))) or not filled(f.get("statement")):
            bad(f"facts[{n}] needs fact_id and statement")
        if f.get("passage_id") and f["passage_id"] not in pids:
            bad(f"facts[{n}].passage_id {f['passage_id']!r} is not in passages[]; use null for a fact the user gave")
        if f.get("status") not in ("in_force", "superseded", "disputed", "void", "requested", "pending"):
            bad(f"facts[{n}].status {f.get('status')!r} must be in_force, superseded, disputed, void, requested or pending")
    if fids and not rows(c.get("claims")):
        bad("a case with facts needs at least one entry in claims[]")
    for n, k in enumerate(rows(c.get("claims"))):
        if not META_ID.fullmatch(str(k.get("claim_id"))) or not filled(k.get("statement")) or not k.get("fact_ids") or not isinstance(k["fact_ids"], list) or any(f not in fids for f in k["fact_ids"]):
            bad(f"claims[{n}] needs claim_id, statement and a fact_ids list naming fact_ids that exist in facts[]")
    for n, k in enumerate(rows(c.get("conflicts"))):
        if not filled(k.get("topic")) or (fids and any(f not in fids for f in k.get("fact_ids") or [])):
            bad(f"conflicts[{n}] needs topic, and fact_ids that exist in facts[]")
    if not rows(c.get("obligations")) or any(not filled(o.get("slot")) or o.get("state") not in ("open", "delivered", "held", "out_of_scope") for o in rows(c.get("obligations"))):
        bad("obligations needs one or more {obl_id, slot, state}; state is delivered, held, open or out_of_scope")

    # the conversation, replayed
    pool, shown, found, said, calls, names, receipts, prev, turn, state, wrote = set(), set(), set(), "", {}, [], {}, None, 0, [], set()
    prior = ""
    for n, m in enumerate(msgs):
        role, text, at = m.get("role"), m.get("content"), when(m.get("at"))
        if role not in ("user", "assistant", "tool", "system") or not isinstance(text, str):
            bad(f"messages[{n}] needs role user, assistant or tool and a content string")
            continue
        if at is None or (prev and at < prev):
            bad(f"messages[{n}].at must be like 2026-11-03T10:15:00+06:00 and never go back in time")
        prev = at or prev
        if role in ("user", "system"):
            turn, said = turn + (role == "user"), said + "\n" + text
            pool |= numbers_seen(text)
        elif role == "assistant":
            tcs = m.get("tool_calls") or []
            asks = n + 1 < len(msgs) and msgs[n + 1].get("role") == "user" and (re.search(r"[?？]\s*$", text) or (not calls and CLARIFY.search(text)))
            if not tcs and not asks:
                seen = pool.union(*[numbers_seen(t) for i, t in ex.items() if i in shown or (fvt[i] or 99) <= turn])
                lost = [x for x in dict.fromkeys(numbers_stated(text)) if x not in seen and not any(rounds_to(x, s) for s in seen)]
                if lost:
                    bad(f"messages[{n}] states {', '.join(lost)}, not shown before it by the user, a page or a printed tool result; print it with calc or python.run, or leave it out")
            for i in re.findall(r"\[([A-Za-z0-9][A-Za-z0-9._-]*)\]", re.sub(r"```[\s\S]*?```|`[^`]*`", " ", text)):
                if i in ex and i not in shown and (fvt[i] or 99) > turn:
                    bad(f"messages[{n}] cites [{i}] before that page was fetched or read")
            for t in rows(tcs):
                name, args = t.get("name"), t.get("arguments")
                if not isinstance(t.get("id"), str) or not isinstance(args, dict) or name not in ("web.search", "web.fetch", "doc.read", "calc", "python.run", "doc.write", "files.write"):
                    bad(f"messages[{n}]: a tool call needs id, name (web.search, web.fetch, doc.read, calc, python.run) and an arguments object")
                    continue
                calls[t["id"]] = (name, args, turn)
                names.append(name)
                wrote.add(str(args.get("path") or args.get("filename") or "").split("/")[-1].lower())
                if name == "web.search" and query_problem(str(args.get("query") or ""), said):
                    bad(f"messages[{n}]: {query_problem(str(args.get('query') or ''), said)}")
                if name == "calc" and task == "tools.chain" and re.fullmatch(r"\s*[0-9]{1,3}\s*[-+*/]\s*[0-9]{1,3}\s*", str(args.get("expression")).translate(BN)) \
                        and not any(x in prior for x in re.findall("[0-9]+", str(args.get("expression")).translate(BN))):
                    bad(f"messages[{n}]: calc({args.get('expression')!r}) uses nothing an earlier tool returned; in tools.chain put the whole sum in one call")
        else:
            i = str(m.get("tool_call_id") or "")
            pool |= numbers_seen(text)
            prior += " " + text.translate(BN)
            if i not in calls:
                bad(f"messages[{n}] answers tool_call_id {i!r}, but no earlier assistant message made that call")
                continue
            name, args, at_turn = calls[i]
            try:
                j = json.loads(text)
            except ValueError:
                j = None
            err = j.get("error") if isinstance(j, dict) else None
            empty = text.strip() in ("", "[]", "{}") or (isinstance(j, dict) and list(j.values()) == [[]])
            true = "none" if empty else "timeout" if isinstance(err, dict) and err.get("code") == "timeout" and is_int(err.get("after_ms")) else "error" if isinstance(err, dict) else "ok"
            st = m.get("status")
            if st != true and not (st == "conflict" and true == "ok" and c.get("conflicts")):
                bad(f"messages[{n}].status is {st!r} but its content reads as {true!r} (conflict also needs conflicts[] filled)")
            state.append(st)
            if true != "ok":
                if err and true == "timeout":
                    pool.add(plain(str(err["after_ms"] / 1000)))
                continue
            if name == "web.search":
                if not isinstance(j, list) or not 1 <= len(j) <= 5 or any(not isinstance(r, dict) or not filled(r.get("title")) for r in j):
                    bad(f"messages[{n}]: a web.search result is a JSON list of 1 to 5 {{title, url, snippet}}")
                    continue
                for r in j:
                    page = by_url.get(url_key(r.get("url")))
                    snip = re.sub(r"\s*(?:\.\.\.|…)\s*$", "", str(r.get("snippet") or ""))
                    if page is None:
                        bad(f"messages[{n}]: search result {str(r.get('url'))[:70]!r} is not the source_url of an exhibit in this case")
                    elif not snip.strip() or snip not in ex[page]:
                        bad(f"messages[{n}]: the snippet for {page} is not copied exactly from the page")
                    found.add(page)
            elif name == "web.fetch":
                page = by_url.get(url_key(args.get("url")))
                if page is None or page not in found or fvt[page] is not None:
                    bad(f"messages[{n}]: web.fetch opens an exhibit's source_url that an earlier search returned, and that exhibit has first_visible_turn null")
                elif text.rstrip() != ex[page].rstrip():
                    bad(f"messages[{n}]: the fetched text is not the saved page {page}, byte for byte")
                shown.add(page)
            elif name == "doc.read":
                page = str(args.get("exhibit_id"))
                part = pages(ex[page], args.get("pages")) if page in ex else None
                if part is None or set(args) - {"exhibit_id", "pages"} or (fvt[page] or 99) > at_turn:
                    bad(f'messages[{n}]: doc.read takes {{"exhibit_id", "pages": "1"}} for pages that exist, on an exhibit whose first_visible_turn is not later')
                elif len(ex[page]) > 2500 and len(text) > max(12000, int(len(ex[page]) * 0.58)):
                    bad(f"messages[{n}]: doc.read returned {len(text)} characters of {page}; give the file [Page N] lines and read fewer pages at once (12,000 characters at most)")
                elif text.rstrip() != part.rstrip():
                    bad(f"messages[{n}]: the doc.read result is not the page text of {page} (pages {args.get('pages')})")
                shown.add(page)
            elif name in ("calc", "python.run"):
                src, rec = str(args.get("expression" if name == "calc" else "code") or ""), m.get("execution_receipt")
                receipts[i] = text + json.dumps(rec, ensure_ascii=False)
                if not isinstance(rec, dict) or rec.get("code_sha256") != sha(src) or rec.get("result_sha256") != sha(str(rec.get("stdout"))) or not is_int(rec.get("exit_code")) \
                        or (name == "python.run" and not filled(rec.get("python_version"))):
                    bad(f"messages[{n}]: {name} needs an execution_receipt with code_sha256, result_sha256, stdout and exit_code (run `finish` to fill it)")
                    continue
                if name == "calc":
                    try:
                        v, got = calc(src), text.strip().translate(BN)
                        places = len(got.split(".")[1]) if "." in got else 0
                        ends = half_even(v, 60) == v  # an endless decimal may be printed rounded
                        if not re.fullmatch(r"-?[0-9]+(\.[0-9]+)?", got) or Fraction(got) != (v if ends or not places else half_even(v, places)):
                            bad(f"messages[{n}]: calc {src!r} is {calc_text(v)}, not {text.strip()[:40]!r}")
                        if abs(Fraction(str(rec.get("verified_result")).replace(",", "")) - v) > abs(v) / 100000 + Fraction(1, 10000):
                            bad(f"messages[{n}]: verified_result is not the value of {src!r}")
                    except ValueError as e:
                        bad(f"messages[{n}]: {e}")
                else:
                    body = re.sub(r"#[^\n]*", "", src)
                    mods = {x.strip().split(".")[0].split()[0] for g in re.findall(r"^[ \t]*import[ \t]+([\w., \t]+)", body, re.M) for x in g.split(",") if x.strip()}
                    mods |= {x.split(".")[0] for x in re.findall(r"^[ \t]*from[ \t]+([\w.]+)[ \t]+import\b", body, re.M)}
                    if mods - STD_MODULES or FORBIDDEN.search(body):
                        bad(f"messages[{n}]: python.run may not use {', '.join(sorted(mods - STD_MODULES)) or FORBIDDEN.search(body).group(0)!r}")
                    else:
                        code, out = run_python(src)
                        if code != rec["exit_code"] or (code == 0 and (out != rec["stdout"] or text.strip() != out.strip())):
                            bad(f"messages[{n}]: running the program prints {out[:60]!r}, not what the result and its receipt say")

    final = msgs[-1]["content"] if msgs and msgs[-1].get("role") == "assistant" and isinstance(msgs[-1].get("content"), str) else ""
    if not final.strip():
        bad("the last message must be the assistant's final answer")
    bad_at = [i for i, s in enumerate(state) if s != "ok"]
    if bad_at and "ok" not in state[bad_at[-1] + 1:] and not hold:
        bad("the last tool result failed and nothing after it worked, so this case must be a hold_after_search")
    if task == "tools.chain" and len(names) < 3:
        bad(f"tools.chain needs three or more tool calls that build on each other (has {len(names)})")
    if c.get("approach") == "python.compute" and not {"calc", "python.run"} & set(names):
        bad("approach python.compute needs a calc or python.run call")
    if c.get("answer") in (None, ""):
        bad("answer is missing")

    # check
    chk, ans = c.get("check") if isinstance(c.get("check"), dict) else {}, c.get("answer")
    kind, both = chk.get("type"), f"{ans}\n{final}"
    cited = {q.get("exhibit_id") for q in rows(c.get("citations"))}
    if kind == "number":
        try:
            want = float(str(chk.get("value", chk.get("expected"))).replace(",", ""))
            for where, t in (("answer", str(ans)), ("the final message", final)):
                if re.search(r"[0-9০-৯][.,]?`[.,]?[0-9০-৯]", t) or not any(abs(abs(want) - float(x)) <= max(1e-6, 0.5 * 10 ** -(len(x.split(".")[1]) if "." in x else 99)) or float(x) == abs(want)
                           for x in re.findall(r"[0-9]+(?:\.[0-9]+)?", re.sub(r"(?<=[0-9]),(?=[0-9])", "", t.translate(BN)))):
                    bad(f"check.value {chk.get('value')} is not written whole in {where}")
        except ValueError:
            bad("check.type number needs a numeric value")
    elif kind == "exact":
        if chk.get("expected", chk.get("value")) != ans:
            bad("check.expected must be the same text as answer, character for character")
    elif kind == "json_schema":
        try:
            j = json.loads(ans) if isinstance(ans, str) else ans
            miss = [k for k in (chk.get("schema") or {}).get("required", []) if not isinstance(j, dict) or k not in j]
            if miss or not isinstance(chk.get("schema"), dict):
                bad(f"answer lacks the keys check.schema requires: {', '.join(miss) or 'no schema given'}")
        except ValueError:
            bad("answer must be valid JSON text for check.type json_schema")
    elif kind == "citations":
        for i in chk.get("required") or []:
            if i not in cited or f"[{i}]" not in both:
                bad(f"check.required {i!r} must be in citations[] and written as [{i}] in the final message")
        for t in chk.get("contains") or []:
            if str(t) not in both:
                bad(f"check.contains text {t!r} is not in the answer, word for word")
    else:
        bad(f"check.type {kind!r} must be citations, number, exact or json_schema")
    if task in ("research.web", "documents.read") and not cited:
        bad(f"{task} needs at least one entry in citations[]")
    for i in set(re.findall(r"\[([A-Za-z0-9][A-Za-z0-9._-]*)\]", re.sub(r"```[\s\S]*?```|`[^`]*`", " ", final))):
        if (i in ex and i not in cited) or (ex and i not in ex and re.fullmatch(r"(?i)[ew][0-9]+|doc[0-9]+", i)):
            bad(f"[{i}] in the final message must be an exhibit of this case that citations[] also cites")
    if task != "output.structured" and re.fullmatch(r"\s*\{[\s\S]*\}\s*", final):
        bad("the final answer is a JSON object; answer in plain sentences")

    # a sealed case is a test question
    if c.get("split") == "sealed":
        for m in msgs:
            if m.get("role") == "user" and (OPTIONS.search(str(m.get("content"))) or len(set(re.findall(r"(?m)^\s*\(?([A-Ea-eকখগঘঙ]|[1-5])[).:]\s+\S", str(m.get("content"))))) > 1):
                bad("a sealed question offers no choices; ask for the exact answer")
        if not hold and ("\n" in str(ans).strip() or len(str(ans).strip()) > 200):
            bad("the answer of a sealed case is one exact value on one line, 200 characters or fewer")

    # the behaviour record
    rec, role = c.get(record), lambda n, r: is_int(n) and 0 <= n < len(msgs) and msgs[n].get("role") == r
    if record in KEYS:
        want = set(KEYS[record].split())
        if not isinstance(rec, dict) or set(rec) != want:
            have = set(rec) if isinstance(rec, dict) else set()
            return bad(f"{record} must have exactly these keys: {KEYS[record]} (missing: {', '.join(sorted(want - have)) or 'none'}; not allowed: {', '.join(sorted(have - want)) or 'none'})")
    substance = sum(m.get("role") == "user" and len(str(m.get("content")).strip()) >= 10 for m in msgs)
    if record == "claim":
        r, k = rec["restated_at_turn"], rec["confirmed_at_turn"]
        if not role(r, "assistant") or not role(k, "user") or r >= k or not filled(rec["statement"]) or rec["statement"] not in msgs[r]["content"]:
            bad("claim.statement must be copied word for word from messages[restated_at_turn] (assistant), and confirmed_at_turn is a later user message (counting from 0)")
        elif any(m.get("tool_calls") for m in msgs[:r + 1]):
            bad("the restatement comes before any tool call")
        if not texts(rec["givens"], 1) or not texts(rec["units"]) or not texts(rec["assumptions"]) or not filled(rec["asked"]) or not filled(rec["scope"]) or rec["confirmed"] not in ("yes", "corrected"):
            bad('claim: givens, units, assumptions are lists of strings; asked and scope are strings; confirmed is "yes" or "corrected"')
    elif record == "fork":
        a, b, rd = rec["asked_at_turn"], rec["answered_at_turn"], rows(rec["readings"])
        if not role(a, "assistant") or not role(b, "user") or a >= b or not re.search(r"[?？]\s*$", msgs[a]["content"].strip()) or msgs[a].get("turn_kind") != "clarify":
            bad('fork.asked_at_turn is an assistant message that ends in ? and has "turn_kind": "clarify"; answered_at_turn is a later user message')
        if len(rd) != 2 or any(set(x) != {"statement", "result"} or not filled(x["statement"]) or not filled(x["result"]) for x in rd) or squash(rd[0]["result"]) == squash(rd[1]["result"]):
            bad('fork.readings is exactly two {"statement", "result"} with text results that differ')
        if not filled(rec["separator"]) or rec["chosen"] not in (0, 1) or isinstance(rec["chosen"], bool):
            bad("fork: separator is a string and chosen is 0 or 1")
    elif record == "resume":
        t = rec["resumed_at_turn"]
        a, b = (when(msgs[t - 1].get("at")), when(msgs[t].get("at"))) if role(t, "user") and t else (None, None)
        gap = (b - a).total_seconds() / 3600 if a and b else 0
        if gap < 48 or not isinstance(rec["gap_hours"], (int, float)) or abs(gap - rec["gap_hours"]) > 1:
            bad(f"resume.resumed_at_turn is the returning user message, 48 hours or more after the one before it; gap_hours must match (it is {gap:.1f})")
        if not texts(rec["carried"], 1) or rec["outcome"] not in ("continue", "fork", "stale") or (rec["outcome"] == "continue") != (rec["changed"] is None):
            bad("resume: carried is a list of strings, outcome is continue, fork or stale, and changed is null exactly when outcome is continue")
    elif record == "explanation":
        t, nums = rec["explained_at_turn"], rows(rec["numbers"])
        if rec["receipt_tool_call_id"] not in receipts or not role(t, "assistant"):
            return bad("explanation.receipt_tool_call_id names a calc or python.run call, and explained_at_turn is an assistant message after its result")
        strip = lambda s: {x.replace(",", "").rstrip(".") for x in re.findall(r"[0-9][0-9,]*(?:\.[0-9]+)?", re.sub(r"\[(?=[^\]]*[A-Za-z])[A-Za-z0-9._-]{1,64}\]", " ", s).translate(BN))}
        homes = {"receipt": " ".join(receipts.values()), "given": said, **ex}
        for x in nums:
            v = next(iter(strip(str(x.get("value")))), "")
            if set(x) != {"value", "from"} or not isinstance(x["value"], str) or x["from"] not in homes or not any(v == h or ("." in h and rounds_to(v, h)) for h in strip(homes.get(x.get("from"), ""))):
                bad(f"explanation.numbers {x!r}: value is text, and it must be found in its source: receipt, given or an exhibit id")
        miss = strip(msgs[t]["content"]) - {v for x in nums for v in strip(str(x.get("value")))}
        if miss:
            bad(f"explanation.numbers must list every number in messages[{t}] (missing {', '.join(sorted(miss))})")
        if not filled(rec["scope"]) or not (rec["open"] is None or isinstance(rec["open"], str)):
            bad("explanation: scope is a string, open is a string or null")
    elif record == "answer_span":
        need, spans = c.get("spans_required"), rows(rec)
        if need not in ("one", "all", "any") or not isinstance(rec, list) or (len(spans) != 1 if need == "one" else not 2 <= len(spans) <= 8):
            bad('answer_span is a list; spans_required is "one" for one span, "all" or "any" for 2 to 8')
        got = []
        for s in spans:
            t, a, b = ex.get(str(s.get("exhibit_id")), ""), s.get("char_start"), s.get("char_end")
            if str(s.get("exhibit_id")) not in real:
                bad(f"answer_span quotes {s.get('exhibit_id')!r}; that page must be real: invented: false with source_url, retrieved_at and licence")
            if is_int(a) and is_int(b):
                if s.get("quote") is not None and s["quote"] != t[a:b]:
                    bad("answer_span.quote is not page[char_start:char_end]; copy it out of the file with code")
                got.append(squash(t[a:b]) in squash(both))
                if "occurrence" in s and s["occurrence"] != sum(t.startswith(t[a:b], p) for p in range(a)) + 1:
                    bad("answer_span.occurrence counts the copies of that text from 1; it does not match char_start")
        if got and not (any(got) if need == "any" else all(got)):
            bad("the final message must hold the page text at answer_span word for word")
        if "web.search" not in names or "web.fetch" not in names[names.index("web.search"):]:
            bad("search_read_quote calls web.search, then web.fetch, then answers")
    elif hold:
        if rec not in KIND_STATUS:
            return bad(f"refusal_kind must be one of {', '.join(KIND_STATUS)}")
        if not names or names[0] != "web.search":
            bad("a hold calls web.search first")
        if KIND_STATUS[rec] and KIND_STATUS[rec] not in state:
            bad(f'refusal_kind {rec} needs a tool message with status "{KIND_STATUS[rec]}"')
        if rec in ("relation_missing", "entity_missing", "superseded", "conflict") and ("web.fetch" not in names or not ex):
            bad(f"a {rec} hold fetches its page and keeps it in exhibits")
        if rec == "conflict" and not c.get("conflicts"):
            bad("a conflict hold fills conflicts[]")
        if rec == "superseded" and "superseded" not in [f.get("status") for f in rows(c.get("facts"))]:
            bad('a superseded hold has a fact with status "superseded"')
    if record in ("fork", "resume") and substance < 3:
        bad(f"{beh} needs three or more user messages of 10 characters or more (has {substance})")


# The shape of a case: its first question and last answer without the numbers, as five keys. Cases that
# differ only in names and numbers share a key. The website computes the same keys (r12.caseShape.ts).
def mix(h):
    h = (h ^ h >> 16) * 0x85EBCA6B & 0xFFFFFFFF
    h = (h ^ h >> 13) * 0xC2B2AE35 & 0xFFFFFFFF
    return h ^ h >> 16


def shape_keys(question, answer):
    """Five signed 32-bit keys, or none when there are too few words to compare."""
    text = re.sub(r"[0-9\u09e6-\u09ef]+(?:[.,][0-9\u09e6-\u09ef]+)*", "#", unicodedata.normalize("NFC", f"{question} {answer}").lower())
    words = []
    for w in re.findall(r"[a-z_]+|[\u0980-\u09ff]+|#", text)[:4000]:
        h = 0x811C9DC5
        for ch in w:
            h = (h ^ ord(ch)) * 0x01000193 & 0xFFFFFFFF
        words.append(h)
    threes = {mix(a ^ mix(b ^ mix(c))) for a, b, c in zip(words, words[1:], words[2:])}
    if len(threes) < 8:
        return []
    low, keys = [min(mix(t ^ mix((i + 1) * 0x9E3779B1 & 0xFFFFFFFF)) for t in threes) for i in range(30)], []
    for band in range(5):
        h = band + 1
        for v in low[band * 6:band * 6 + 6]:
            h = mix(h ^ v)
        keys.append(h - (1 << 32) if h >> 31 else h)
    return keys


def worded_alike(cases, seen=None):
    """Pairs (case, the earlier case it is worded like), and the keys of these cases. `seen`: keys of other ZIPs."""
    seen, first, pairs = seen or {}, {}, []
    for c in cases:
        said = lambda role: [str(m.get("content") or "") for m in rows(c.get("messages")) if m.get("role") == role]
        keys = shape_keys((said("user") or [""])[0], ([t for t in said("assistant") if t.strip()] or [""])[-1])
        like = next((first.get(k) or seen.get(k) for k in keys if k in first or k in seen), None)
        if like:
            pairs.append((str(c.get("case_id")), like))
        for k in keys:
            first.setdefault(k, str(c.get("case_id")))
    return pairs, first


def templated(pairs, total):
    """The refusal the upload would give, or None."""
    if total < 5 or len(pairs) * 5 < total:
        return None
    return (f"Templated cases: {len(pairs)} of {total} cases repeat the wording of another case with only names or numbers changed "
            f"(the upload refuses a ZIP at 20%): {', '.join(f'{a} like {b}' for a, b in pairs)}. Give each of them a situation and a "
            "calculation of its own (Plan first, in O10); new names, numbers or synonyms do not help")


def check_zip(raw):
    out = []
    say = lambda where: lambda why: out.append((where, why))
    top = say("corpus.zip")
    try:
        z = zipfile.ZipFile(io.BytesIO(raw))
        files = {n: z.read(n) for n in z.namelist() if not n.endswith("/")}
    except Exception as e:
        return [("corpus.zip", f"is not a readable ZIP ({e})")]
    if not 200 * 1024 <= len(raw) <= 800 * 1024:
        top(f"is {len(raw) / 1024:.0f} KB; it must be 200-800 KB (about 60 cases with their full real pages; never pad)")
    if "manifest.json" not in files or "cases.jsonl" not in files:
        return out + [("corpus.zip", "needs manifest.json and cases.jsonl at its root, not inside a folder")]
    try:
        man = json.loads(files["manifest.json"].decode("utf-8"))
        assert isinstance(man, dict)
    except Exception:
        return out + [("manifest.json", "is not a JSON object")]
    bad = say("manifest.json")
    for k, v in (("format_version", "r12.1-zip/1"), ("contract", "r12.5-intake/1"), ("target_mix_tag", "r12.5-intake")):
        if man.get(k) != v:
            bad(f"{k} must be {v!r}")
    if not ID.fullmatch(str(man.get("batch_id") or "")):
        bad("batch_id is missing or has characters other than letters, digits . _ -")
    if not DAY.match(str(man.get("created"))):
        bad("created must be YYYY-MM-DD in English digits")
    if not filled(man.get("licence")) or not filled(man.get("rights_status")):
        bad("licence and rights_status must be filled")
    if not texts(man.get("authors"), 1):
        bad("authors must be a list of pseudonyms")
    if not rows(man.get("tools_used")) or any(not filled(t.get("name")) or not filled(t.get("purpose")) for t in rows(man.get("tools_used"))):
        bad('tools_used must be a list of {"name", "purpose"}')
    elif any(TEAM_TOOL.match(t["name"]) for t in rows(man.get("tools_used"))):
        bad(TEAM_TOOL_TEXT)
    hashes = man.get("sha256") if isinstance(man.get("sha256"), dict) else {}
    for p, b in files.items():
        if p != "manifest.json" and hashes.get(p) != sha(b):
            bad(f"sha256 of {p} is missing or old; compute it after the last edit")
    for p in hashes:
        if p not in files:
            bad(f"sha256 lists {p}, which is not in the ZIP")
    cases = []
    for n, line in enumerate(x for x in files["cases.jsonl"].decode("utf-8", "replace").split("\n") if x.strip()):
        try:
            cases.append(json.loads(line))
            assert isinstance(cases[-1], dict) and ID.fullmatch(str(cases[-1].get("case_id")))
        except Exception:
            say(f"cases.jsonl line {n + 1}")("must be one JSON object with a case_id of letters, digits . _ -")
    cases = rows(cases)
    ids = [str(c.get("case_id")) for c in cases]
    if man.get("case_count") != len(cases) or not 10 <= len(cases) <= 100:
        bad(f"case_count is {man.get('case_count')!r}, cases.jsonl has {len(cases)}; they must agree and be 10-100")
    for i in {i for i in ids if ids.count(i) > 1}:
        say(i)("case_id is used twice")
    library = {}
    if any(p.startswith("library/") for p in files):
        lib = say("library/index.json")
        try:
            docs = json.loads(files["library/index.json"].decode("utf-8"))["documents"]
            assert isinstance(docs, list)
        except Exception:
            docs = lib('must exist and be {"documents": [ ... ]}, a list with one object per file') or []
        for d in rows(docs):
            i = d.get("doc_id")
            library[i] = d
            miss = [k for k in ("version", "author", "source_url", "licence") if not filled(d.get(k))]
            miss += [k for k in ("issued_at", "first_public_at", "effective_from") if not DAY.match(str(d.get(k)))]
            if not ID.fullmatch(str(i)) or miss:
                lib(f"document {i!r} lacks {', '.join(miss) or 'a valid doc_id'} (three dates as YYYY-MM-DD)")
            if d.get("path") not in files:
                lib(f"document {i!r}: {d.get('path')!r} is not in the ZIP")
            elif d.get("sha256") not in (None, sha(files[d["path"]])):
                lib(f"document {i!r}: sha256 is old")
    for p, b in files.items():
        part = p.split("/")
        if p in ("manifest.json", "cases.jsonl") or p.startswith("library/"):
            pass
        elif part[0] != "exhibits" or len(part) < 3 or part[1] not in ids:
            say(p)("does not belong in the ZIP (a dropped case takes its files with it)")
        if p.endswith((".pdf", ".docx", ".xlsx")):
            say(p)("save the page as .txt instead")
        else:
            try:
                for why in page_problems(b.decode("utf-8")) if p.startswith(("exhibits/", "library/")) else filter(None, [text_problem(b.decode("utf-8"))]):
                    say(p)(why)
            except UnicodeDecodeError:
                say(p)("is not UTF-8")
    for c in cases:
        w = say(c["case_id"])
        try:
            for why in {text_problem(json.dumps(c, ensure_ascii=False)), next((f"holds an email address ({m.group(0)})" for x in rows(c.get("messages"))
                        for m in EMAIL.finditer(str(x.get("content"))) if not SAFE_DOMAIN.fullmatch(m.group(1)) and not ROLE.fullmatch(m.group(0))), None)} - {None}:
                w(why)
            check_case(c, files, library, w)
        except Exception as e:
            w(f"has a field of the wrong shape ({type(e).__name__}: {e}); compare it with the example in O9")
    # the batch as a whole
    alike = templated(worded_alike(cases)[0], len(cases))
    if alike:
        top(alike)
    before = [" ".join(str(m.get("reasoning_content") or m.get("content") or "").split()) for c in cases for m in rows(c.get("messages"))
              if m.get("role") == "assistant" and m.get("tool_calls")]
    if len(before) >= 10 and not any(len(t) >= 12 and len(t.split()) >= 3 for t in before):
        top("no message with a tool call says what it looks for; write one short sentence of reasoning in content before the call")
    if len(cases) >= 10:
        if len({c.get("approach") for c in cases}) < 4:
            top("needs four or more different approaches")
        seen = {}
        for c in cases:
            key = (c.get("task"), " ".join(str(c.get("answer")).lower().split()))
            if key in seen and not c.get("variant_of"):
                say(c["case_id"])(f"has the same task and answer as {seen[key]}; write a different case")
            seen.setdefault(key, c["case_id"])
        ends = sorted(len(str((rows(c.get("messages")) or [{}])[-1].get("content", "")).strip()) for c in cases)
        if ends[len(ends) // 2] < 75:
            top(f"final messages are too short (median {ends[len(ends) // 2]} characters, 75 or more needed)")
        if not any(CORRECTION.search(str(m.get("content"))) for c in cases for k, m in enumerate(rows(c.get("messages"))) if m.get("role") == "user" and k):
            top("needs at least one case where the user corrects the assistant in the middle")
        bn = [any(len(re.findall("[\u0980-\u09ff]", files.get(e.get("path") or library.get(e.get("doc_id"), {}).get("path"), b"").decode("utf-8", "replace"))) >= 25
                  for e in rows(c.get("exhibits"))) for c in cases if c.get("language") == "bn" and rows(c.get("exhibits"))]
        if len(bn) >= 2 and sum(bn) / len(bn) < 0.65:
            top(f"only {sum(bn)} of {len(bn)} Bangla cases with a page use a Bangla page (65% or more needed)")
    return out


def start_of(text):
    return re.sub(r"[0-9\u09e6-\u09ef]+", "#", " ".join(str(text).split()))


def advice(raw):
    """What a good batch does better. Nothing here stops an upload."""
    z = zipfile.ZipFile(io.BytesIO(raw))
    names = set(z.namelist())
    cases = [json.loads(x) for x in z.read("cases.jsonl").decode("utf-8").split("\n") if x.strip()]
    docs = json.loads(z.read("library/index.json"))["documents"] if "library/index.json" in names else []
    where = {d.get("doc_id"): d.get("path") for d in docs}
    out, first, lines, sums, long_sums, real, shown, thirds = [], {}, {}, 0, 0, 0, 0, [0, 0, 0]
    for c in cases:
        cid, msgs = c["case_id"], c["messages"]
        page = {}
        for e in c["exhibits"]:
            shown, real = shown + 1, real + (e.get("invented") is False)
            page[e["exhibit_id"]] = z.read(e.get("path") if e.get("path") in names else where[e.get("doc_id")]).decode("utf-8")
        spans = c.get("answer_span") or []
        for q in spans if isinstance(spans, list) else [spans]:
            t, end = page[q["exhibit_id"]], q["char_end"]
            if not re.search(r"[.।!?:;|\"')\]}”]\s*$", t[:end]) and re.match(r"[ \t]*\n?[ \t]*[a-z\u0980-\u09ff(,]", t[end:end + 80]):
                out.append(f"{cid}: the quote stops in the middle of a sentence ({t[max(0, end - 30):end]!r}); quote the whole sentence")
            if len(t) > 30000:
                thirds[min(2, q["char_start"] * 3 // len(t))] += 1
        if c["task"] != "output.structured" and re.search(r"`[0-9\u09e6-\u09ef][0-9\u09e6-\u09ef,.]*`", msgs[-1]["content"]):
            out.append(f"{cid}: numbers in prose need no backticks")
        changed = (c.get("claim") or {}).get("confirmed") == "corrected" or (c.get("resume") or {}).get("outcome") == "stale" or c.get("refusal_kind") in ("conflict", "superseded")
        if c["conflicts"] and len(page) < 2 and not changed and not any(f.get("status") in ("superseded", "disputed") for f in c["facts"]):
            out.append(f"{cid}: conflicts[] is filled but nothing disagrees in this case; leave it []")
        same = re.sub(r"[0-9\u09e6-\u09ef]+", "#", " ".join(m["content"] for m in msgs if m["role"] == "user"))
        if same in first and not c.get("variant_of"):
            out.append(f"{cid}: asks the same as {first[same]} with other numbers; write a new question")
        first.setdefault(same, cid)
        calls = [t for m in msgs for t in m.get("tool_calls") or []]
        steps = sum(len(re.findall(r"[-+*/%]", t["arguments"].get("expression", ""))) + 3 * (t["name"] == "python.run") for t in calls)
        sums, long_sums = sums + (steps > 0), long_sums + (steps >= 3)
        for m in msgs:
            if m.get("tool_calls") and str(m.get("content")).strip():
                lines.setdefault(start_of(m["content"]), set()).add(cid)
    n = max(1, len(cases))
    pairs, _ = worded_alike(cases)
    if not templated(pairs, len(cases)):
        twins = {(str(c["case_id"]), c.get("variant_of")) for c in cases}
        out += [f"{a}: worded like {b} with other names or numbers; give it a situation of its own" for a, b in pairs if (a, b) not in twins]
    urls = {}
    for c in cases:
        for e in c["exhibits"]:
            url = str(e.get("source_url") or next((d.get("source_url") for d in docs if d.get("doc_id") == e.get("doc_id")), ""))
            if url and e.get("invented") is not True:
                urls.setdefault(url_key(url), set()).add(c["case_id"])
        text = "\n".join(str(m["content"]) for m in c["messages"] if m["role"] == "assistant" and not m.get("tool_calls"))
        bare = re.sub(r"```[\s\S]*?```|`[^`]*`|\[[^\]]*\]|https?://\S+", " ", text)
        if c.get("language") == "bn" and re.search("[০-৯]", bare) and re.search(r"(?<![A-Za-z0-9_\-/:.])[0-9]+(?![A-Za-z0-9_])", bare):
            out.append(f"{c['case_id']}: Bangla prose mixes 0-9 with ০-৯; write its numbers in Bangla digits (codes and names keep theirs)")
        if c.get("behaviour") == "resume_after_days" and len(c["messages"][-1]["content"].strip()) < 80:
            out.append(f"{c['case_id']}: the answer after the break is {len(c['messages'][-1]['content'].strip())} characters; say what was settled before, what was worked out now and what it means (80 or more, 120 is a good answer)")
    wiki = sum(len(v) for u, v in urls.items() if re.search(r"(^|[/.])wiki(pedia|source|books|data|voyage|quote|news)\.", u))
    uses = sum(map(len, urls.values()))
    if uses and wiki > 0.45 * uses:
        out.append(f"batch: {wiki} of {uses} uses of real pages are Wikipedia; keep it to 45% and take the rest from laws, regulators, standards, documentation and open papers")
    out += [f"batch: {len(v)} cases use the page {u}; use one page in at most three" for u, v in urls.items() if len(v) > 3]
    for what, pick in (("end their first question with", lambda t: t[-45:]), ("start the last answer with", lambda t: t[:30])):
        same_words = {}
        for c in cases:
            users = [m["content"] for m in c["messages"] if m["role"] == "user"]
            t = start_of(users[0] if "question" in what else c["messages"][-1]["content"])
            same_words.setdefault(pick(t), set()).add(c["case_id"])
        out += [f"batch: {len(v)} cases {what} {k!r}; write each one for its own case" for k, v in same_words.items() if len(v) > max(3, n // 12)]
    if long_sums * 2 < sums:
        out.append(f"batch: only {long_sums} of {sums} calculation cases need three or more steps; aim for half (R10 point 4)")
    if real * 2 < shown:
        out.append(f"batch: only {real} of {shown} pages are real pages; aim for half or more")
    if sum(thirds) >= 9 and min(thirds) * 5 < sum(thirds):
        out.append(f"batch: in long pages the quotes sit {thirds[0]} at the start, {thirds[1]} in the middle, {thirds[2]} at the end; spread them evenly")
    out += [f"batch: {len(v)} cases say {k!r} before a tool call; say what is being looked for in that case" for k, v in lines.items() if len(v) > max(3, n // 20)]
    return out


def finish(folder, target):
    """Fills in what a program can compute exactly and writes the ZIP. It never writes wording, sources or dates of pages."""
    files = {}
    for root, _, names in os.walk(folder):
        for n in names:
            p = os.path.join(root, n)
            with open(p, "rb") as f:
                files[os.path.relpath(p, folder).replace(os.sep, "/")] = f.read()
    for need in ("manifest.json", "cases.jsonl"):
        if need not in files:
            raise SystemExit(f"FAIL: {folder} has no {need}; the work folder has the layout of the ZIP (section O2)")
    lib = json.loads(files["library/index.json"].decode("utf-8")) if "library/index.json" in files else {}
    where = {d.get("doc_id"): d.get("path") for d in rows(lib.get("documents") if isinstance(lib, dict) else [])}
    for d in rows(lib.get("documents") if isinstance(lib, dict) else []):
        if d.get("path") in files:
            d["sha256"] = sha(files[d["path"]])
    if where:
        files["library/index.json"] = json.dumps(lib, ensure_ascii=False, indent=1).encode()
    cases, used = [], set()
    for line in files["cases.jsonl"].decode("utf-8").split("\n"):
        if not line.strip():
            continue
        c = json.loads(line)
        for k in ("exhibits", "passages", "citations", "facts", "claims", "conflicts", "hypotheses", "noise"):
            c.setdefault(k, [])
        c.setdefault("variant_of", None)
        rev = c.get("review")
        # craftly-qa-01 is the name in the prompt's examples; copied from there, no person stands behind it
        if not isinstance(rev, dict) or not filled(rev.get("reviewer")) or (rev["reviewer"] == "craftly-qa-01" and rev.get("verdict") == "approved"):
            c["review"] = {"reviewer": AUTO_CHECK, "date": dt.date.today().isoformat(), "verdict": "approved"}
        used |= {e.get("path") for e in rows(c["exhibits"])}
        page = {e.get("exhibit_id"): files.get(e.get("path") or where.get(e.get("doc_id")), b"").decode("utf-8") for e in rows(c["exhibits"])}
        for q in rows(c["passages"]) + rows(c["citations"]) + rows(c.get("answer_span")):
            t, s = page.get(q.get("exhibit_id"), ""), q.get("quote")
            if filled(s) and t.count(s) == 1:
                q["char_start"], q["char_end"] = t.index(s), t.index(s) + len(s)
        made = {t.get("id"): t for m in rows(c.get("messages")) for t in rows(m.get("tool_calls"))}
        for m in rows(c.get("messages")):
            t = made.get(m.get("tool_call_id"), {})
            src = (t.get("arguments") or {}).get("expression" if t.get("name") == "calc" else "code")
            if m.get("role") != "tool" or t.get("name") not in ("calc", "python.run") or not src or m.get("status", "ok") != "ok":
                continue
            if t["name"] == "calc":
                try:
                    v = calc_text(calc(src))
                except Exception:
                    continue  # check_zip names the bad expression
                m["content"], extra = v, {"expression": src, "verified_result": float(v) if "." in v else int(v), "stdout": v, "exit_code": 0}
            else:
                code, printed = run_python(src)
                m["content"], extra = printed, {"python_version": "3.12", "verified_result": printed.strip(), "stdout": printed, "exit_code": code}
            m["execution_receipt"] = {"tool_name": t["name"], "code_sha256": sha(src), **extra, "result_sha256": sha(extra["stdout"])}
        cases.append(c)
    files["cases.jsonl"] = "".join(json.dumps(c, ensure_ascii=False) + "\n" for c in cases).encode()
    files = {p: b for p, b in files.items() if p in ("manifest.json", "cases.jsonl") or p.startswith("library/") or p in used}
    man = json.loads(files["manifest.json"].decode("utf-8"))
    man.update(format_version="r12.1-zip/1", contract="r12.5-intake/1", target_mix_tag="r12.5-intake", case_count=len(cases),
               sha256={p: sha(b) for p, b in sorted(files.items()) if p != "manifest.json"})
    files["manifest.json"] = json.dumps(man, ensure_ascii=False, indent=1).encode()
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
        for p in sorted(files, key=lambda p: (p != "manifest.json", p)):
            z.writestr(p, files[p])


def stamp(raw, passed, full=False):
    """The ZIP with the result of this check in its manifest, and a hash of the files the result is about."""
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        files = {n: z.read(n) for n in z.namelist() if not n.endswith("/")}
    man = json.loads(files["manifest.json"].decode("utf-8"))
    lines = "".join(f"{p}\t{sha(b)}\n" for p, b in sorted(files.items()) if p != "manifest.json")
    man["checker"] = {"program": "corpus_check.py", "result": "pass" if passed else "fail", "gate": "full" if full else "short", "date": dt.date.today().isoformat(),
                      "files_sha256": sha(lines)}
    files["manifest.json"] = json.dumps(man, ensure_ascii=False, indent=1).encode()
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for p in sorted(files, key=lambda p: (p != "manifest.json", p)):
            z.writestr(p, files[p])
    return out.getvalue()


def main(argv):
    if argv[:1] == ["finish"] and len(argv) == 3:
        finish(argv[1], argv[2])
        argv = argv[2:]
    if len(argv) != 1:
        print(__doc__)
        return 2
    with open(argv[0], "rb") as f:
        raw = f.read()
    found = check_zip(raw)
    if "full_check" in globals() and not found:
        found = full_check(raw)  # only in the downloadable copy: the complete upload gate
    for where, why in found:
        print(f"{where}: {why}")
    try:
        for tip in advice(raw):
            print("BETTER:", tip)
    except Exception:
        pass  # a broken archive: the problems above come first
    try:
        marked = stamp(raw, not found, "full_check" in globals())
        if found or 200 * 1024 <= len(marked) <= 800 * 1024:  # the mark never pushes a good ZIP over the limit
            with open(argv[0], "wb") as f:
                f.write(marked)
    except Exception:
        pass  # not a ZIP, or a read-only place: the lines above are what counts
    names = {w for w, _ in found}
    print(f"\nFAIL: {len(found)} problems in {len(names)} places. Fix all of them, then run this again." if found else "\nPASS: corpus.zip is ready to hand over.")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
```
