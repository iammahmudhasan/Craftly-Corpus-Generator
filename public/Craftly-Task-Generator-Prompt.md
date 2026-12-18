# Craftly coding-task generator prompt (craftly-task/1)

Give this whole file to a coding agent (Claude Code, Codex or similar) that can write files
and run commands. It builds **one verifiable coding task** per run: a small Python repo with a
real bug or missing feature, tests that prove it, and the reference fix. The website and the
validator accept the result only if every check passes, so follow the rules exactly.

Replace the two values before you start:

- `AUTHOR` = your short name in lowercase letters and digits, for example `rahim`
- `NUMBER` = the next free 4-digit number of your tasks, for example `0007`

The task id is `ct-AUTHOR-NUMBER`, for example `ct-rahim-0007`. Never reuse an id that
someone else uploaded; the server refuses it.

---

## Your job

Create the directory `ct-AUTHOR-NUMBER/` with this exact layout:

```text
ct-AUTHOR-NUMBER/
  task.json                # the spec below
  repo/                    # the starting code: buggy or missing the feature (no .git, no tests)
  tests/visible/           # tests the solver may read and run
  tests/hidden/            # tests only the grader runs; at least one fail_to_pass test is here
  solution/patch.diff      # the reference fix, written by --make-patch (see step 4)
```

Test files are copied onto the repo root when they run: `tests/visible/test_parser.py` runs as
`test_parser.py`, and `tests/hidden/pkg/test_edge.py` runs as `pkg/test_edge.py`. A test id is
`path.py::ClassName::method_name` using that run path.

## Hard rules

1. **Python standard library only**, `unittest` tests only. No pip packages, no network, no
   files outside the repo, no subprocesses, no sleeping, no reading the clock or random numbers
   without a fixed seed. Every test must give the same result every run.
2. **Original code only.** Write the repo yourself. Do not copy code from a project unless it
   has an MIT, BSD, Apache-2.0, ISC or PSF licence; in that case set `provenance` as shown below.
3. **A real, specific defect.** `fail_to_pass` tests must fail on `repo/` and pass after the
   fix. `pass_to_pass` tests must pass both before and after. Do not write tests that pass by
   accident (for example, only checking that a function returns something).
4. **The fix changes source only.** `solution/patch.diff` must not touch any test file or any
   path in `protected_paths`.
5. **Strong tests.** If the fixed function bodies were replaced by `return None`, at least one
   listed test must fail. Assert exact values, edge cases and error types.
6. **Hidden tests are different.** At least one `fail_to_pass` test is in `tests/hidden/`, and
   hidden tests use other inputs and edge cases than the visible ones (not a copy with renamed
   values).
7. **Aim for tier B.** Tier B needs hidden tests and a repo of **at least 5 Python files and
   300 non-blank source lines**, with the bug crossing at least two files (for example a parser
   and the module that uses it). Smaller tasks are accepted as tier A.
8. **The statement reads like a real issue.** Describe the symptom the user sees, how to
   reproduce it and what they expected. Do not name the faulty line or reveal the fix. You may
   write it in English (`"en"`), Bangla (`"bn"`) or a mix (`"mixed"`).

## task.json

```json
{
  "format": "craftly-task/1",
  "task_id": "ct-AUTHOR-NUMBER",
  "kind": "bugfix",
  "language": "python",
  "runtime": { "python": "3.12", "image": null, "network": false },
  "statement": "Issue text, 20 to 20000 characters.",
  "statement_language": "en",
  "grader": {
    "runner": "python-unittest",
    "fail_to_pass": ["test_ledger_hidden.py::TestRounding::test_half_up_on_negative"],
    "pass_to_pass": ["test_ledger.py::TestLedger::test_balance_after_deposits"],
    "timeout_sec": 60
  },
  "protected_paths": [],
  "provenance": { "origin": "original", "upstream_url": null, "upstream_commit": null, "spdx_licence": null },
  "difficulty_claim": "medium"
}
```

- `kind`: `bugfix`, `feature`, `refactor` or `test-writing`.
- `runtime.python`: `3.11`, `3.12` or `3.13`.
- `timeout_sec`: 10 to 600; keep the whole suite well under it.
- `difficulty_claim`: `easy`, `medium` or `hard`. Be honest; it is calibrated later.
- For licensed open-source code: `"origin": "open-source"`, `"spdx_licence": "MIT"`,
  `"upstream_url": "https://..."`, `"upstream_commit": "<40-hex commit id>"`.

## Steps

1. Design the repo: a small but realistic library or app (for example an invoice calculator,
   a log parser, a rate limiter, a CSV importer, a text-layout engine) with several modules.
2. Write the **fixed, correct** version first in `fixed-repo/` (outside the package
   directory). Write the visible and hidden tests against it and make sure they all pass.
3. Copy `fixed-repo/` to `ct-AUTHOR-NUMBER/repo/` and introduce the defect there (or remove the
   feature). Fill in `fail_to_pass` with every test that now fails and `pass_to_pass` with the
   rest. Do not put test files in `repo/`.
4. Write the patch and check everything in one command, with the Craftly CLI (download it once
   from the website's **API & CLI** page: `curl -fsSLO https://craftly-corpus-generator.vercel.app/craftly.mjs`):

   ```bash
   node craftly.mjs --task-check ./ct-AUTHOR-NUMBER --make-patch ./fixed-repo
   ```

   On macOS add `--trust-local-code` (there is no sandbox there; use it only for your own
   package). In a clone of the Craftly repository `node scripts/craftly-corpus.mjs` works the
   same, and so does `python3 -I static-suite/task_check.py ./ct-AUTHOR-NUMBER --make-patch ./fixed-repo`.
5. Read every `FAIL` line and its `fix:` hint, change the package and run step 4 again until it
   ends with `RESULT: ready to upload`.
6. Upload it, either with **Upload task ZIP** under *My coding tasks* on the Training page, or:

   ```bash
   node craftly.mjs --task-upload ./ct-AUTHOR-NUMBER
   ```

   A directory is checked and zipped first. The server runs the same checks in its sandbox;
   the result, with fix hints, appears under *My coding tasks* within about 10 minutes. To fix a
   rejected task, upload it again with the same `task_id`.

## Checks you must pass

| Check | Meaning |
| --- | --- |
| V0 | `task.json` and the layout follow craftly-task/1 |
| V1 | every `fail_to_pass` test fails on `repo/` |
| V2 | every `pass_to_pass` test passes on `repo/` |
| V3 | `solution/patch.diff` applies and makes every listed test pass |
| V4 | the fix touches no test or protected path |
| V5 | the tests fail when the fixed functions are stubbed out |
| V6 | a `fail_to_pass` test is hidden |
| V7 | hidden tests are not near copies of visible ones |
| D | identical results over three runs |
| V11 | not an exact copy of a task already uploaded (server only) |

When you finish, print the task id, the tier the check reported, and one line on what the
defect is. Do not paste the hidden tests or the fix into chat logs you share.
