# 0016 — An output spec with a checked example batch, appended to the generator prompt

- **Status:** Accepted
- **Date:** 2026-12-20
- **Builds on:** [0002](0002-prompt-release-and-push.md), [0015](0015-replay-gate.md), the intake contract `r12.5-intake/1`

## Context

By 20 December the corpus generator prompt had grown to 2,667 lines (about 300 KB): six dated
notes (R1–R8) stacked on the December 13 schema. It explained what to write, but no one place
showed the exact shape of the output, so contributors' models guessed field shapes. The 42 open
diagnostics that evening came mostly from field shape, not content:

- 44 cases with no `review` object;
- 14 `claim` records with a missing, extra or wrongly typed key;
- 8 invented skills (`web_research`, `web.grounding`);
- holds with no page that still needed an exhibit, holds with a page and no `passages`;
- `exact` checks whose `expected` was the label `"abstain"`;
- pages cited as `.pdf`/`.docx`/`.xlsx`, or authored pages on a behaviour that needs a real one.

Three of the refusals were ours. `refusal_kind: null` and `spans_required: null` were read as
values, not as absent. `abstain` cases needed an exhibit even when the search came back empty,
errored or timed out, so no page existed to save. And the record errors named the whole record,
not the field that was wrong.

## Decision

- The validators read `null` as absent for `refusal_kind` and `spans_required`. Holds of kind
  `empty_return`, `tool_error` and `timeout` need no exhibit (`refusalNeedsExhibit` in
  `r12.intakeTolerance.ts`, mirrored in the edge worker and `r12_validator.py`). The `claim`,
  `fork`, `resume` and `explanation` errors keep their text and add the first wrong field in
  brackets, for example `(claim.units must be a list of strings (may be empty), got "taka")`.
  TypeScript and Python produce the same text, pinned by rows in the shared intake fixture.
- The prompt keeps every earlier section (the December 13 schema, R1–R8, the embedded helpers). It is not shortened. A short note under the title points to a new last part, **Output Specification** (sections O1–O9). That part covers:
  - the ZIP layout and every manifest and case field, each with its allowed values;
  - one table that maps each behaviour to its `task`, `skill`, `approach` and `check`;
  - the four behaviour records, and the tool rules the replay check enforces;
  - the batch shape, review and the command line check;
  - a table that maps each common refusal to its fix.

  Where an older section gives a different field shape, the spec wins. A first rewrite that replaced the whole prompt with the spec alone was withdrawn the same day: the team wants the earlier guidance kept, with the output format added.
- Section O9 is a complete 15-case batch (manifest, `cases.jsonl`, exhibits). It covers all six
  behaviours and holds with and without a page. Cases 13 to 15 (21 December) show the three
  thin tasks of section R9 inside existing behaviours: `tools.chain` and `output.structured` in
  `state_precisely`, `documents.read` in `explain_checked_result`. The contract checks the
  behaviour, not the task, so these tasks need no new behaviour; O5 lists their rows.
  - `static-suite/prompt_examples.py` builds it into a ZIP.
  - `scripts/lib/prompt-examples.checks.mjs` runs it through the website validator, the server
    screen and the replay check.
  - `static-suite/test_prompt_examples.py` runs it through the Python validator, which executes
    `python.run` programs, and through the intake contract.

  The prompt cannot show an example the gate would refuse.

## Consequences

- The earlier sections and the tests that run their embedded helpers stay as they were.
- Manifest errors no longer point at the old helpers: `target_mix_tag` asks for
  `"r12.5-intake"`, and `rights_status` names the two values in use.
- A change to an upload rule that breaks the example batch fails CI, so the prompt is updated
  in the same commit.
