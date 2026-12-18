# 0014 — Verifiable coding-task packages

- **Status:** Accepted; phase 1 done (2026-12-17); phase 2a, the review queue and hidden-test custody done (2026-12-18)
- **Date:** 2026-12-18
- **Builds on:** `static-suite/r12_repo_sandbox.py`, `static-suite/r12_rlvr.py`,
  `static-suite/r12_golden_eval.py`, [0005](0005-training-selection.md)

## Context

Agentic coding models are trained with reinforcement learning from verifiable rewards (RLVR).
The model gets a real repository and a task. It acts with tools, and a grader returns 1 or 0
by running tests it never saw. A transcript alone teaches imitation. A task with a grader can
be replayed millions of times and score any new attempt.

Today a `code.debug` case in `r12.1-zip/1` stores the final files under `programs/<case_id>/`.
The transcript holds `repo.search`, `file.read`, `shell.run`, `file.edit` and `python.run` calls.
`code.debug` cases are capped at 10% of a batch.

On 2026-12-18 we measured every `code.debug` case in the 396-archive sample from the receipt
audit. The steps were: rebuild the starting repo by undoing each `file.edit`, then run the
case's tests before and after, offline, under `unshare -rn`.

| Result | Cases |
| --- | --- |
| Convertible: tests fail before, pass after, twice in a row | 204 |
| `file.edit` could not be undone (replacement not unique) | 4 |
| Stored final files fail, though the transcript shows `OK` | 4 |
| Tests already pass before the fix | 1 |
| **Total** | **213** |

So 96% of the existing coding cases can already be turned into a 0/1 task, which is good
news. They are weak RL tasks, though, for four reasons:

1. **Toy size:** the median repo has 4 files and 32 source lines; the largest has 190.
2. **No hidden tests:** the model reads the very tests that grade it. A policy can pass by
   special-casing them.
3. **One environment:** stdlib Python only, with no dependencies, packaging or multiple modules.
4. **No calibration:** we do not know which tasks are trivial and which are impossible.

The 4 cases whose stored files fail while the transcript shows `OK` are a data defect: the
stored file is not the file that was run. Ingest must catch this.

## Decision

Add a separate **coding-task package** to the corpus, `craftly-task/1`. A contributor uploads
one ZIP per task. The server validates it by running it and stores the hidden part where no
contributor, exporter or model can read it.

### 1. Package layout

```text
task.json                 # spec, see below
repo/                     # starting snapshot: the buggy or incomplete code (no .git)
env/requirements.lock     # optional; pinned, hashed wheels (phase 2)
tests/visible/            # tests the model may read and run, overlaid onto the repo root
tests/hidden/             # grader-only tests, overlaid onto the repo root; never exported
solution/patch.diff       # reference fix, unified diff against repo/
trajectory.jsonl          # optional: one solved agent transcript (existing R12 message format)
```

`task.json`:

```json
{
  "format": "craftly-task/1",
  "task_id": "ct-<contributor>-<n>",
  "kind": "bugfix | feature | refactor | test-writing",
  "language": "python",
  "runtime": { "python": "3.12", "image": null, "network": false },
  "statement": "Issue text the model sees, written as a user or bug report would write it.",
  "statement_language": "en | bn | mixed",
  "grader": {
    "runner": "python-unittest | pytest",
    "fail_to_pass": ["test_x.py::TestA::test_escape"],
    "pass_to_pass": ["test_y.py::TestB::test_basic"],
    "timeout_sec": 120
  },
  "protected_paths": [],
  "provenance": {
    "origin": "original | open-source",
    "upstream_url": null, "upstream_commit": null, "spdx_licence": null
  },
  "difficulty_claim": "easy | medium | hard"
}
```

A test file at `tests/visible/pkg/test_y.py` runs as `pkg/test_y.py` in the repo, and a test id
names that path (`pkg/test_y.py::Class::method`). Every overlaid test path is protected
automatically; `protected_paths` adds more (for example fixtures). The tier is computed by the
validator, never claimed. Phase 1 supports `python-unittest` on Python 3.11, 3.12 and 3.13 with
the standard library only. The rules live in `static-suite/task_package.py`.

### 2. The grader contract (reward = 1 or 0)

The grader takes the starting repo, applies the candidate's final repo state, and then:

1. **Drops every protected path** from the candidate's state and overlays the package's
   visible and hidden tests. A policy that edits, deletes or adds tests gains nothing.
2. Runs the tests offline in a fresh sandbox (`unshare -rn`, CPU, memory, file-size and
   wall-clock limits, fixed `PYTHONHASHSEED`). It refuses to run at all without `unshare`.
3. Reads results per test from a harness that reports with a nonce it read before any task
   code was imported. The harness also checks that `unittest.TestCase` was not monkeypatched.
   Candidate code shares that process, so this is a deterrent, not a proof; out-of-process
   reporting is phase 2.

**Reward is 1 only if every `fail_to_pass` test passes and every `pass_to_pass` test still
passes.** Otherwise it is 0, and the grader returns the failing test ids for diagnostics. This
is the SWE-bench FAIL_TO_PASS / PASS_TO_PASS shape. Code: `static-suite/task_grader.py`
(`grade`), sandbox `task_sandbox.py`.

### 3. Ingest validation

A package is `accepted` only when every check passes. Each check runs three times, and all
three results must agree; any disagreement counts as flaky and rejects the package.

| # | Check | Catches |
| --- | --- | --- |
| V1 | Starting repo: every `fail_to_pass` test fails | already-solved tasks |
| V2 | Starting repo: every `pass_to_pass` test passes | broken environment |
| V3 | Starting repo + `patch.diff`: every listed test passes | wrong reference fix (the 4 defects above) |
| V4 | `patch.diff` touches no `protected_paths` | fixes made by editing tests |
| V5 | Null patch and "delete the function body" patch score 0 | tests too weak to tell |
| V6 | At least one `fail_to_pass` test is in `tests/hidden/` | grading only on what the model saw |
| V7 | Hidden tests are not derivable from the visible ones: no copy, Jaccard < 0.8 | fake hiding |
| V8 | Size floor for tier B and above (§5) | toy tasks sold as real |
| V9 | Licence: `original`, or an SPDX id on the allow list (MIT, BSD-2/3, Apache-2.0, ISC, PSF) | legal risk |
| V10 | Contamination: repo and statement fingerprints (simhash, as in `r12_golden_eval.py`) are not near public benchmarks or the private holdout | leaked evaluations |
| V11 | Exact and near duplicates against existing tasks | farming one bug many times |

Edge functions (Deno) cannot run Python. Validation therefore runs in a **task runner** outside
Supabase, in two stages:

- **Phase 1:** a GitHub Actions job every 10 minutes. It claims `pending` packages from a queue
  RPC, runs V1–V11 in the same sandbox as the receipt audit, and writes the result back with
  a service-only RPC.
- **Later:** the same script runs on a self-hosted machine
  ([runbook](../runbooks/self-host-mac-mini.md)) when volume grows.

The edge function checks only transport limits (ZIP size, `task.json` present, `format`,
`task_id`), stores the upload and queues it. Every format rule, V4 and V9 included, runs in the
runner from `static-suite/task_package.py`, so the rules have one source of truth. The
validator (`task_validate.py`) also checks that results are identical over 3 runs (check `D`).
Its report holds ids and counts only, never test or solution source, because the repository
and its Actions logs are public. Phase 1 does exact duplicates (V11) by fingerprint; near
duplicates and V10 come in phase 2.

### 4. Hidden-test custody

- After a package is accepted, `tests/hidden/` and `solution/` are split out into the
  **grader bundle**, `tasks-private/<task_id>/grader-<sha256>.zip`. `r2SignedUrl` refuses any key
  under `tasks-private/`, so no download link can name it, and `archive_links`' path rule
  cannot either. Only the edge function reads it, for admin review.
- The rest (`task.json`, `repo/`, `tests/visible/`, `env/`, a transcript) is the **environment
  bundle**, `tasks/<task_id>/env-<sha256>.zip`; `package_key` then points at it. The full upload
  is deleted. `package_sha256` keeps the upload's hash; `env_sha256` and `grader_sha256` hash
  the bundles (`coding_task_custody` migration).
- The split (`corpus-upload/coding_task_custody.ts`, action `task_custody_sweep`) runs at the
  end of every task-runner run, so a task is split within about 10 minutes of acceptance. The
  runner prints counts only. A replaced or deleted task also loses its grader bundle.
- The contributor wrote the hidden tests, so "hidden" means hidden from models and exports,
  not from the author. To stop authors from leaking their own tests, near-duplicate checks
  (V10) also compare new uploads' statements and repos against all hidden tests.
- Exports (§6) produce two bundles: the **environment bundle**, safe for the training cluster,
  and the **grader bundle**, kept by whoever runs the RL reward service. They are signed
  separately and hashed into the export manifest.

### 5. Difficulty tiers and calibration

| Tier | Repo floor | Typical source |
| --- | --- | --- |
| A — toy | none | current `code.debug` conversions |
| B — module | ≥ 5 source files, ≥ 300 lines, at least two modules involved in the fix | original tasks |
| C — real repo | snapshot of a real open-source project at a pinned commit, ≥ 2,000 lines | open-source bugs and features |

The contributor's difficulty claim is only a hint. After acceptance, each task is attempted
`k = 8` times by a fixed open-weights coding model in the same sandbox. The observed pass rate
gives the calibrated difficulty:

| Pass rate | Label | RL use |
| --- | --- | --- |
| 8 of 8 | `trivial` | excluded from RL (no learning signal) |
| 1–7 of 8 | `learnable` | best for RL |
| 0 of 8 | `frontier` | kept; reviewed by a person to confirm it is solvable |

The model and `k` are recorded in the manifest so the labels can be recomputed. Calibration
is phase 3, because it needs inference compute.

### 6. Database and export

New tables, sketched here and specified in their migration:

- **`coding_tasks`:** `task_id`, uploader, upload id, `status`
  (`pending | validating | accepted | rejected`), tier, kind, runtime, licence, the SHA-256 of
  the public and private parts, `fail_to_pass` and `pass_to_pass` counts, calibration
  `pass_at_8`, timestamps.
- **`coding_task_validations`:** one row per run, with each check V1–V11 and its result, the
  runner version, and timings.

Admin review (ADR 0003/0004) gets a coding-task queue. Reviewers read the statement,
`patch.diff` and the hidden tests, and judge whether the task is fair and the statement is
enough to solve it.

The training export (ADR 0005) gets a `craftly-task-rlvr/1` format:

- One JSONL row per task: `task_id`, statement, tool schema, runtime, environment bundle
  hash, grader reference, tier, calibrated label and the group split key.
- Optionally, the solved `trajectory.jsonl` as an SFT warm-start row.

Splits are grouped by upstream repo and contributor, so no repo appears in both train and
validation (`_group_split` in `r12_rlvr.py`).

### 7. Converting existing cases

`static-suite/task_convert.py` turns `code.debug` cases into **tier A** tasks. Their tests
become `fail_to_pass` and `pass_to_pass` from the before and after runs, and the case
transcript becomes `trajectory.jsonl`. They have no hidden tests, so they serve only as warm-up
or curriculum tasks and never count toward the hidden-test RL set.

On the 396-archive sample, 203 of 213 cases converted, and all 203 passed validation locally.
The other 10:

| Reason | Cases |
| --- | --- |
| Stored fix does not pass its own tests (data defect) | 4 |
| `file.edit` calls cannot be undone | 4 |
| Tests already pass before the fix | 1 |
| Bug is an infinite loop (the starting run times out) | 1 |

All 203 packages were uploaded on 2026-12-17. The first `task-validate` run on GitHub
Actions validated them with its OIDC token in about 6 minutes: 202 accepted (tier A), all
with identical results over 3 runs and all passing the stubbed-fix check (V5). One was
rejected as an exact duplicate (V11) of another case in the same archive. One transient
download error was reported as `error`, and the package was claimed again and accepted.

## Phases

| Phase | Work | Done when |
| --- | --- | --- |
| 0 | This ADR; the user confirms the open questions below | decisions recorded |
| 1 (done) | `craftly-task/1` schema and static checks in edge and Python; the grader (`task_grader.py`); the runner workflow with V1–V9 and V11 (exact); the `coding_tasks` tables; tier A conversion of existing cases | 202 tier A tasks accepted from 203 conversions, each run 3× with identical results |
| 2a (done) | Contributor self-service: the generator prompt `public/Craftly-Task-Generator-Prompt.md`; the local author check `static-suite/task_check.py` (same checks, fix hints from `task_check_hints.json`, `--make-patch`, `--trust-local-code` for macOS only); CLI `--task-check` / `--task-upload`; upload and *My coding tasks* results on the Training page; upload-only CLI keys for every contributor (`contributor_upload_keys` migration) | contributors can build, check, upload and fix tasks without an admin |
| 2b (done) | Admin review: *Review → Coding tasks* lists every task with per-contributor counts, opens a package (code, visible and hidden tests, fix, transcript), and records approved / needs_fix / rejected with a six-question checklist and a note (`coding_task_reviews`, `coding_task_review` migration). A needs_fix task may be re-uploaded under the same id; a new package clears the review; nobody reviews their own upload except R12-converted tasks | admins can judge every validated task in the website |
| 2c (done) | Hidden-test custody: accepted packages are split into the environment bundle and the private grader bundle (§4); the 202 existing tasks were split and checked file for file against the originals | no accepted task keeps its hidden part outside `tasks-private/` |
| 2 | `requirements.lock` with an offline wheelhouse; V9–V10 | first 50 tier B tasks accepted and reviewed |
| 3 | Calibration (`pass@8`); tier C from open-source snapshots; `craftly-task-rlvr/1` export; container image runtime | first RLVR export with calibrated labels |

## Decisions and open questions

Decided on 2026-12-18:

1. **Separate format:** coding tasks are a separate `craftly-task/1` upload, not a case kind
   inside `r12.1-zip/1`.
2. **Runner host:** phase 1 runs on GitHub Actions. The repository is public, so the minutes
   are free; it also means nothing private may reach a log.

Still open:

3. **Open-source snapshots (tier C):** should contributors be allowed to bring real
   open-source repos at a pinned commit, with only permissive licences?
4. **Calibration model:** which open-weights model, and where it runs (phase 3).
5. **R12 coding cap:** coding tasks are counted as their own target, outside the R12 mix's
   10% coding share. This is the working default until it is confirmed.

### Contributor access (phase 2a)

Every contributor may create up to five **upload-only** CLI keys (`cli_api_keys.scope =
'upload'`). `corpus-upload` accepts them only for the R12 upload actions and `task_upload`;
corpus-api and corpus-cli refuse them, so such a key cannot list, read or download anything.
Contributors upload at most 300 tasks a day, may not reuse another person's `task_id`, and see
only their own tasks (`task_mine`, website session only). The local check runs the package's
code; outside the Linux sandbox it does so only with `--trust-local-code`, which the server
runner never uses and `CRAFTLY_REQUIRE_SANDBOX=1` refuses.

## Consequences

- Coding data becomes gradable: any future model attempt can be scored without a person.
- Hidden tests make the data resistant to reward hacking, but add a custody duty: a leak of
  `tasks-private/` would turn RL tasks into SFT examples. The prefix must be audited like the
  backup bucket.
- Validation costs about 3 × (V1–V5) sandbox runs per package, roughly 10–60 s of CPU for
  tier A/B. Tier C with dependencies costs more and needs the offline wheelhouse.
- The design is Python-only at first; adding another language means a new `runner` value and
  its JSON reporter, nothing else in the contract.
