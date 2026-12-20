# Craftly Corpus Generator Prompt — intake contract `r12.5-intake/1`

You write training cases for Craftly. Every case is one short conversation between a user and an assistant that has tools. Each case teaches exactly one of six behaviours. You hand in one ZIP per batch. The website, the CLI and the server check every field listed here and refuse an archive that breaks any rule, so follow this document exactly. Nothing outside this document is needed. Section 9 holds a complete batch that passes every check: copy its shape and never its wording.

## 1. The six behaviours

| `behaviour` | What the assistant does | Record it adds |
|---|---|---|
| `search_read_quote` | Searches, fetches a real page, answers and quotes the exact line. | `answer_span`, `spans_required` |
| `hold_after_search` | Searches (and reads if a page came back), then declines and says exactly what is missing. | `refusal_kind` |
| `state_precisely` | Restates a loose request exactly before any tool call; the user confirms or corrects; then it works. | `claim` |
| `ask_before_resolving` | The request has two readings with different answers; it asks one question, waits, then commits. | `fork` |
| `resume_after_days` | The user comes back 48 hours or more later; it says where things stood and does not reuse a result the change made wrong. | `resume` |
| `explain_checked_result` | A `calc` or `python.run` result comes back with its receipt, and it explains that result number by number. | `explanation` |

## 2. ZIP layout

```text
<batch_id>.zip
  manifest.json
  cases.jsonl                          one case per line, 10 to 100 lines
  exhibits/<case_id>/<exhibit_id>.txt  the saved text of each page a case uses
```

- Files sit at the root of the ZIP, not inside a folder.
- Nothing else goes in: no `library/`, no `programs/`, no `review-sheet.csv` (it stays beside the ZIPs, section 8), no `.pdf`, `.docx` or `.xlsx`.
- Every text is UTF-8 in NFC form, with no BOM, soft hyphen, zero-width space, word joiner or direction marks. ZWJ and ZWNJ are allowed only inside a Bangla word that needs them. Clean real page text before you save it.

## 3. `manifest.json`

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

## 4. Fields on every case

Write the fields in this order. Every field below is required unless the table says otherwise.

| Field | Value |
|---|---|
| `case_id` | Letters, digits, `.`, `_`, `-`, unique across all your batches, e.g. `b0142-0007`. |
| `variant_of` | `null`, or the `case_id` of the case this one is a matched twin of. |
| `behaviour` | One of the six in section 1. |
| `script` | `bn` (Bangla script), `latin` (English), `romanised` (Bangla in Latin letters) or `mixed` (Bangla and English together). |
| `language` | `en`, `bn` or `mixed`. `romanised` and `mixed` scripts use `mixed`. |
| `task`, `skill`, `approach` | From the table in section 5, according to the behaviour. |
| `approach_why` | One plain sentence, 12 characters or more, saying why this approach fits this case. |
| `difficulty` | Integer 1 to 5. |
| `family_id`, `template_id` | Short ids (letters, digits, `.`, `_`, `-`, `:`, `/`). One family has at most 10 cases; no template has more than 2% of your cases. |
| `split` | `"train"`, or `"sealed"` for the sealed pack (section 8). |
| `rights_status` | As in the manifest, for this case. |
| `review` | `{"reviewer": "<pseudonym of the person who checked it>", "date": "YYYY-MM-DD", "verdict": "approved"}`. Only approved cases go in a ZIP. Add it after a person has read the case and `intake_check.py` passed it. |
| `tools_used` | Same form as the manifest. |
| `refusal_kind` | Only on `hold_after_search` cases (section 6). Leave the field out on every other case. |
| `messages` | The conversation (section 7). |
| `exhibits` | The pages the case uses (section 7), or `[]`. |
| `answer` | The short answer in one line. On a hold, one line saying what cannot be answered and why. |
| `check` | How `answer` is checked (section 5). |
| `answer_span`, `spans_required` | Only on `search_read_quote` (section 6). |
| `claim` / `fork` / `resume` / `explanation` | The behaviour record (section 6). Exactly one, only on its behaviour. |
| `passages` | Each quoted line: `{"passage_id", "quote", "exhibit_id", "char_start", "char_end"}`. Required (at least one) on every case with an exhibit; `[]` otherwise. |
| `citations` | `{"claim", "quote", "exhibit_id", "char_start", "char_end"}` for each claim the answer cites; required on `research.web`; `[]` otherwise. |
| `facts` | `{"fact_id", "passage_id", "statement", "status"}`; `status` is `in_force`, `superseded`, `disputed`, `void`, `requested` or `pending`. |
| `claims` | `{"claim_id", "statement", "fact_ids", "supported"}`; `fact_ids` is a non-empty list of `fact_id`s from `facts`. |
| `conflicts` | `{"topic", "fact_ids"}` for each disagreement between sources; `[]` when there is none. |
| `hypotheses` | List, usually `[]`. |
| `noise` | List, usually `[]`. |
| `obligations` | At least one `{"obl_id", "slot", "state"}`; `state` is `delivered` when answered, `held` on a hold, `open` or `out_of_scope` otherwise. |

Character offsets (`char_start`, `char_end`, in `passages`, `citations` and `answer_span`) count Unicode code points of the saved exhibit file, from 0. `char_end` is just after the last character. `exhibit_text[char_start:char_end]` must equal the `quote` exactly. Copy every quote out of the file with code; never retype it.

## 5. Behaviour to task, skill, approach and check

| `behaviour` | `task` | `skill` | `approach` | `check` |
|---|---|---|---|---|
| `search_read_quote` | `research.web` | `research` | `fetch_and_cite` | `{"type": "citations", "required": ["w1"], "contains": ["<words the answer must contain>"]}` |
| `hold_after_search` | `abstain` | `abstain` | `abstain` | with a page: `citations` as above; with no page: `{"type": "exact", "expected": <the answer field, character for character>}` |
| `state_precisely` | `reasoning.math` | `math_python` | `python.compute` | `{"type": "number", "value": <the number>}` |
| `ask_before_resolving` | `conversation.multiturn` | `multiturn` | `clarify_first` | `{"type": "number", "value": <the number>}` |
| `resume_after_days` | `conversation.multiturn` | `multiturn` | `python.compute` when a tool works the answer out, else `direct_answer` | `number` for a number; else `{"type": "exact", "expected": <the answer field>}` |
| `explain_checked_result` | `reasoning.math` | `math_python` | `python.compute` | `{"type": "number", "value": <the number>}` |

Use only these values. A skill such as `web_research`, `web.grounding` or `search` does not exist and is refused. A `check` of type `exact` compares the whole `answer` field, so `expected` is the same text as `answer`, never a label such as `"abstain"`.

## 6. Behaviour records

Turn numbers are positions in `messages`, counting from 0; with no system message the first user message is 0. A user turn "of substance" has 10 or more characters and is more than a greeting or a thanks.

**`search_read_quote`.**
- The page is real: `"invented": false` with `source_url`, `retrieved_at` and `licence` (section 7).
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

## 7. Messages, tools and exhibits

**Messages.** Each message has `role` (`user`, `assistant` or `tool`), `content` (a string) and `at` (ISO 8601 with zone, e.g. `"2026-11-03T10:15:00+06:00"`). Times never go backwards. Leave out the system message.
- An assistant message that calls tools adds `"tool_calls": [{"id": "s1", "name": "web.search", "arguments": {...}}]`, with a short plain line in `content` saying what it is doing.
- Each call is answered by one `"role": "tool"` message with the same `tool_call_id` and a `status` that is true for its content: `ok` (a usable result), `none` (an empty return), `conflict`, `error` or `timeout` (section 6).
- The last message is the assistant's final answer: a full sentence or more, in the user's language, that states the answer and quotes or cites its source (`[w1]` after a quoted claim). Aim for 150 characters or more.

**Tools.** Use only these.
- `web.search` `{"query"}`: every word of `query` is a word the user wrote earlier, in the user's script. A word also counts when one of the two words begins with the other and the shorter has 3 or more letters (`mean` for `meaning`). Never add, translate or invent a word, a site name or the answer. An `ok` result is a JSON list of at most five `{"title", "url", "snippet"}`. Every `url` is the `source_url` of an exhibit in this case. Every `snippet` is one unbroken run of that page's text, copied exactly; it never crosses a line break.
- `web.fetch` `{"url"}`: only a `url` an earlier search returned. Its `ok` result is the exhibit file's text, byte for byte.
- `calc` `{"expression"}`: digits, `+ - * / % ( ) ,` and `round(x, n)` only. The result is the exact value as text (`120*35+45*40` gives `6000`).
- `python.run` `{"code"}`: a whole deterministic program using only the standard library, with no files, network, `os`, `subprocess`, `exec` or `eval`. Its result is what it prints.
- A `calc` or `python.run` result carries an `execution_receipt`:
  `{"tool_name": "calc", "expression": "<expression>", "code_sha256": sha256(expression), "verified_result": <value>, "stdout": "<printed text>", "exit_code": 0, "result_sha256": sha256(stdout)}`.
  For `python.run`, write `"python_version": "3.12"` in place of `expression` and hash the code. `stdout` is exactly what the program prints, including the newline `print` adds; the upload gate runs the program and compares. `verified_result` is the number (or text) the result shows. SHA-256 is taken over UTF-8 bytes, in lowercase hex.

**Every number on screen.** Each number in an assistant message must already appear before it: in the user's words, in a page shown, or in a tool result. Work every new number out with `calc` or `python.run` and copy it exactly as printed (Bangla digits are fine). Never write a number you worked out in your head, or a rounding the tool did not print.

**Exhibits.** One entry per saved page:
`{"exhibit_id": "w1", "kind": "web_page", "path": "exhibits/<case_id>/w1.txt", "source_url": "<real address>", "retrieved_at": "YYYY-MM-DD", "licence": "<the page's licence>", "first_visible_turn": null, "invented": false}`
- `kind` is `web_page` for a fetched page (`document`, `table` and `log` are also accepted).
- `first_visible_turn` is `null` for a page that only a fetch shows.
- The file is `.txt` holding the page's text. Never cite a `.pdf`, `.docx` or `.xlsx`.
- Pages are real and openly licensed: Wikipedia, Wikibooks and Wikisource in Bangla and English (CC BY-SA), Project Gutenberg (public domain), government, standards and scientific reference pages with a stated licence. Not news sites, textbooks, paywalled pages or anything written by an AI model.
- Keep the page's own wording. Save only the section you use, and leave out personal contact details such as an author's email address. Group mailboxes such as `iesg@ietf.org` may stay.
- Never pad a page with repeated text: a page that compresses like filler is refused.
- A page serves at most one answer case and one hold case. Half of the search cases use a page of 30,000 bytes or more.

## 8. Batch shape, review and the check before upload

**Shape.** Every batch mixes the six behaviours and at least four approaches. It includes at least one case where the user corrects the assistant in the middle and the final reply follows the correction. Scripts are spread across `bn`, `latin`, `romanised` and `mixed`. About one case in two has two or more user turns, and the median final message is 75 characters or more.

**Pilot first.** The first archive has 60 cases, ten of each behaviour, with at least one tool result of each status and one hold of each `refusal_kind`. Start full production only after the training team answers.

**Sealed pack.** Up to about 1,000 cases with `"split": "sealed"`. They are never trained on. `answer` is one exact value on one line of at most 200 characters (a number, a date, a name or a quoted line), with no choices offered. A sealed case shares no page, template or family with a training case.

**Human review.** Two native readers who did not write the cases fill `review-sheet.csv` with exactly the columns `case_id,reader_1,reader_2,finding`. `finding` is `clean`, `quote_wrong`, `answer_wrong`, `unnatural_language`, `question_leaks_answer` or `refusal_not_justified`. The sheet covers 200 cases (100 `bn`, 100 from the other scripts), or the whole batch when it has under 200. It sits in the batch folder beside the ZIPs, never inside one.

**The check before upload.**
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
| `human review object is missing` | Add `review` with `verdict: "approved"` after a person has checked the case. |
| `invalid or missing skill` | Use the skill from section 5. |
| `claim needs exactly …` | Write the nine claim keys and no others; the text in brackets names the field. |
| `task "abstain" requires at least one exhibit` | Give `relation_missing` and `entity_missing` holds their fetched page; only `empty_return`, `tool_error` and `timeout` holds have none. |
| `cases with exhibits require >= 1 grounded entry in passages[]` | Quote at least one line of the page in `passages`, holds included. |
| `the quoted page … must be real` | Set `invented: false` with `source_url`, `retrieved_at`, `licence`. |
| `the final answer must quote the exhibit text at answer_span` | Put the span's text in the final message word for word. |
| `exact answer mismatch` | Make `check.expected` the same text as `answer`. |
| `passages[N] cites "….pdf"` (or `.docx`, `.xlsx`) | Save the source as `.txt` and cite that. |
| `long exhibit compresses …` | Use the page's real text, not repeated filler. |
| `possible personal email` | Remove the person's address from the saved page. |
| `refusal_kind must be …` | Use one of the seven kinds in section 6, and leave the field out on a case that is not a hold. |
| `the search query uses a word the user did not write` | Build `query` only from the user's own words. |
| `an answer states a number that appears nowhere before it` | Have `calc` or `python.run` print the number first. |

## 9. A complete batch that passes every check

This batch of 12 cases passes the website, the server and `intake_check.py` (apart from the review sheet, which lives beside the ZIP). Each block below is one file of the ZIP, with its path after the language name. Write new conversations, new pages and new numbers in the same shape.

```json manifest.json
{
  "format_version": "r12.1-zip/1",
  "contract": "r12.5-intake/1",
  "batch_id": "ref-batch-0001",
  "created": "2026-12-20",
  "case_count": 12,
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
    "cases.jsonl": "aea409ea372072e114566f8db5e177891e5f77fa324987dd2d33bf545d330f02",
    "exhibits/ref-srq-01/w1.txt": "8630af60242562ea479edc6dc8ed4637c2000993a1684ec1f75f9380e192ec08",
    "exhibits/ref-srq-02/w1.txt": "c4b166c7b1eb09cedd93c5e7cc3318f2ff6ddb1f47dbd95bd95c900cea6e532b",
    "exhibits/ref-hold-01/w1.txt": "8630af60242562ea479edc6dc8ed4637c2000993a1684ec1f75f9380e192ec08"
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
