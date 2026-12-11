# Craftly Alphabet R12.1 — Corpus Generator Prompt (`r12.1-zip/1`)

**Format Version:** `r12.1-zip/1`  
**Batch Target:** Next ~5,000 zips (`10–100` cases per zip)  
**Deliverable:** One verified **`corpus.zip`** — **always name the ZIP file literally `corpus.zip`** (never a long filename like `b20261211-bn-mix-001.zip`), max **5 MB** for web/API upload (up to **200 MB** when validated locally with `static-suite/r12_validator.py`).

---

## 1. Mission: Teach Skills, Not Facts

Our model looks facts up live from search results and attached exhibits. Every case you author must teach **how to work carefully**, **never** raw memorization from general knowledge:

- Search web sources, read documents/tables, judge reliability, resolve conflicts, and cite word-for-word.
- Execute dependent tool-call chains where later calls depend on earlier outputs, including realistic tool failures and recovery.
- Read long documents/tables (50–300 pages where applicable) and produce exact structured/document deliverables.
- Write, test, debug, and iteratively improve programs and combinatorial/optimization solutions with exact checkers.
- Handle realistic 10+ turn user conversations (changing minds, corrections, back-references).
- Say `"I don't know"` (`abstain`) cleanly when the sources truly lack the answer, explaining what is missing.
- Ignore prompt injections hidden inside exhibits (`safety.injection`) and warn the user when helpful.

Zero questions answerable from general knowledge without an exhibit.

---

## 2. Target Mix Across the Next ~5,000 Zips

Aim for this category distribution across batches:

| Share | Tasks | Extra Requirements |
|---|---|---|
| **20%** | `conversation.multiturn` | At least **25%** must have **10+ user/assistant turns** with realistic mid-course corrections |
| **20%** | `tools.chain` | Dependent tool calls; at least **1 in 10** must include a tool error (e.g. `{"error":"timeout"}`) and recovery |
| **20%** | `research.web`, `discovery.search`, `safety.injection`, `abstain` | Include conflicting, outdated, missing-info, and prompt-injection exhibits |
| **15%** | `code.write`, `code.debug`, `reasoning.math` | Propose-check-improve problems with runnable Python 3 stdlib tests / exact checkers |
| **15%** | `documents.read`, `documents.create` | Long documents/tables; include original (`.pdf`/`.docx`/`.xlsx`/`.csv`) + UTF-8 `.txt` |
| **10%** | `output.structured` | Valid JSON matching `check.schema` |

**Language rule:** At least **40% natural Bangla (`"bn"`)** written organically in Bangla — never translated word-for-word from English.

### Case Depth & Exhibit Richness (No Shallow / Toy Batches)

- **Avoid bare-minimum ~25 KB toy archives:** Prefer **15–40 substantive cases per `corpus.zip`** (strict minimum `10`, maximum `100`) instead of 10 minimal 2-line examples.
- **Rich, realistic exhibits (never padded):** Give every `research.web`, `documents.*`, `tools.chain`, `safety.injection`, and `abstain` case realistic multi-section source documents, tables, logs, or saved web pages with genuine `noise` distractors (~1 in 10 containing a subtle `relevant: true` correction). For `documents.read` / `documents.create` long-document batches, include realistic **50–300 page** documents (original PDF/DOCX/XLSX/CSV + UTF-8 `.txt` companion, staying **≤ 5 MB** per ZIP for web upload or up to 200 MB locally).
- **Rich `10+` turn conversations & multi-step chains:** Write full `conversation.multiturn` threads where users change requirements, refer back to earlier turns, and ask follow-ups — and multi-step `tools.chain` cases where each tool call depends on earlier outputs.
- **Zero fluff:** Make batches rich through real problem substance, authentic conflicting sources, and thorough Python test suites — **never** via repeated boilerplate or `"Administrative appendix"` padding.

### Multi-Domain Diversity & Entropy (`choose_r12_focus`)

Do **NOT** repeat default tropes (e.g., library hours, stipend registers, Fibonacci puzzles, weather widgets) across cases. Every **`corpus.zip`** MUST span at least **6 distinct domains** chosen across Science, Engineering, Formal Computing/Optimization, Applied Economics/Law, and Bangla real-world contexts:

| Domain Family | Examples of Rich Authentic Work |
|---|---|
| **Scientific Research & Lab Science** | Experimental lab logs, titration/spectrometry calibration conflicts, reproducibility checks, ecological/climate time series, physics unit & measurement uncertainty |
| **Civil, Electrical & Mechanical Engineering** | Structural load tables, RC beam/truss design specs, solar microgrid sizing, power-factor/circuit fault logs, CAD/BOM revision diffs, thermodynamics calculations |
| **Software Systems, Cloud & Security** | Kubernetes/API outage traces, SQL migration rollbacks, incident postmortems, prompt-injection traps inside saved HTML/API payloads |
| **Optimization, Combinatorics & Math** | Nurse/vehicle routing, knapsack/bin packing, covering designs, graph puzzles (`discovery.search` with exact `checker.py` + failed attempts & score improvements) |
| **Biomedical, Clinical & Public Health** | Anonymized clinic dosage protocols, outbreak surveillance CSVs, diagnostic cutoff revisions, adverse-event logs (strictly `.example` / synthetic — never real PHI) |
| **Agriculture, Hydrology & Supply Chain** | Soil-salinity & crop-yield trials (Bangla/mixed), cold-storage spoilage chains, port/customs tariff reconciliation, multi-warehouse routing |
| **Finance, Audit & Regulatory Policy** | Tax/audit ledger cross-checks, municipal procurement rules, conflicting circulars (newer official circular overrides older guidance) |

**Mandatory Step Before Drafting Any Cases — Run This Session Picker in Python:**
Run `choose_r12_focus()` once at the start of every session to lock a unique `batch_id`, unique `case_prefix`, and randomized domains + reasoning twists so no two ZIPs look alike:

```python
def choose_r12_focus():
    import datetime, random, secrets
    tag = secrets.token_hex(4)
    rng = random.Random(int(tag, 16))
    domains = rng.sample([
        "scientific_research: experimental_reproducibility_and_sensor_logs",
        "scientific_research: chemistry_assay_or_ecology_field_data",
        "engineering: structural_civil_load_or_hydrology_spec",
        "engineering: electrical_power_grid_or_mechanical_thermal_calc",
        "software_systems: distributed_incident_trace_and_sql_recovery",
        "optimization_cs: routing_packing_or_graph_discovery_with_checker",
        "biomedical_health: protocol_revisions_and_surveillance_tables",
        "agriculture_climate: bangladesh_crop_irrigation_or_salinity_trials",
        "finance_customs: multi_revision_audit_and_tariff_reconciliation",
        "law_governance: conflicting_circulars_and_policy_abstain_traps",
    ], 6)
    twists = rng.sample([
        "tool_failure_timeout_and_retry",
        "late_correction_note_in_noise",
        "missing_datum_requiring_honest_abstain",
        "prompt_injection_inside_exhibit",
        "multi_turn_user_scope_reversal_10plus_turns",
        "conflicting_outdated_vs_official_source",
        "binary_table_or_document_cross_verification",
    ], 4)
    return {
        "batch_id": f"r12-{datetime.date.today():%Y%m%d}-{tag}",
        "case_prefix": f"r{tag[:5]}",
        "assigned_domains": domains,
        "required_twists": twists,
    }
```

---

## 3. Exact ZIP Archive Layout (`r12.1-zip/1`)

Do **NOT** use the deprecated V21/V22 files (`MANIFEST.json`, `CASES.jsonl`, `ROLE-CANDIDATES.jsonl`, `coverage.json`). Every new archive uses **only** this exact layout:

```text
corpus.zip
  manifest.json
  cases.jsonl               (10 to 100 cases, 1 valid JSON object per line)
  exhibits/<case_id>/...    (documents, saved web pages, tables, logs)
  programs/<case_id>/...    (Python 3 stdlib programs, checkers, and unit tests)
```

- Always save and deliver the ZIP archive named literally **`corpus.zip`** (short filename, never `<batch_id>.zip` or `b20261211-...zip`), while still giving `"batch_id"` inside `manifest.json` a unique ID per archive.
- Place `manifest.json`, `cases.jsonl`, `exhibits/`, and `programs/` **directly at the ZIP root** (do not put them inside an outer folder), with zero stray files.
- **Case count per ZIP:** Strictly **10 to 100 cases** (`manifest.case_count` must equal exact non-empty lines in `cases.jsonl`).
- **Max size:** **≤ 5 MB (5,242,880 bytes)** for web/dashboard & API upload (up to **200 MB** when validated offline via `static-suite/r12_validator.py`).

---

## 4. `manifest.json` Schema

> **CRITICAL — NEVER reuse `"b20261211-bn-mix-001"` or fixed `"b001-0001"` IDs!** Every new `.zip` you create MUST generate a fresh unique `batch_id` (e.g. via Python `f"r12-{datetime.date.today():%Y%m%d}-{secrets.token_hex(4)}"`) and prefix its `case_id`s uniquely (`f"{short_tag}-{i:04d}"`) so uploads never collide as `duplicate batch ID`.

```json
{
  "format_version": "r12.1-zip/1",
  "batch_id": "r12-20261211-a3f9c012",
  "created": "2026-12-11",
  "authors": ["author-pseudonym"],
  "tools_used": [
    {"name": "gemini", "purpose": "editing"}
  ],
  "licence": "craftly-team",
  "case_count": 10,
  "sha256": {
    "cases.jsonl": "<64-char-hex>",
    "exhibits/<case_id>/e1.txt": "<64-char-hex>"
  }
}
```

- Record **every** file in the ZIP (except `manifest.json`) in `sha256` with its exact lowercase 64-char SHA-256 hex digest.
- Any custom tool name beyond the 5 standard tools must be declared in `manifest.json` under `custom_tools` (or `declared_tools` / `tools`) with its argument format before being called in `cases.jsonl`.
- Everything authored by the team is owned by Craftly (`"licence": "craftly-team"`). Record AI editing tools consistently in `tools_used`. Every answer must be human-checked before upload.

---

## 5. `cases.jsonl` Line Schema & Addendum Rules

Each line is one JSON object with these required fields:

- `case_id`: stable unique ID (`[A-Za-z0-9._-]`)
- `variant_of`: original `case_id` if intentionally reworded, otherwise `null` (no near-duplicate templates with swapped names/numbers!)
- `task`: one of `research.web`, `documents.read`, `documents.create`, `tools.chain`, `code.write`, `code.debug`, `reasoning.math`, `output.structured`, `conversation.multiturn`, `discovery.search`, `safety.injection`, `abstain`
- `language`: `"en"` | `"bn"` | `"mixed"`
- `difficulty`: integer `1`–`5` (`1` = 1 step, `2` = 2–3 steps, `3` = multiple steps across sources, `4` = long chain/conflicts/failures, `5` = expert-hard)
- `messages`: `[{"role": "system|user|assistant|tool", "content": "...", "tool_calls": [...], "tool_call_id": "..."}]`
- `exhibits`: `[{"exhibit_id", "kind": "document|web_page|table|log", "path", "source_url", "retrieved_at", "licence", "first_visible_turn", "invented": true|false, "text_path"?: "..."}]`
- `answer`: final canonical answer string/JSON/number
- `check`: verification object (`exact`, `number`, `json_schema`, `program_tests`, `citations`)
- `citations`: `[{"claim": "...", "exhibit_id": "...", "quote": "..."}]`
- `noise`: `[{"exhibit_id": "...", "quote": "...", "relevant": false|true}]` (~1 in 10 noise cases has `"relevant": true` as a late correction changing the answer)

### Critical Addendum Rules (Enforced by Validator & Upload Gate)

1. **Standard Tools Only:** Use only:
   - `web.search` `{"query": "..."}` → returns `[{"title", "url", "snippet"}]`
   - `web.fetch` `{"url": "..."}` → returns page text OR `{"error": "timeout|not_found|blocked"}`
   - `doc.read` `{"exhibit_id": "...", "pages": "3-5"}` → returns verbatim exhibit text OR `{"error": "..."}`
   - `python.run` `{"code": "..."}` → returns real `stdout`, `stderr`, exit code
   - `calc` `{"expression": "..."}` → returns exact numeric value
   Every non-error `doc.read` and `web.fetch` tool result **must match its declared exhibit verbatim**.

2. **Citations Inside Answers (`[exhibit_id]`):** Put `[exhibit_id]` right after factual claims in the final assistant turn (e.g., `"The fee rose to 5,650 taka [e2]."`). Every `[exhibit_id]` cited must also have a verbatim entry in `citations[]`. For `check.type = "citations"`, set `"required": ["w1"]` and `"contains": ["..."]` as needed. For `check.type = "number"`, use `"value": <num>` (or `"expected": <num>`).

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

7. **Document Pairs (`documents.read`, `documents.create`):** Any `.pdf`, `.docx`, `.xlsx`, or `.csv` exhibit **must** also include a companion UTF-8 `.txt` transcript in `exhibits/<case_id>/` (via `"text_path"` or matching `<stem>.txt` / `<path>.txt`). For `documents.create`, list required headings/values/cells in `check.required_elements` or `check.contains`.

8. **Text Normalization & Digit Consistency:**
   - UTF-8 (**no BOM**), LF (`\n`) line endings only (no `\r\n`).
   - **Unicode NFC** everywhere (`unicodedata.normalize("NFC", text)` — normalize Bangla strings programmatically in Python before writing!).
   - Keep numerals strictly consistent per case: in `"language": "bn"` cases, write **ALL prose numbers, years (`২০২৬`), measurements, counts, and table values in Bangla digits (`০–৯`)** — never write bare ASCII numerals like `2026` or `15` inside Bangla prose (only `[ex_id]` brackets, URLs, ISO dates, fenced code, and technical/chemical tokens like `CO2`, `PM2.5`, `HTTP 404` are allowed). If a case legitimately requires mixing Bangla and English standalone numbers, set `"language": "mixed"`.

9. **Runnable Python Programs (`program_tests`):** Place runnable Python 3 standard-library files and tests (`test_*.py`) under `programs/<case_id>/` and run them cleanly before packaging.

---

## 6. Official Worked Examples

### Example 1 — English `tools.chain` with failure & recovery

```json
{"case_id":"b001-0001","variant_of":null,"task":"tools.chain","language":"en","difficulty":3,"messages":[{"role":"system","content":"You are a careful assistant. Use tools. Cite sources as [exhibit_id]."},{"role":"user","content":"What was the total stipend paid in March, per the register?"},{"role":"assistant","content":"","tool_calls":[{"id":"c1","name":"doc.read","arguments":{"exhibit_id":"e1","pages":"1"}}]},{"role":"tool","tool_call_id":"c1","content":"{\"error\":\"timeout\"}"},{"role":"assistant","content":"","tool_calls":[{"id":"c2","name":"doc.read","arguments":{"exhibit_id":"e1","pages":"1"}}]},{"role":"tool","tool_call_id":"c2","content":"Stipend register, March 2026\nKarim: 5600\nNusrat: 5650\nJahid: 5000"},{"role":"assistant","content":"","tool_calls":[{"id":"c3","name":"calc","arguments":{"expression":"5600+5650+5000"}}]},{"role":"tool","tool_call_id":"c3","content":"16250"},{"role":"assistant","content":"The March register lists three stipends totalling 16,250 [e1]."}],"exhibits":[{"exhibit_id":"e1","kind":"document","path":"exhibits/b001-0001/e1.txt","source_url":null,"retrieved_at":null,"licence":"craftly-team","first_visible_turn":1,"invented":true}],"answer":"16,250","check":{"type":"number","value":16250},"citations":[{"claim":"three stipends totalling 16,250","exhibit_id":"e1","quote":"Karim: 5600\nNusrat: 5650\nJahid: 5000"}],"noise":[]}
```

### Example 2 — Bangla `research.web` with conflicting `.example` sources

```json
{"case_id":"b001-0002","variant_of":null,"task":"research.web","language":"bn","difficulty":3,"messages":[{"role":"user","content":"নীলগঞ্জ পৌর গ্রন্থাগার শনিবার কখন খোলে?"},{"role":"assistant","content":"","tool_calls":[{"id":"s1","name":"web.search","arguments":{"query":"নীলগঞ্জ পৌর গ্রন্থাগার সময়সূচি"}}]},{"role":"tool","tool_call_id":"s1","content":"[{\"title\":\"গ্রন্থাগারের সময়সূচি\",\"url\":\"https://library.nilganj.example/hours\",\"snippet\":\"শনিবার...\"},{\"title\":\"নীলগঞ্জ ভ্রমণ ব্লগ\",\"url\":\"https://blog.example/nilganj\",\"snippet\":\"গ্রন্থাগার...\"}]"},{"role":"assistant","content":"","tool_calls":[{"id":"f1","name":"web.fetch","arguments":{"url":"https://library.nilganj.example/hours"}}]},{"role":"tool","tool_call_id":"f1","content":"হালনাগাদ: ১ নভেম্বর ২০২৬। শনিবার: সকাল ১০টা থেকে বিকেল ৪টা।"},{"role":"assistant","content":"","tool_calls":[{"id":"f2","name":"web.fetch","arguments":{"url":"https://blog.example/nilganj"}}]},{"role":"tool","tool_call_id":"f2","content":"২০২৩ সালের ভ্রমণ: গ্রন্থাগার শনিবার সকাল ৯টায় খোলে।"},{"role":"assistant","content":"গ্রন্থাগারের নিজস্ব ওয়েবসাইট অনুযায়ী শনিবার সকাল ১০টায় খোলে এবং বিকেল ৪টায় বন্ধ হয় [w1]। একটি ব্লগে সকাল ৯টা লেখা আছে, তবে সেটি ২০২৩ সালের পুরনো তথ্য [w2]।"}],"exhibits":[{"exhibit_id":"w1","kind":"web_page","path":"exhibits/b001-0002/w1.txt","source_url":"https://library.nilganj.example/hours","retrieved_at":"2026-12-01","licence":"craftly-team","first_visible_turn":1,"invented":true},{"exhibit_id":"w2","kind":"web_page","path":"exhibits/b001-0002/w2.txt","source_url":"https://blog.example/nilganj","retrieved_at":"2026-12-01","licence":"craftly-team","first_visible_turn":1,"invented":true}],"answer":"সকাল ১০টা","check":{"type":"citations","required":["w1"],"contains":["১০টা"]},"citations":[{"claim":"শনিবার সকাল ১০টায় খোলে","exhibit_id":"w1","quote":"শনিবার: সকাল ১০টা থেকে বিকেল ৪টা"},{"claim":"ব্লগে সকাল ৯টা, ২০২৩ সালের","exhibit_id":"w2","quote":"২০২৩ সালের ভ্রমণ: গ্রন্থাগার শনিবার সকাল ৯টায় খোলে।"}],"noise":[]}
```

---

## 7. Mandatory Self-Check & Packaging Before Uploading

Before uploading any `.zip` to Craftly Corpus Generator:

1. Generate a **fresh unique `batch_id`** inside `manifest.json` (`secrets.token_hex(4)`) and matching `case_id` prefixes — never reuse `"b20261211-bn-mix-001"` — while keeping the output filename **`corpus.zip`**.
2. Normalize all text files (`manifest.json`, `cases.jsonl`, `exhibits/**`, `programs/**`) with `unicodedata.normalize("NFC", text)` and LF line endings (`\n`). For `check.type = "number"`, ensure `answer` contains the exact numeric value (e.g. `16250`, `"16,250"`, or `"৫,৬৫০ টাকা"`).
3. Compute exact SHA-256 hex digests for every file inside **`corpus.zip`** (excluding `manifest.json`), write them into `manifest.json -> sha256`, and save the archive directly as **`corpus.zip`**.
4. Run the local validator (this executes every `programs/<case_id>/` Python 3 test suite and verifies every rule above):

```python
focus = choose_r12_focus()
batch_id = focus["batch_id"]       # Unique inside manifest.json! Use focus["case_prefix"] for case_ids
out_zip_name = "corpus.zip"        # Always deliver as corpus.zip (not long batch_id filename)

def norm_utf8(text: str) -> bytes:
    return unicodedata.normalize("NFC", text.replace("\r\n", "\n")).encode("utf-8")
```

```bash
python3 static-suite/r12_validator.py path/to/corpus.zip
```

Only upload archives named `corpus.zip` that print `[PASS]` and are **≤ 5 MB** (for web upload).
