# Craftly V21 static corpus suite

Python 3.12, standard library and SQLite. Run commands from the unpacked directory. This package is a backend worker and HTTP integration adapter. The production endpoint is deployed by the corpus backend owner.

## Local use

```sh
python3 -m unittest discover -v
python3 screen.py check '/private/incoming/corpus.zip' --store '/private/corpus-index'
python3 screen.py admit '/private/incoming/corpus.zip' --store '/private/corpus-index'
python3 corpus_coverage.py --store '/private/corpus-index'
python3 mirror.py '/private/team-train-zips' --store '/private/corpus-mirror' --watch --interval 15
# From another terminal, query the current disk snapshot
python3 corpus_coverage.py --mirror '/private/corpus-mirror'
```

Use `screen.py baseline` only as an operator backfilling an existing authorized TRAIN collection. For a collection with a known nested duplicate, first place the verified top-level originals in the private content-addressed store. The disk mirror stages these automatically. An unknown nested archive is held for separate intake. The mirror is a read model of the watched directory. Its database belongs to the generation identified by `mirror.current_store()`. Keep the upload worker's writable store separate from the mirror. Seed the authoritative upload index with the same complete inventory before enabling public admission. A fresh empty directory is appropriate only for a genuinely empty corpus.

## Agent workflow

For a mounted corpus disk, bind authenticated GET to `api_adapter.disk_plan(directory, mirror_store, targets=...)`. It refreshes the disk inventory, returns partial status on incomplete scans, and withholds suggestions until complete. Bind POST on that **same URL** to `api_adapter.handle("POST", writable_store, raw=...)` after reconciling the writable catalog with storage. For an authoritative continuously maintained upload store, `api_adapter.handle("GET", writable_store)` reads that catalog directly. GET returns what is present and suggested gaps. POST accepts one ZIP and returns a status, case-level feedback and coverage. The caller chooses a gap before generation and may need to choose again if another agent filled it meanwhile. Use `corpus_coverage.snapshot(db, targets=..., after_family=..., after_domain=...)` to page the family/domain inventory; the POST response is deliberately short. Targets are operator-controlled. An example goal is `{"id":"bn-authority","where":{"track":"office","language":"bn","keyword":"authorization"},"min_roots":20}`. Supply a list of these goals. The built-in minimum of one primary per track/language/difficulty combination is an illustrative starting policy.

Root counts use the earliest indexed representative of matching normalized input histories and exhibits. The family and domain labels come from the authored cases. Keyword tags use the small bilingual vocabulary in `corpus_coverage.KEYWORDS` and the visible user requests and labels. They describe observed evidence. They cannot identify every paraphrase or establish mastery of a subject. Changing vocabulary or identity rules requires a new index and a replay from the originals.

## Corrections and evidence

The implementation adapts the original V21 generator section 9.4, the first-party presentation validator and the demonstrated Opus repair rules. The original working tools are the Craftly research checkout's `alphabet_r111/v21_intake.py`, the first team's `REPAIR-POLICY.md` and `build_derivative.py`, and the second delivery's `tools/r3_review.py`.

The worker verifies original member pins before resealing. It can repair proven request-only DEMAND evidence metadata, lossless presentation framing, eligible inventory counts, and selected JSON transport defects. It records changes and preserves original bytes. A contradictory event, label, claim, or kernel needs independent evidence. The advisory checks make these visible without rewriting the answer or shortening a difficult example. The stricter structural check includes role visibility, ledger and exhibit links, presentation obligations and coverage gates. Submitted programs and exhibits are never executed.

Exact duplicates block the candidate ZIP; the author can keep the genuinely new cases and resubmit the repaired package. A publication warning includes evidence for a lexical near-match. Genuine semantic uniqueness across arbitrary languages is beyond static matching. A falling percentage of cases in an underrepresented domain is an editorial signal; it does not veto useful new work. Conflicting labels for the same EXTRACT/TRACE input go to review. Keep any human override explicit and audited by an authorized reviewer.

## Deployment

Use a bounded, network-isolated private worker for parsing. Enforce the V21 limits before buffering the request (32 MiB compressed and expanded, 8 MiB per member, 4,096 members) and set process memory/time and concurrent-upload budgets. The API host supplies authentication, tenant authorization, storage event reconciliation and rate limits. Expose only the author-facing response. Keep full diagnostic receipts and originals private. Never seed this author-facing index with evaluation data or customer records lacking authorization.

Local originals and derived ZIPs are immutable hash-named objects. The index serializes final checks and inserts in one transaction. In a hosted backend, keep one durable writer or port that transaction to PostgreSQL; stage immutable objects before committing their index and publication outbox. Deliver publication events idempotently. If an upload dies between staging and commit, retry against the same bytes. Reconcile staged objects and committed receipts independently. A duplicate response for a baselined item does not authorize a new publish. A static PASS is independent of corpus ownership, native execution validation and training admission.

See **TEAM-LEAD-HANDOFF.md** for the integration request and **VERIFICATION.md** for the measured scope.

## Coding-task packages (`craftly-task/1`)

`task_package.py` (format rules), `task_diff.py` (strict unified diffs), `task_sandbox.py`,
`task_grader.py` (0/1 reward) and `task_validate.py` (ingest checks V0–V11) implement ADR 0014.
Unlike the screening above, these modules **do run** the package's code, but only inside
`unshare -rn` with no network and with CPU, memory, file-size and time limits. They refuse to
run when `unshare` is unavailable. CI enables unprivileged user namespaces and sets
`CRAFTLY_REQUIRE_SANDBOX=1`, so the sandbox tests fail instead of skipping there.

`task_check.py` is the author's local check: the same validator, with a plain-language fix
for each failing check (`task_check_hints.json`, also shown on the website), `--make-patch`
to write `solution/patch.diff` from a fixed copy of the repo, and `--out-zip`. On macOS, where
there is no `unshare`, `--trust-local-code` runs the author's own package without the sandbox;
the server runner never does, and `CRAFTLY_REQUIRE_SANDBOX=1` refuses it.
