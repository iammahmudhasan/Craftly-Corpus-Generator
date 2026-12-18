# Craftly corpus → model architecture handoff

**For:** the engineer or agent who owns the model architecture and training code.
**From:** the Craftly corpus team (data pipeline repo `Craftly-Corpus-Generator`).
**Date:** 2026-12-18.

## 0. Why this document exists

We want to grow this model towards **frontier-level** ability: long agentic tool use, research
with citations, long documents, maths with code, real software engineering, and strong
**Bangla (bn)** as well as English. The corpus team makes the data. You own the architecture,
tokenizer, chat template and training loop.

The risk we want to avoid is a **schema mismatch**: we collect large amounts of data in a shape
the model or the training code cannot use, such as tool calls the chat template cannot render,
reasoning fields that get dropped, contexts longer than the model supports, or RL tasks with
no environment to run them.

**What we ask you to do.** Read this document, then inspect the architecture and training
codebase. For every item in §9 (the checklist), answer:

- **Supported**, with the file or function that does it.
- **Partly supported**, and what is missing.
- **Not supported**, and what change is needed, with an estimate.

Send back a short report in the same order as §9. Where the data must change rather than the
model, say so. We can change prompts and exporters more cheaply than you can change a pretrained
architecture.

---

## 1. What exists today (live numbers, 2026-12-18)

| Item | Count |
| --- | --- |
| Archives in the corpus (not trashed) | 9,735 |
| — current format `r12.1-zip/1` | 3,814 archives, **79,692 cases** |
| — legacy formats v21 / v22 | 5,921 archives (older wire format, see §7) |
| Coding tasks `craftly-task/1` (RL environments) | 202 (tier A, all converted from R12 `code.debug`) |
| Tool turns across R12 cases | 198,121 |
| Assistant text | about 44.5 million characters |
| Multi-turn cases with 10+ turns | 8,080 |
| Cases tagged for a 32k-token context | 3,380 |
| Largest single exhibit (source document) | 263,293 characters |

R12 cases by **task**:

| task | cases | | task | cases |
| --- | ---: | --- | --- | ---: |
| conversation.multiturn | 20,310 | | abstain | 4,662 |
| reasoning.math | 13,315 | | documents.read | 4,092 |
| discovery.search | 12,476 | | research.web | 3,603 |
| documents.create | 6,915 | | code.debug | 2,243 |
| tools.chain | 6,183 | | code.write | 2,087 |
| safety.injection | 1,948 | | output.structured | 1,858 |

By **language**: bn 42,974 · en 29,305 · mixed 7,413 (about 54% Bangla).
By **difficulty** (1–5): 4,608 · 12,524 · 24,696 · 17,936 · 19,708.

---

## 2. Data products and the training stage each one feeds

| Product | Format | Training stage | Reward / label |
| --- | --- | --- | --- |
| R12 SFT export | `train.jsonl` / `val.jsonl` (§4) | Supervised fine-tuning (chat, tools, reasoning) | per-row `weight` from human review |
| R12 RLVR export | JSONL from `r12_rlvr.py` (§5) | RL with verifiable rewards, non-code tasks | 0/1 from a deterministic checker |
| Coding tasks | `craftly-task/1` ZIP → planned `craftly-task-rlvr/1` (§6) | RL on code in a sandbox (SWE-bench style) | 0/1 from hidden tests |
| Source archives | `r12.1-zip/1` (§3) | Source of truth; both exports are built from it | — |

These are **collected separately but meant to be mixed at training time** (see §8).

---

## 3. Source format `r12.1-zip/1` (one ZIP = one batch)

```text
manifest.json            batch metadata + sha256 of every member
cases.jsonl              10–100 cases, one JSON object per line
exhibits/<case_id>/...   source documents, web pages, tables, logs (UTF-8 text)
programs/<case_id>/...   runnable Python repo for code cases (incl. test_*.py)
library/index.json       optional shared document library (50–5,000 docs, up to 200 MB)
library/docs/...
scorer_only.jsonl        optional; grader-only data for discovery tasks, never shown to the model
```

### 3.1 `manifest.json`

| Field | Type | Notes |
| --- | --- | --- |
| `format_version` | string | always `"r12.1-zip/1"` |
| `batch_id` | string | unique |
| `created` | ISO date | |
| `authors` | string[] | |
| `tools_used` | object[] | `{name, purpose}`: which drafting models/tools helped |
| `licence`, `rights_status` | string | rights are cleared before upload |
| `target_mix_tag` | string | which mix recipe produced the batch |
| `case_count` | int | lines in `cases.jsonl` |
| `sha256` | map | path → SHA-256 for every member |
| `custom_tools` | object[] | optional JSON-schema definitions for tools beyond the standard five |

### 3.2 One case (one line of `cases.jsonl`)

| Field | Type | Meaning |
| --- | --- | --- |
| `case_id` | string | unique id |
| `variant_of` | string \| null | parent case for paraphrase/counterfactual variants |
| `task` | enum (12) | see §1 table |
| `skill` | enum (12) | `report, presentation, explanation, research, math_python, discovery, tools_chain, multiturn, structured_output, abstain, safety_injection, coding_assist` |
| `language` | `bn` \| `en` \| `mixed` | Bangla cases write numbers in Bangla digits (০–৯) |
| `difficulty` | int 1–5 | |
| `family_id`, `template_id` | string | **group keys**: splits must be by family to avoid leakage |
| `approach`, `approach_why` | string | `direct_answer, fetch_and_cite, python.compute, clarify_first, abstain, create_report, create_presentation, explain_stepwise` |
| `split` | string | always `train`; sealed eval sets are held separately |
| `messages` | object[] | **the training conversation, see §3.3** |
| `exhibits` | object[] | `{exhibit_id, kind (document/web_page/table/log), path, source_url, retrieved_at, licence, first_visible_turn, invented}` |
| `answer` | any | final answer (string, number or JSON) |
| `check` | object | **verifier spec, see §3.5** |
| `passages` | object[] | `{passage_id, exhibit_id, char_start, char_end, quote}`: exact UTF-8 slices of exhibits |
| `facts` | object[] | `{fact_id, passage_id, statement, status: in_force/superseded/disputed/void}` |
| `claims` | object[] | `{claim_id, statement, fact_ids, supported}` |
| `conflicts` | object[] | `{conflict_id, topic, resolution}` |
| `hypotheses` | object[] | `{statement, status}` |
| `obligations` | object[] | `{obl_id, slot, state: open/delivered/held/out_of_scope}` |
| `citations` | object[] | `{claim, exhibit_id, quote, char_start, char_end}`; every inline `[e1]` in the final reply has one |
| `noise` | object[] | distractor spans the model should ignore (`relevant: false`) |
| `review` | object | `{reviewer, date, verdict}` |
| `tools_used`, `authors`, `rights_status` | | provenance |
| Optional | | `library_refs`, `slides[]` (presentations), `capture_date`, `question_published_at`, `effective_scope`, `seen_anywhere` (time/scope reasoning tests), discovery fields `problem`, `checker_hash`, `witness`, `attempts[]` |

The structured fields (`passages … noise`) are **annotations, not model input**. Today the SFT
export trains only on `messages`. They can be used for auxiliary losses, reward models or
citation-grounding evaluation if the training code supports it (question Q12).

### 3.3 `messages`: the chat format (OpenAI-style)

Roles: `system`, `user`, `assistant`, `tool`.

```json
{"role": "assistant",
 "content": "",
 "reasoning_content": "First read e1 and e2, then compute with python.run.",
 "tool_calls": [
   {"id": "tc1", "name": "doc.read", "arguments": {"exhibit_id": "e1", "page": 1}},
   {"id": "tc2", "name": "doc.read", "arguments": {"exhibit_id": "e2", "page": 1}}
 ]}
{"role": "tool", "tool_call_id": "tc1", "content": "<exact slice of e1>"}
{"role": "tool", "tool_call_id": "tc3", "content": "15225\n",
 "execution_receipt": {"tool_name": "python.run", "code_sha256": "…", "python_version": "3.12.16",
                       "stdout": "15225\n", "exit_code": 0, "result_sha256": "…"}}
{"role": "assistant", "content": "Final answer with inline citations [e2] …"}
```

Properties the model and template must handle:

1. **`reasoning_content`**: a separate hidden-reasoning field on assistant turns (present on
   more than 85% of tool-calling turns). The exporter can keep it as a field (`preserve`) or
   wrap it into the content as `<thinking>…</thinking>` (`think_tag`).
2. **Parallel tool calls**: one assistant turn can hold several `tool_calls`.
3. **`arguments` is a JSON object**, not a JSON string. Some templates expect a string.
4. **`tool_call_id`** links each result to its call. Results may come back in any order.
5. **Assistant `content` can be empty** when the turn only calls tools.
6. **Tool errors are real data** (for example `{"error":"timeout"}` followed by a retry).
7. `execution_receipt` is metadata on tool turns. Proof that the output is real; not for the model to read.
8. Several user turns per case (more than 25% of cases have 2 or more; 5% have 10–40 turns).
9. Mixed scripts in one message: Bangla, English, code, JSON, maths.

### 3.4 Tools the model is trained to call

| Tool | Arguments (main) | Returns |
| --- | --- | --- |
| `web.search` | `query` | JSON list `{title, url, snippet}` |
| `web.fetch` | `url` | page text |
| `doc.read` | `exhibit_id`, `page`/`pages` | document slice |
| `python.run` | `code` | stdout (sandboxed) |
| `calc` | `expression` | number |
| `repo.search` | `query`, `path` | matching lines |
| `file.read` | `path`, `start_line`, `end_line` | file lines |
| `file.edit` | `path`, `target`, `replacement` | confirmation |
| `shell.run` | `command` | exit code + output |

Batches may also declare `custom_tools` with JSON schemas. This teaches the model to use tools it
has not seen, so the template must be able to put tool schemas into the prompt (Q4).

### 3.5 `check`: verifier types (used as RL rewards)

| `type` | Extra fields | Pass rule |
| --- | --- | --- |
| `exact` | `value` | normalised string equality |
| `number` | `value` (± tolerance) | numeric equality |
| `json_schema` | `schema` | answer parses as JSON and validates |
| `program_tests` | — | `test_*.py` in `programs/<cid>/` pass under `unittest` after the edits |
| `citations` | `required` (exhibit ids), `contains` (strings), optional `rubric` | cited and contains the key facts |

### 3.6 Lengths (important for context window)

- 10% of cases have long outputs: 2,000–10,000 words.
- 5% are 10–40 turn chats, and 5% are 30–200 step tool chains.
- Exhibits go up to about 263K characters. Shared libraries go up to 5,000 documents.
- 3,380 cases are already tagged as needing about **32k tokens**. Bangla takes more tokens per
  character than English with most tokenizers, so the real token count depends on your
  tokenizer (Q2).

---

## 4. SFT export (`static-suite/r12_sft_export.py`)

Output: `train.jsonl`, `val.jsonl`, `sft_manifest.json`. One row:

```json
{"id": "<batch>/<case_id>", "source": "r12", "task": "tools.chain", "skill": "tools_chain",
 "family_id": "fam-…", "template_id": "tpl-…", "approach": "python.compute",
 "language": "bn", "difficulty": 3, "variant_of": null,
 "weight": 1.0, "quality": null,
 "messages": [ …same as §3.3… ]}
```

- The split is **grouped by family**, so no scenario family is in both train and val.
- `--reasoning-style preserve | think_tag`: see §3.3 point 1.
- `--quality-manifest`: drops or down-weights cases using human review scores. `weight` is a
  **per-example loss weight**, so the trainer must support one (Q8).
- Optional general and safety mix shares (defaults 0.15 and 0.05) from outside JSONL files.
- Messages keep `tool_calls`, `tool_call_id` and `execution_receipt`. The trainer decides which
  roles get loss (expected: assistant turns only, including tool calls and reasoning; not
  `tool` or `user`) (Q6).

## 5. RLVR export for non-code tasks (`static-suite/r12_rlvr.py`)

One row per verifiable case: the initial prompt (messages up to the first assistant turn), the
`check` spec, and for code cases the starting repo rebuilt from `programs/`. The scorer
`score_rlvr_rollout()` gives **reward 1.0 or 0.0** deterministically. It also gives 0 for
obeying a prompt injection, and for an `abstain` rollout that does not say the evidence is
missing. Splits are grouped (`_group_split`).

Needs on the RL side: multi-turn rollouts where the policy calls tools, a tool executor that
serves exhibits (`doc.read`), offline web (`web.fetch` from recorded pages) and a sandboxed
`python.run` (Q9).

## 6. Coding tasks `craftly-task/1` (ADR 0014)

One ZIP per task:

```text
task.json             spec (below)
repo/                 starting code (buggy or incomplete), no .git
tests/visible/        tests the model may read and run
tests/hidden/         grader-only tests; never shown to the model, stored privately
solution/patch.diff   reference fix
env/requirements.lock optional (phase 2)
trajectory.jsonl      optional solved transcript in the §3.3 message format
```

```json
{"format": "craftly-task/1", "task_id": "ct-…", "kind": "bugfix|feature|refactor|test-writing",
 "language": "python", "runtime": {"python": "3.12", "image": null, "network": false},
 "statement": "issue text the model sees", "statement_language": "en|bn|mixed",
 "grader": {"runner": "python-unittest", "fail_to_pass": ["pkg/test_x.py::TestA::test_y"],
            "pass_to_pass": ["…"], "timeout_sec": 120},
 "protected_paths": [], "provenance": {"origin": "original|open-source", "spdx_licence": null},
 "difficulty_claim": "easy|medium|hard"}
```

- **Reward = 1** only if every `fail_to_pass` test passes and every `pass_to_pass` test still
  passes. Test files are protected, so the policy cannot edit them to pass.
- Sandbox: offline, CPU/memory/time limits, Python 3.11–3.13, standard library only for now.
- Tiers: A (toy, now 202), B (≥5 files, ≥300 lines), C (real open-source repos, ≥2,000 lines).
- Planned calibration: 8 attempts by a fixed open model. 8/8 is `trivial` (excluded from RL),
  1–7 is `learnable` (best), 0/8 is `frontier`.
- Planned export `craftly-task-rlvr/1`: one row per task with the statement, tool schema,
  runtime, environment bundle hash, grader reference, tier, label and group split key. The
  grader bundle (hidden tests + fix) is a separate private file that only the reward service
  may read.

Needs on the RL side: run the policy as an agent inside a container with `repo.search`,
`file.read`, `file.edit` and `shell.run`. Then send the final repo state to the grader. The
grader must never be visible to the policy (Q10).

## 7. Legacy v21 / v22 archives (5,921)

These use an older wire format and are **not** read by the SFT or RLVR exporters today. Decide
with us whether to convert them, use them only for pre-training/continued pre-training, or drop
them (Q13).

---

## 8. Mixing policy (our proposal, please confirm)

- **Collect separately, train mixed.** Coding tasks are RL environments with hidden graders. R12
  is mostly SFT conversations. They are different products, but no training run should use
  one domain alone.
- SFT: one shuffled mixture over all 12 tasks, plus general and safety data. Do not run
  domain-by-domain phases (one day code, next day Bangla), because that causes forgetting.
- RL: train code, maths, research and abstain/safety environments **in the same run**, with
  domain sampling weights. Keep a **replay share** (about 10–20%) of SFT data or general
  prompts. Use a KL penalty to the SFT model, and evaluate all domains at every checkpoint.
- Code share today: about 5% of R12 cases are `code.*`. We can raise it in the generator prompt
  if you want more code in SFT.
- Please tell us the target ratios per stage (Q14), so we can steer collection.

---

## 9. Checklist: please answer each item

**Model and context**

- **Q1** Model family, size, and max context length (trained and served). Can it be extended
  (RoPE scaling, YaRN, etc.) to 32k, 64k or 128k, and what does long-context training cost?
- **Q2** Tokenizer: tokens per character for Bangla vs English (measure on 1,000 of our cases).
  Are Bangla digits ০–৯ and conjuncts tokenised well? Is vocabulary extension needed?

**Chat template and tools**

- **Q3** Does the chat template support the roles `system`, `user`, `assistant` and `tool`,
  `tool_calls` with **object** `arguments`, **parallel** calls, `tool_call_id`, and empty
  assistant content?
- **Q4** Can tool **schemas** (the standard 9 + `custom_tools`) be put in the prompt? In which
  format?
- **Q5** Reasoning: is there a native field or special tokens for hidden reasoning? Should we
  export `preserve` (separate `reasoning_content`) or `think_tag` (`<thinking>` in content)? Is
  reasoning kept or stripped from earlier turns in multi-turn training and inference?
- **Q6** Loss masking: which roles and fields get loss? Do tool outputs get masked?
- **Q7** Are `execution_receipt` and other unknown keys ignored safely by the loader, or do
  they need stripping?

**SFT loop**

- **Q8** Per-example `weight` support. Packing of long multi-turn rows without
  cross-contamination. Max row length, and what happens above it (truncate or drop?).

**RL**

- **Q9** Is there an RL loop (PPO, GRPO or similar) with **multi-turn tool rollouts**? Can it
  call an external tool executor and a reward service (0/1)?
- **Q10** Can it run coding rollouts inside an isolated container (repo + `shell.run`), with
  the grader kept away from the policy? How many parallel sandboxes?
- **Q11** How should reward rows be delivered: the JSONL formats in §5/§6, or another
  format you prefer?

**Other data**

- **Q12** Can the structured annotations (`citations`, `passages`, `facts`, `claims`) be used:
  auxiliary loss, a reward model, or eval only?
- **Q13** Legacy v21/v22: convert, use only for continued pre-training, or drop?
- **Q14** Target mixture per stage: share of each task/skill, bn/en ratio, code share,
  replay share, and total token budget.
- **Q15** Evaluation: which benchmarks and internal suites run per checkpoint, and do they cover
  Bangla, tool use and code? We hold sealed eval sets that can be added.

**Anything else** in the architecture or trainer that our data could break, or that we should
start collecting now for frontier scale (vision, very long documents, audio, other programming
languages, and so on).

---

## 10. Where to look in the data repo

| What | Path |
| --- | --- |
| Generator prompt (full R12 spec) | `public/Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md` |
| SFT exporter | `static-suite/r12_sft_export.py` |
| RLVR exporter and scorer | `static-suite/r12_rlvr.py` |
| Coding task format, grader, sandbox | `static-suite/task_package.py`, `task_grader.py`, `task_sandbox.py` |
| Coding task design | `docs/decisions/0014-verifiable-coding-tasks.md` |
| Training selection and frozen exports | `docs/decisions/0005-training-selection.md` |
