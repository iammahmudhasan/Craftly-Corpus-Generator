# Craftly Workspace ⚡

A high-performance, dark-mode, high-contrast web application designed for frictionless dataset archive ingestion and administrative oversight, built with **React**, **Vite**, **TypeScript**, **Tailwind CSS**, and **Supabase** (`@supabase/supabase-js`).

---

## 🏗️ Architecture — target layered plan

The project is moving to a strict four-layer split so every request follows
**user → frontend/CLI → backend API → database**:

```text
User / Browser / CLI
        ↓
Frontend (UI only) or CLI client
        ↓  HTTPS /api/v1/*
Backend API (Express 5 + TypeScript: auth, roles, validation, jobs)
        ↓  server-only credentials
PostgreSQL / SQL functions / object storage
```

- **Frontend** is UI only: it calls the backend API, never Supabase/Postgres/
  storage/auth directly. Target folder taxonomy follows
  `PH-Healthcare-Nextjs` (`src/api`, `src/hooks`, `src/components/modules`,
  `src/providers`, `src/routes`, `src/types`, `src/validation`, ...).
  - **State:** TanStack Query owns server state; Zustand owns small domain
    stores for global client/UI state; React Context is only for providers/
    theme/QueryClient. Do not duplicate API data in Zustand, persist sensitive
    data, or add Redux without a new approved ADR.
- **Backend** is the only layer with database/storage/auth secrets. Target
  structure follows `L2B7-Project-PH-Healthcare-Backend`
  (`src/server.ts`, `src/app.ts`, `config`, `lib`, `middleware`, `utils`,
  `module/<domain>/{route,controller,service,interface,validation}`).
  The two reference repos are style references only — never copy their
  Next.js/Prisma/auth/env/domain assumptions; Craftly SQL, cookie sessions,
  Vite, and docs win on conflict.
- **Database**, **CLI**, **contracts**, and **tools** become separate top-level
  areas (`database/`, `cli/`, `contracts/`, `tools/`).
- **Backend standards (no repeated boilerplate):**
  - Async controllers use `catchAsync`; errors use `AppError` + one global error
    handler; success uses `sendResponse`; `try/catch` is only for real
    recovery/cleanup boundaries.
  - List/search/filter/sort/pagination endpoints use the shared `queryBuilder`
    with per-domain whitelists, parameterized SQL, escaped wildcards, stable `id`
    tie-breaker, max page limit, and count/meta tests.
  - Schema is split by domain in `database/schema/*.sql` (fragments <=400 lines);
    `database/schema.sql` is generated from them by
    `tools/scripts/build-schema.mjs` and never hand-edited. One logical DB change
    = owning fragment + one migration + regenerated `schema.sql`.
  - Shared helpers cover validation (`validateRequest` + Zod), `pickFields`,
    `withTransaction`, authz/ownership, storage signing, audit, retry, logging,
    and config (only `backend/src/app/config` reads `process.env`).
- **Working on the live project:**
  - **One item at a time:** implement → test → verify → commit → push → tick
    the current checklist item before starting the next. Never do all changes
    at once or mix items.
  - **Operator rule:** Mahmud is the maintainer and only person who authorizes
    production access/deploys/schema/secret changes. If you are not Mahmud, do
    not start unless you have enough AI plan/quota/context to finish the whole
    item plus tests/verification; stop before editing if the limit is close.
  - **Tests for every code change:** routes, helpers, query-builder, auth,
    transactions, hooks, stores, components, bug fixes, and schema changes.
    Pure docs still pass link/diff checks. No skipped/missing tests.
  - **Live safety:** local staging only, no production secrets in prompts/logs/
    tests, no applied-migration edits, backup + expand-contract + rollback for
    production schema changes, stop on destructive/unclear work.
  - **Claude/Gemini/other tools:** read `AGENTS.md`, the skill, and the next
    checklist item each session; mirrors repeat the hard rules; repository docs
    win over tool memory.
  - **Meaningful code:** act as a senior full-stack engineer; read first, use
    domain names, no `any`/`@ts-ignore`/dead code/placeholders/swallowed errors.

**Status:** the plan, ADR, project skill, and contributor instructions are
committed, but the code migration has not started yet — the app still uses
`src/`, `supabase/`, `static-suite/`, and `scripts/` and the current Quick Start
below. Contributors must follow the target boundaries for all new/changed code
and follow the ordered checklist one small change at a time:

- Architecture plan: [`docs/architecture/README.md`](docs/architecture/README.md)
  and [`docs/architecture/layers.md`](docs/architecture/layers.md)
- Live-project protocol (read first):
  [`docs/architecture/working-agreement.md`](docs/architecture/working-agreement.md)
- Migration roadmap: [`docs/architecture/migration-roadmap.md`](docs/architecture/migration-roadmap.md)
- Domain mapping: [`docs/architecture/domain-mapping.md`](docs/architecture/domain-mapping.md)
- Backend conventions / shared helpers:
  [`docs/architecture/backend-conventions.md`](docs/architecture/backend-conventions.md)
- Frontend conventions / state / tests:
  [`docs/architecture/frontend-conventions.md`](docs/architecture/frontend-conventions.md)
- Detailed one-by-one to-do checklist:
  [`docs/architecture/todo-checklist.md`](docs/architecture/todo-checklist.md)
- ADR: [`docs/decisions/0056-backed-by-api.md`](docs/decisions/0056-backed-by-api.md)
- Contributor skill: [`.opencode/skills/craftly-architecture/SKILL.md`](.opencode/skills/craftly-architecture/SKILL.md)

---

## 🌟 Key Features

### 1. Frictionless Contributor Upload Flow (`corpus.zip`)
- **Zero Configuration for Contributors:** Team members never have to rename files, look up IDs, or pick subfolders manually.
- **Drag-and-Drop + File Picker:** Restricted strictly to `.zip` archives (`application/zip`, `application/x-zip-compressed`).
- **Subtle Metadata Accordion:** Pre-fills `dataset_name: "default-corpus"` and `model_version: "v1.0"` by default in a collapsed section, allowing one-click uploads directly upon file selection.
- **Automated RLS-Compliant Storage Path:** The browser first stores each ZIP at `${user.id}/.staging_<sha256>.zip` (one object per file, so a retry reuses it), commits its row with `submit_corpus_uploads_batch`, then renames it to its permanent serial file `${user.id}/corpus_NNNNNN.zip`. The first folder is always the uploader's id, which Supabase Storage RLS requires:
  ```sql
  (storage.foldername(name))[1] = auth.uid()::text
  ```
- **Automatic Ingestion Record:** Each committed upload gets a `public.corpus_uploads` row (`uploaded_by`, `original_filename`, `storage_path`, `file_size_bytes`, hashes, `r12_summary`, `status: 'queued'`) and a permanent `corpus_seq`.
- **No lost uploads:** If the commit times out after the ZIP is stored, the file is kept and `corpus-upload?action=recover_staged_uploads` (pg_cron, every 15 minutes) screens it and adds it for its owner, so contributors never re-upload. Recovery and orphan cleanup delete a staging file only when it is a byte-identical copy of an archive already in the corpus; contributors may delete only their own staging files that no row references. Design: [`docs/decisions/0007-durable-upload-intake.md`](docs/decisions/0007-durable-upload-intake.md), [`docs/decisions/0008-staging-cleanup.md`](docs/decisions/0008-staging-cleanup.md). Duplicate checks probe a compact 64-bit case-hash key, and a 20-file commit takes about 0.1 s ([`docs/decisions/0009-fast-intake-lookups.md`](docs/decisions/0009-fast-intake-lookups.md)).
- **Replay check (R12.5):** every case is replayed against its own archive: `doc.read` must return the exact page text, `web.search`/`web.fetch` must use the user's words and the saved pages (a fetched page has `first_visible_turn: null`), no made-up tool errors, `calc` exact, numbers in answers already on screen (a CSV cell, an item of a comma list and a rounding of a shown number count; a clarifying question before any tool runs is not an answer), file claims in answers backed by a write call. Until `R12_REPLAY_ENFORCE_FROM` (`src/features/r12/r12.replayGate.ts`) a failing case is reported (amber line on the upload page, CLI warning, `r12_summary.replay`); from then it refuses the upload. Design: [`docs/decisions/0015-replay-gate.md`](docs/decisions/0015-replay-gate.md).

### 2. Multi-Tenant Role-Based Access Control & Top Bar
- **Role Detection:** Dynamically resolves the user's role (`contributor` vs `admin`) from `public.profiles`.
- **Top Navigation Bar:**
  - Authenticated user's name and email.
  - High-contrast role badge (`Admin` with emerald glow or `Contributor` with indigo glow).
  - Admin view switcher (`All Uploads` vs `My Uploads`).
  - Session sign-out button.
- **Session Persistence:** Full auth lifecycle and automatic session restoration via Supabase Auth.

### 3. Upload History & Admin Oversight
- **Real-Time Data Table:** Uploads sorted by `created_at` descending, with Supabase real-time channel subscriptions (`postgres_changes`).
- **Contributor View:** Contributors automatically see only their own uploads via Postgres RLS.
- **Admin View:** Admins have cross-contributor visibility with contributor profile details, dataset tags, model versions, exact file sizes, and pipeline status badges.
- **Temporary Signed URL Downloads:** Authorized users and admins download ZIP archives through `corpus-upload?action=archive_links`, which returns short-lived signed links (60 s for one archive, 300 s for bulk downloads) from whichever store holds the archive. The rule is the bucket's read policy: your own folder, or any folder for admins.
- **Archives in Cloudflare R2:** Uploads land in Supabase Storage first. Every minute the `r2-archive-offload` job (`corpus-upload?action=offload_archives_to_r2`) copies finalized archives to the private R2 bucket under the same key. R2 verifies the SHA-256 of every upload. The job then records the copy in `corpus_r2_objects`, sets the row's `storage_provider` to `r2`, and only then deletes the Supabase copy. It needs four Edge Function secrets: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_BUCKET`. `?action=r2_health` (admin) tests them. See `docs/decisions/0011-r2-archive-store.md`. The scheduled run also removes `.staged_commit_` copies more than a day old that no upload row points to (left behind when a commit failed), copies every `corpus-staging` object older than an hour to R2 under `staging-archive/` and deletes it from Supabase once the copy is verified, removes signed CLI `pending/` objects that never committed after a day, and refreshes the storage reading behind the upload capacity gate (`upload_load_safety` migration, `storage_sweep.ts`). The storage audit counts an archive as indexed when its cases are in `corpus_case_hashes`; the frozen legacy batch index is reported apart as `legacy_v21_indexed_count` (`storage_audit_case_hash_count` migration).
- **Database backup every third night:** `.github/workflows/db-backup.yml` dumps the database as the read-only `craftly_backup` role and test-restores it into an empty PostgreSQL 17. It then encrypts it with GPG and keeps the copies of the last 14 days and weekly copies for 8 weeks under `db-backups/` in R2. For setup (five GitHub secrets) and restore, see `docs/runbooks/db-backup.md`.
- **Load and security (many uploads at once):** what keeps the site up when hundreds of people upload together, and how it is defended, is in `docs/runbooks/load-and-security.md`. In short: no realtime fan-out of `corpus_uploads`; new staging uploads wait (503 + `Retry-After`, or the storage insert policy) while Supabase Storage holds more than 600 MB or one account has 300 archives waiting; at most six website commits run at once and an API commit waits at most four seconds for the index lock (`craftly_busy`, 55P03), and the browser and CLI back off and retry; non-admin API uploads are held to 300 a minute and 6,000 an hour (429); archives move to R2 a minute after commit. Upload-only keys may send at most 25 MB through the signed path, and only admin keys may commit an archive the server cannot screen.
- **Account emails:** every Supabase Auth email (sign-up, invite, sign-in link, password reset, email change, verification code and the security notices) is written in Bangla and English in `scripts/lib/auth-email-templates.mjs`. Preview with `node scripts/auth-emails.mjs --preview <dir>` and push with `--apply`. On the free plan Supabase accepts the templates only after custom SMTP is on; until then use `--apply --settings-only`. Links last 30 minutes. Custom SMTP on `craftlyrobot.com` and the `workspace.craftlyrobot.com` domain: `docs/runbooks/auth-email.md`.
- **CSV exhibits and note fields (20 Dec):** a `.csv` exhibit is quoted as the CSV text itself; a companion `.txt` is optional and, if present, must be identical to the CSV (`r12.csvCompanion.ts`, edge `r12_csv_companion.ts`, Python `r12_csv_companion.py`). Every quote in `passages[]`, `citations[]` and `noise[]` must come from a text source exhibit: never a `.pdf`/`.docx`/`.xlsx` file (its words are only in the companion `.txt`) and never the deliverable (`role: "deliverable"`) (`r12.quoteSources.ts`, `r12_quote_sources.ts`, `r12_quote_sources.py`). Case fields `answer_span`, `script` and `refusal_kind` are checked when present (a single `answer_span` object is the answer itself or exhibit words the answer or final message quotes word for word, like a one-span list), and from 00:00 Dhaka on 22 Dec 2026 every case needs `script` and every refusal `refusal_kind` (`NOTE_FIELDS_REQUIRED_FROM` in `r12.noteFields.ts`, `r12_note_fields.ts`, `r12_note_fields.py`). `split: "sealed"` marks the sealed question pack, which the SFT, DPO and RLVR exports always leave out. `npm run test:sync` keeps the browser and edge copies identical.
- **The night note's checks (20 Dec):** `answer_span` may be a list of passages with `spans_required: "all"` (only enough together) or `"any"` (the intake contract below added `"one"` and dropped the source-order rule); `script` also takes `mixed`. From 00:00 Dhaka on 22 Dec the upload gate also refuses text that is not NFC or carries invisible characters (BOM, soft hyphen, zero-width space, word joiner, direction marks; ZWJ/ZWNJ only inside Bangla words), and a `split: "sealed"` question that offers answer choices or has no one-line exact answer (`r12.textHygiene.ts`, `r12.sealed.ts`, edge and Python copies). The batch gate adds search-then-answer per language, refusals after a search, several user turns, long sources, mixed script, code and injection shares, pages used in more than 3 cases or 2 refusals, pages with no unanswerable question, exhibits without URL or licence, two-passage answers, text hygiene, sealed questions that share a page, template or near-copy with training, and the human review: `--review-sample DIR` writes the intake contract's `review-sheet.csv` (`case_id, reader_1, reader_2, finding`) for a blind 200-case sample (100 `script: bn`, 100 latin, romanised or mixed; a smaller batch is read whole), with `reading.csv` and the sources beside it, and `--review-sheet` checks the signed sheet (two different readers, `finding` `clean` or one of `quote_wrong`, `answer_wrong`, `unnatural_language`, `question_leaks_answer`, `refusal_not_justified` on every row, 3% or fewer not clean). A batch is ready only with a passing sheet, balanced evidence position and refusals near 15% that all searched. Repeats are checked against the server's own case hashes: `node craftly.mjs --case-hashes prior-hashes.txt` (any key) downloads them (`corpus-upload?action=case_hashes`), and the gate computes the same hash. `static-suite/gate-for-folder.py FIRST LAST report.json [options] FOLDER` is the form the corpus notes use.
- **Intake contract `r12.5-intake/1` (20 Dec late note):** an archive whose manifest says `contract: "r12.5-intake/1"`, or a case that carries `behaviour`, is held to `INTAKE-CONTRACT.md` at upload. `behaviour` is one of `search_read_quote`, `hold_after_search`, `state_precisely`, `ask_before_resolving`, `explain_checked_result` and `resume_after_days`. Every message has `at` (ISO 8601 with zone, never going back), and every tool result has a `status` (`ok`, `none`, `conflict`, `error`, `timeout`) that is true for its content. A failure with no later success makes the case a hold. Only holds refuse, and a hold searches first. `answer_span` is a list with `spans_required` `one`, `all` or `any`, quoted in the final answer, on real pages. `refusal_kind` takes seven values, each with what it needs (a tool status, `conflicts[]` or a superseded fact). The `claim`, `fork`, `resume` and `explanation` records are checked against the turns they name (`r12.intakeContract.ts`, edge `r12_intake_contract.ts`, Python `r12_intake_contract.py`; one shared fixture `static-suite/fixtures/intake_contract_cases.json`). A batch that declares the contract is not held to the old portfolio mix (task and skill shares, multi-turn and math quotas). Train/evaluation leakage, repeated answers and the 75-character median final answer still apply. The generator prompt keeps all its earlier sections and ends with an **Output Specification** (O1–O9) of this output: every manifest and case field with its allowed values, the behaviour to `task`/`skill`/`approach`/`check` table, the tool rules and a table of common refusals with their fix. Its section O9 is a 15-case example batch (cases 13–15 show `tools.chain`, `documents.read` and `output.structured` inside the six behaviours, section R9 the 21 December targets) that `scripts/lib/prompt-examples.checks.mjs` (website, server screen, replay) and `static-suite/test_prompt_examples.py` (Python validator with programs run, intake contract) validate, through `static-suite/prompt_examples.py` (ADR 0016). `refusal_kind: null` and `spans_required: null` count as absent; holds of kind `empty_return`, `tool_error` and `timeout` need no exhibit; a broken `claim`/`fork`/`resume`/`explanation` record names its first wrong field. An explanation number marked `"receipt"` may come from any checked `calc`/`python.run` result before the explained turn, not only the one `receipt_tool_call_id` names. Empty returns and recorded errors are not matched against exhibits or treated as made-up errors by the replay check. The lead's batch check ships as `static-suite/intake_check.py` (`PRIOR_HASHES=intake-hashes.txt python3 -I static-suite/intake_check.py FOLDER report.json`). Its repeat key is not the server's case hash, so the server keeps it too: `private.case_intake_hashes` was seeded from the lead's `prior-hashes-to-011414.txt`, and the cron job `intake-hash-sweep` adds the keys of every r12 archive from 11415 on (`intake_hash.ts`, `intake_hashes_route.ts`, migration `intake_hashes`). `node craftly.mjs --intake-hashes intake-hashes.txt` (any key) downloads the whole list (`corpus-upload?action=intake_hashes`). The 803 late-batch cases on the lead's fix list are held back as gate flags (source `corpus-note-20dec-late 011305-011414`). From the 21 December review two more rules apply at upload: every tool result answers a call an earlier assistant message made (`tools.result_without_call`), and a `number` check's value is written whole in the final assistant message, never split by backticks (`check.answer_fails_own_check`; `r12.ownCheck.ts`, edge `r12_own_check.ts`, Python `r12_own_check.py`). `calc`'s `round()` now rounds the decimal as written, ties to even, in both runtimes, as the prompt says (`round(2.675, 2)` is `2.68`), and a citation label such as `[e1]` no longer counts as a number of an explanation. The 135 broken cases of batch 011415–011840 (10 `answer_span`, 4 own-check, 3 result-without-call, 118 in-batch repeats) are held back as gate flags (source `corpus-note-21dec batch 011415-011840`). A member's `fix_rejects.py` showed four checker faults, now fixed in all three runtimes: the operands of a `calc` expression or `python.run` code the model ran count as shown numbers; `explanation.numbers` values in Bangla digits match; an explanation value that rounds its receipt (`43` for `42.857`) is accepted; and markdown marks (`` ` ``, `*`) and curly quotes no longer break the `answer_span` quote. The script's own trick is closed: a number in backticks is checked like any other (only inline code that holds code is skipped, `unwrapProseCode`). Checks in `scripts/lib/member-rejects.checks.mjs` and `static-suite/test_member_rejects.py`; 8 cases of the batch whose numbers are not on screen are gate flags (source `member fix_rejects review 21dec`).
- **Reviewers check quotes:** the review page lists every quote beside the exhibit text at its span, broken ones first, and greys out **Approve** for a case with a broken quote or an open batch-gate flag; the database refuses that approval too (trigger on `case_reviews`, migration `review_gate_flags`).
- **Gate flags hold broken cases back from training:** `private.case_gate_flags` stores cases the batch gate found broken (verdict `needs_fix`, one row per upload, case and rule). The training plan drops every open flagged case with reason `needs_fix_gate`, reviewed or not, without touching reviews or reviewer and contributor stats; admins list them with `list_case_gate_flags` (migration `case_gate_flags`). The 20 Dec run flagged 1,684 approved cases whose quotes were not in their source exhibit.
- **Upload size (21 Dec):** one corpus ZIP is 200–800 KB on the website, the API and the CLI, the range where the audit of all 11,875 archives found 95% good ones. Larger archives need an admin key and `--signed`; existing archives are untouched. Method, tables and limits: [`docs/decisions/0017-upload-size-range.md`](docs/decisions/0017-upload-size-range.md).
- **Templated work is refused at upload (21 Dec):** the first question and last answer of each case are compared, without numbers, with the rest of the ZIP and with every stored archive. A ZIP where 20% or more of the cases repeat the wording of another one is refused on the website, the API and the CLI. Measured on all 11,875 archives: no good archive since 14 December is over the limit, and 88% of the bad ones are. See [`docs/decisions/0019-templated-work-gate.md`](docs/decisions/0019-templated-work-gate.md).
- **Outside uptime check:** the workflow `uptime.yml` asks the site and the database for an answer every 15 minutes; GitHub emails the owner when one is down. Steps: [`docs/runbooks/load-and-security.md`](docs/runbooks/load-and-security.md).
- **Locked second copy of every archive:** cron `r2-vault-sync` copies each archive and database backup to the bucket `craftly-corpus-vault`, whose lock rules stop anyone, our own keys included, from deleting or overwriting them. See [`docs/decisions/0018-locked-vault-copy.md`](docs/decisions/0018-locked-vault-copy.md).
- **Batch gate before upload:** `python3 -I static-suite/r12_batch_gate.py <batch-folder> --report report.json --fixlist fixlist/` runs the validator on every archive and measures the batch against the corpus scorecard (broken quotes, repeats, validator errors, template and opening shares, thin task rows, real sources, evidence position in long documents, refusals and whether they searched, turns, tool calls, final-message length, variants, conflicts, English and romanised shares, `library/`, warnings); it exits 1 on a hard failure and `--fixlist` writes CSVs naming the exact cases. `--prior-hashes` / `--write-hashes` catch repeats across batches. The programs inside the archives run locked in (`static-suite/r12_program_lock.py`, `docs/decisions/0078`): no file, process or network of your computer is in reach. That needs Linux; elsewhere they are not run and the gate says so (`programs_run` in the report), unless you pass `--trust-programs` for archives you made yourself. `--no-programs` runs none at all.
- **Local staging:** `scripts/local-staging/up.sh` loads `supabase/schema.sql` into a throwaway local PostgreSQL with stand-ins for Supabase's own schemas and runs the newest migration twice; `load-test.py` sends an upload burst at it. CI runs both on every push (job `schema`). See `docs/runbooks/load-and-security.md`, section 8.
- **Ops health watchdog:** every hour at :07, pg_cron calls `prompt-push?action=health`. It checks failed or silent cron jobs (an hourly job is silent after two hours without a run, a daily or weekly one after eight days), failed job calls, missing archives, the index status, database size, Supabase file storage size (warn above 700 MB, fail above 900 MB of the 1 GB plan), system upload errors, stuck staged uploads, 5xx responses of the edge functions, whether corpus-upload, corpus-api and corpus-cli still start (an `OPTIONS` probe, retried once) (each records its own in `edge_error_events` via `_shared/edge_errors.ts`), and whether the newest database backup in R2 is fresh enough (one is due every third night). It pushes a notification to admin devices when the set of problems changes, every 12 hours while one remains, and once when all is healthy again. The latest report is in `ops_health_state`; SQL is in the `ops_health_watchdog` migration (storage check: `ops_health_storage_check`, edge 5xx check: `ops_health_edge_errors`). A pg_cron `job startup timeout` (several jobs due in the same minute) is not reported once a later run of that job succeeded, and the server re-screen of website uploads applies the rules in force when the upload was made, not those of the moment it screens (`screen_rules_at_upload_time` migration).
- **Upload diagnostics stay for real problems:** every failed upload is recorded in `upload_diagnostics` with one code taken from its first reason and a `kind`: `content` when the upload rules refused the ZIP (the contributor saw why), `system` otherwise. When a contributor gets an upload in, a trigger on `corpus_uploads` resolves their earlier open rule rejections; it never fails the upload (a failure is logged as a warning), and cron `diagnostics-autoresolve-sweep` applies the same rule every 10 minutes in case the trigger missed one. The browser used to drop that kind when it queued a refused file, so rule rejections came in as `system` and never resolved; it keeps the kind now, and a trigger marks any web preflight report whose message is a validator message as `content` (`diagnostics_rule_kind` migration). What stays open is a contributor who keeps being refused, and every system error (`upload_diagnostics_autoresolve` and `upload_diagnostics_autoresolve_sweep` migrations; checks in `scripts/lib/upload-diagnostics.checks.mjs`). API and CLI uploads miss nothing: `corpus-upload/upload_failure_net.ts` records every error response to an upload (direct ZIP, signed two-step upload, `task_upload`) that no route recorded itself, at most once per request, and marks it with the header `x-craftly-diagnostic: recorded`; a revoked or expired CLI key used for an upload is recorded under its owner (`cli_key_rejected`). Upload-only keys may send `upload_diagnostics_report`, so the CLI reports what the server never saw: local validator refusals (with the validator's message), network errors, failed storage PUTs and gateway errors (checks in `scripts/lib/upload-failure-net.checks.mjs`).
- **Database load (timeouts):** the database runs on shared, burstable CPU, so heavy repeated work slows sign-in and uploads for everyone. The coverage snapshot is cached until `corpus_index_cases`, `corpus_index_batches` or `corpus_coverage_targets` change; the storage and index audit reads a small side table (`private.corpus_uploads_with_hashes`) instead of every upload's case-hash array, and a clean result under two minutes old stands; corpus-upload has no fallback that loads whole tables; API keys refresh `last_used_at` at most every 10 minutes (`_shared/key_usage.ts`); open tabs poll a change marker (`corpus_change_marker`) every 30–45 seconds, or 60–90 seconds for the leaderboard, and only while visible, instead of a realtime subscription to `corpus_uploads` (`upload_load_safety` migration; checks in `scripts/lib/db-load.checks.mjs` and `scripts/lib/load-safety.checks.mjs`). Requests through the API run with Supabase's `safeupdate` guard, so every DELETE or UPDATE in a function or trigger needs a WHERE clause (a bare DELETE in the cache trigger once made every CLI upload fail). A commit that fails with a rolled-back transient error (statement timeout, lock or serialization conflict) is run once more after 1.5 s (`rpcWithBusyRetry` in `upload_http.ts`), so a brief spike does not reach the contributor. When a commit still fails with a database error, `corpus-upload` says so (`atomic_commit_failed`, or `commit_busy` for a retryable one) instead of "outcome unknown".
- **Upload-only CLI keys for contributors:** every contributor can create up to 5 CLI keys for themselves on the **API & CLI** page (desktop sidebar; on phones, Profile → API & CLI access; link `#developer`). These keys can only upload R12 archives and coding-task packages through `corpus-upload`, send their own failure reports, and file and list their own CLI bug reports (`node craftly.mjs --report-bug --title "..."`, `--attach-last-error`, `--my-bugs`; at most 20 reports a day, shown under **Report a bug** on the API & CLI page); every other action, and corpus-api and corpus-cli, refuse them. Admin keys keep full access, and only admins can create them. The Training page has **My coding tasks**: upload task ZIPs from the browser and see each task's result, failing checks and how to fix them.
- **Verifiable coding tasks:** `craftly-task/1` packages (a repo snapshot, visible and hidden tests and a reference fix) are uploaded by any contributor (up to 300 a day) with `corpus-upload?action=task_upload` and stored in R2 under `tasks/`, which download links never serve. Once a task is accepted its hidden tests and fix move to a separate private bundle under `tasks-private/`, which nothing can link to; only the admin review reads it. Every 10 minutes `.github/workflows/task-validate.yml` claims queued packages with its GitHub OIDC token (no stored secret), validates each one offline in the `static-suite` sandbox and records the result (`?action=task_status`). `static-suite/task_convert.py` turns R12 `code.debug` cases into tier A packages. Admins review tasks that pass the checks under **Review → Coding tasks** (code, tests, hidden tests and fix side by side, a checklist, and approve / needs fix / reject with a note the contributor sees); nobody reviews their own upload. Contributors build tasks with [`public/Craftly-Task-Generator-Prompt.md`](public/Craftly-Task-Generator-Prompt.md), check them locally with `node craftly.mjs --task-check <dir|zip> [--make-patch <fixed-repo>]` and upload with `--task-upload` or the website. `craftly.mjs` is the whole CLI in one file, with the Python task check embedded: `npm run build` writes it to `dist/` (`scripts/build-cli.mjs`) and the website serves it at `/craftly.mjs`, so contributors need no clone; in a clone `node scripts/craftly-corpus.mjs` is the same program. Design: [`docs/decisions/0014-verifiable-coding-tasks.md`](docs/decisions/0014-verifiable-coding-tasks.md).
- **Search & Filter:** Instant search by archive filename, batch ID, or contributor, with status and dataset filters.

### 3a. Admin Case Review (human QA)

- **Admins only:** the **Review** page (sidebar, or Profile → Case review on phones) is hidden from contributors and every database call checks the admin role.
- **Blind queue:** cases are handed out per case and held for you for 45 minutes. The author, their tier and their self-reported verdict are hidden. You never get your own archive.
- **Rubric:** six 1–5 scores with a written meaning for every score, a verdict (Approve / Needs fix / Reject), defect tags, flagged passages (select text to flag it) and notes. Tags and notes are required unless approved.
- **Reliability:** about 1 in 10 cases gets a blind second review and about 1 in 10 tasks is a known-answer (gold) case. Disagreements go to the **Disputes** tab for a final decision. **Reviewer quality** shows agreement (Cohen's kappa), gold accuracy and review speed.
- **Keyboard review:** in the queue, `1`–`5` score the highlighted criterion and move to the next empty one, `↑`/`↓` (or `K`/`J`) pick another, `A` / `F` / `R` set Approve / Needs fix / Reject (Needs fix and Reject put the cursor in the notes), `N` opens the notes, `Esc` leaves them, `Ctrl`/`⌘` + `Enter` saves and opens the next case, `S` shows the skip reasons and `?` lists the keys. Plain keys do nothing while you type a note.
- **Weekly report:** every Sunday at 09:13 (Dhaka) admins get a push notification with the week's progress: cases reviewed and the week before, tiers set and the share of R12 data they cover, reviews still needed for every tier, coding tasks reviewed and waiting, and open disputes. Counts only, no names (`prompt-push?action=review_report`, cron `review-weekly-report`, `review_weekly_report` migration; set up with `SELECT public.schedule_review_weekly_report('https://<ref>.supabase.co/functions/v1/prompt-push')`).
- **Priority tab:** the order in which contributors get their tier. A tier needs 10 reviewed cases, and until then every unreviewed case of that contributor trains at the "new" weight. While any contributor with R12 data has fewer than 10 reviewed or claimed cases, the queue picks at random among the three with the most R12 archives and serves only their R12 archives. You never get your own uploads, so another admin must calibrate them. The tab shows each contributor's R12 count, share of the training data, progress and phase, without names (`review_priority` migration).
- **Contributors tab:** flagged archives, contributor scores, tiers and coverage; turn any review into a gold case.
- **Contributor feedback:** contributors see a **Review results** card on the Data Generation page with the final verdict, defects, notes and flagged passages for their reviewed cases (reviewers stay anonymous).
- Design: [`docs/decisions/0003-admin-case-review.md`](docs/decisions/0003-admin-case-review.md) and [`docs/decisions/0004-review-pipeline.md`](docs/decisions/0004-review-pipeline.md).

### 3b. Training Set (quality-filtered exports)

- **Admins only:** Case Review → **Training set**. Choose a minimum score for reviewed cases, archive formats, which contributor tiers' unreviewed cases to keep and their weights, and whether to drop flagged archives. The database previews the result live.
- **Copies stay out:** of a case and its copies (the same wording with other names or numbers) only one trains. The copies are listed with the reason `templated_copy`; nothing is deleted ([`docs/decisions/0067-training-drops-copies.md`](docs/decisions/0067-training-drops-copies.md)).
- **Freeze export:** saves the decision for every archive so a training run can be repeated exactly. Download the manifest from the website or page it with the CLI (`corpus-cli?action=training_manifest&export_id=…`).
- **Train:** `python static-suite/r12_sft_export.py zips/ --out-dir out/ --quality-manifest manifest.json` drops excluded cases and adds a `weight` to each row.
- **Older archives:** run `python static-suite/r12_legacy_backfill.py --input-dir zips/ --output-dir filled/` (fills missing metadata on copies; archives that already pass are copied unchanged; a lost drafting tool becomes `unrecorded-legacy-tool`, a missing mix tag `legacy_untagged`, and `rights_status` or a review is only written when you pass `--rights-status` / `--reviewer`; `--mark-unreviewed-legacy` marks cases nobody reviewed as `review.verdict = unreviewed_legacy` instead), then `python static-suite/r12_case_prune.py --input-dir filled/ --output-dir ready/` (drops only the cases that fail the validator), and export from `ready/`. The exporters validate in training mode: every per-case check stays, but the upload-time batch-composition rules (case-count range, skill and approach mix, batch tool-reasoning share) are skipped and the `unreviewed_legacy` marker is accepted; the upload gate still rejects it. Both tools write `provenance.json`, so the quality manifest still finds each copy by its original SHA-256. The stored archives are never changed.
- Design: [`docs/decisions/0005-training-selection.md`](docs/decisions/0005-training-selection.md).

### 3c. Creation Quality (coaching)

- **Admins:** Case Review → **Coaching** shows the defect rate by week, task and contributor, with a suggested prompt rule for each common defect, and lets admins feature human-approved cases scored 4.5+ as anonymous examples.
- **Contributors:** a notice above the upload area when review results need attention, **Focus areas** with how-to-fix advice in Review results, and an **Example cases** library filtered by task.
- Design: [`docs/decisions/0006-creation-quality.md`](docs/decisions/0006-creation-quality.md).

### 4. High-Contrast Dark-Mode Design
- Deep dark backgrounds (`#090d16`, `#0f172a`), emerald/cyan neon accents, crisp borders (`border-zinc-800`), and Lucide icons.
- Built-in Supabase SQL Schema Viewer modal for easy one-click database setup.

---

## 🚀 Quick Start

### 1. Prerequisites
- Node.js 26 LTS (CI runs Node 26; see `.nvmrc`)
- A Supabase project (Free or Pro tier)

### 2. Environment Variables
Create a `.env` file in the project root (copied from `.env.example`):

```bash
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=eyJhbGciOi...your-anon-key-here
```

### 3. Supabase Database & Storage Setup
Navigate to your **Supabase Dashboard > SQL Editor > New Query**, paste the contents of `supabase/schema.sql`, and click **Run**:

```sql
-- 1. Profiles Table & Auto-Creation Trigger
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT,
  full_name TEXT,
  role TEXT NOT NULL DEFAULT 'contributor' CHECK (role IN ('contributor', 'admin')),
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can read profiles"
  ON public.profiles FOR SELECT TO authenticated USING (true);

CREATE POLICY "Users can update own profile or admins can update any"
  ON public.profiles FOR UPDATE TO authenticated
  USING (
    auth.uid() = id 
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
  );

-- Trigger to create profile upon auth signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, role)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    COALESCE(NEW.raw_user_meta_data->>'role', 'contributor')
  )
  ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 2. Corpus Uploads Table & RLS
CREATE TABLE IF NOT EXISTS public.corpus_uploads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id UUID NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  original_filename TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/zip',
  dataset_name TEXT NOT NULL DEFAULT 'default-corpus',
  model_version TEXT NOT NULL DEFAULT 'v1.0',
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed', 'failed')),
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_corpus_uploads_uploaded_by ON public.corpus_uploads(uploaded_by);
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_created_at ON public.corpus_uploads(created_at DESC);

ALTER TABLE public.corpus_uploads ENABLE ROW LEVEL SECURITY;

-- Contributors see own uploads; Admins see all
CREATE POLICY "Contributors see own uploads and Admins see all"
  ON public.corpus_uploads FOR SELECT TO authenticated
  USING (
    uploaded_by = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
  );

CREATE POLICY "Contributors can insert their own uploads"
  ON public.corpus_uploads FOR INSERT TO authenticated
  WITH CHECK (uploaded_by = auth.uid());

-- 3. Storage Bucket Configuration (Private: 'corpus-archives')
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'corpus-archives',
  'corpus-archives',
  false,
  1073741824, -- 1 GB
  ARRAY['application/zip', 'application/x-zip-compressed', 'application/octet-stream', 'multipart/x-zip']
)
ON CONFLICT (id) DO UPDATE SET public = false;

-- Storage RLS: Strict Folder Isolation to auth.uid()
CREATE POLICY "Allow authenticated uploads to user folder"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'corpus-archives'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Allow user to read own archives or admin to read all"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'corpus-archives'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
    )
  );

-- corpus_uploads is not in the realtime publication: tabs poll
-- public.corpus_change_marker() instead (upload_load_safety migration).
```

### 4. Running Locally

```bash
# Start development server
npm run dev

# Build for production
npm run build

# Preview production build
npm run preview
```

### 5. Updating the generator prompt

Edit `public/Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md` (or the root copy) and push to
`main`. The `prompt-release` workflow syncs both copies and adds release notes to
`public/prompt-changelog.json`. To write the notes yourself, add this to the commit message:

```text
Prompt-Changelog:
- what changed
- what else changed
```

Contributors see the notes on the Data Generation page and get a phone/laptop notification
(Web Push, also when the site is closed). There is one switch for every push: **Turn on
notifications** at the top of the Notifications page (`NotificationsOptInCard`). Nobody picks
topics; the server picks the audience by role. Every device gets prompt updates, and an admin's
devices also get sign-ups waiting for approval, ops health alerts and the weekly review report.
Until a device answers, the bell in the sidebar and on the phone header shows a red dot.
Every push the server sends is also kept for each account in `public.user_notifications`
(`prompt-push/inbox.ts`, `notification_inbox` migration), so a notification that was ignored on the
phone still counts: the bell shows the unread number in red (`99+` at most), and opening the
Notifications page lists the items and marks them read, which clears the count. Checks in
`scripts/lib/notification-inbox.checks.mjs`. A fresh sign-in
or sign-up always opens Home (`workspace.controller.ts`); a reload keeps the page in the URL hash.
Checks in `scripts/lib/workspace-entry.checks.mjs`. Setup and design:
[`docs/decisions/0002-prompt-release-and-push.md`](docs/decisions/0002-prompt-release-and-push.md).

A tab left open for hours used to keep the old checks after a deploy, so uploads failed on rules
that had already changed. Every build now carries an id (`app-version.json`); an open tab checks it
every few minutes and when somebody comes back to it, and loads the new version by itself behind the
loading screen. Nobody has to click. It waits while an upload, a call, typed text, chosen files or an
open dialog would be lost (`src/features/appUpdate/`,
[`docs/decisions/0066-updates-load-by-themselves.md`](docs/decisions/0066-updates-load-by-themselves.md)).

Long exhibits (30 KB or more) are still refused at a 5x compression ratio, but the ratio is
measured with one byte per Bangla letter and layout whitespace folded. On raw UTF-8, genuine
Bangla prose measured 4.6 to 7.7x and failed; measured this way it is 2.3 to 3.9x, English pages
stay under 4.6x, and padded filler still measures 9 to 22x.

To run the whole stack (database, auth, storage, edge functions, website) on our own Mac minis
instead of Supabase Cloud, follow the self-hosting runbook:
[`docs/runbooks/self-host-mac-mini.md`](docs/runbooks/self-host-mac-mini.md).
The plan for the new M6 machine is in [`docs/runbooks/move-to-m6.md`](docs/runbooks/move-to-m6.md).

---

## 🔒 Security & Architecture Overview

```
                      +-----------------------------+
                      |      Craftly Workspace      |
                      |   (React / TypeScript)      |
                      +--------------+--------------+
                                     |
               +---------------------+---------------------+
               |                                           |
               v                                           v
    +----------------------+                   +----------------------+
    |    Supabase Auth     |                   |  Supabase Storage    |
    |  - Session cookies   |                   |  - Private bucket    |
    |  - JWT with uid      |                   |    'corpus-archives' |
    +----------+-----------+                   |  - Storage RLS:      |
               |                               |    folder == uid     |
               v                               +-----------+----------+
    +----------------------+                               |
    |   Postgres Tables    |                               |
    |  - public.profiles   |                               |
    |  - public.corpus_    | <-----------------------------+
    |    uploads           |        Storage Path:
    |  - Row Level Security|        ${user.id}/${Date.now()}_corpus.zip
    +----------------------+
```

1. **Storage RLS:** Contributor uploads can *only* write to `corpus-archives/<their-user-id>/...`. Attempting to write into another user's folder triggers immediate RLS rejection by Supabase Storage.
2. **Database RLS:** Non-admin contributors can only read records corresponding to their own `auth.uid()`; nobody inserts `corpus_uploads` rows directly: the website commits through the `submit_corpus_uploads_batch` function, which checks the owner, path, size and stored object (`upload_server_screen` migration). Admins have explicit query permissions over all records.
3. **Download Links:** Signed URLs have a strict 60-second TTL to avoid persistent or leaked public URLs.
4. **Passwords:** new passwords need at least 12 characters (`password_min_length` in the Supabase auth settings, `MIN_PASSWORD_LENGTH` in `src/lib/authHelpers.ts`); sign-up also checks the password against Have I Been Pwned from the browser, because the server-side check needs the Supabase Pro plan. Users are emailed when their password or a sign-in factor changes. Sign-in, sign-up and password-reset requests carry a Cloudflare Turnstile token (`src/features/auth/captcha.*`, `components/TurnstileWidget.tsx`); the site key is public and in `captcha.constants.ts` (override with `VITE_TURNSTILE_SITE_KEY`), and the secret is set only in Supabase (Authentication → Attack Protection → Captcha, provider Cloudflare Turnstile).
5. **CLI/API keys expire:** admin keys after 90 days, upload-only keys after a year. The database caps `expires_at` on every key, and the edge functions refuse a key once it has expired; the API & CLI page shows each key's expiry.
6. **Bulk-download alert:** every download link issued to a caller (website, `corpus-api`, `corpus-cli`, training manifests) and every coding-task package an admin opens is logged per account in `archive_access_log` (kept 90 days). The hourly ops watchdog pushes an alert naming the account when one account takes 200 or more in an hour. Admin and CEO accounts may download as many as they need and are not counted (`bulk_download_admins_exempt` migration); their downloads are still logged. A corpus-api archive lookup is retried twice on a database error (`_shared/db_retry.ts`), so one busy moment does not fail a bulk download.
7. **Two-step sign-in for everyone:** every member sets up an authenticator app once and enters its code at each new sign-in; a verified browser is not asked again until sign-out. A passkey (fingerprint, face or screen lock) or a one-time recovery code works instead of the app code; members get ten recovery codes at setup and manage both under Account Profile (`account-verify`, [decision 0020](docs/decisions/0020-passkeys-and-recovery-codes.md)). Someone who has lost all of them uses **Start account recovery**: an emailed code, a wait of 24 hours (72 for admins) in which the owner is warned and can stop it, a second emailed code, then a new setup ([decision 0021](docs/decisions/0021-account-recovery.md)). It needs custom SMTP. The code is sent as soon as the sixth digit is in. Admin powers (every admin policy and function, admin actions in `corpus-upload`, creating admin keys) need a session verified with an authenticator-app code (`aal2`). `corpus-upload` refuses the website session of anyone who has an authenticator but has not entered the code. For contributors the setup itself is required by the website, not yet by the database policies. CLI keys need no code. A password reset asks for the code first, because Supabase refuses a new password without it. If a member loses their authenticator, the project owner deletes the factor in the Supabase dashboard (Authentication → Users → the user → MFA factors) and the member sets up a new one at the next sign-in.
8. **Server screen of website uploads:** the browser screens every archive, and the server checks again: every minute the cron job `upload-server-screen` calls `corpus-upload?action=screen_uploads` (cron secret), which downloads up to five uploads the server has not screened, runs the same r12.1-zip/1 screen as the direct API upload, compares the stored SHA-256 and writes the result to `corpus_upload_screens` (admins only; nothing is written to `corpus_uploads`). A rejection is reported in the upload diagnostics as `server_screen_rejected` and does not yet change the upload (`supabase/functions/corpus-upload/server_screen.ts`). A refused archive is held at once: its status becomes `failed`, so it leaves training, listings, downloads and counts, and its contributor is told why; an unchecked archive does not train ([decision 0023](docs/decisions/0023-hold-rejected-uploads.md)).
9. **Zip bombs:** the edge ZIP reader inflates each member only up to the size its header declares and refuses it as soon as it expands further, so a small archive cannot exhaust the function's memory.
10. **Security headers:** `vercel.json` sends `frame-ancestors 'none'` and `X-Frame-Options: DENY` (no other site can frame the app), `nosniff`, a referrer policy and a permissions policy on every page. Checks for items 2 and 8–10 are in `scripts/lib/security-audit.checks.mjs`.
11. **New sign-ups need admin approval:** the form calls `account-signup`, which sends no email, so sign-up works at any number at once, once per mailbox ([decision 0022](docs/decisions/0022-signup-without-email.md)); admins can approve many together, and a separate "email verified" mark shows who has proven the address. a self-service sign-up is held at the auth level (`auth.users.banned_until` set far in the future by the `on_auth_user_hold_signup` trigger), so Supabase Auth gives it no session and it can reach nothing; it also gets no profile, so it appears in no member list. Admins approve or reject it on People → **New** (`src/features/signups/`; `list_signup_requests` / `decide_signup_request`); approval lifts the hold, confirms the email and creates the contributor profile. With the first request, and every minute after it, the cron job's call `signup-approval-notice` makes `prompt-push` (`action=signup_notice`) tell admin devices how many new sign-ups are waiting, without names. Accounts an admin creates already confirmed in the Supabase dashboard are not held. SQL in the `signup_approval` migration; checks in `scripts/lib/signup-approval.checks.mjs`.
12. **Encryption:** traffic uses TLS 1.3 with the post-quantum key exchange X25519MLKEM768 where the browser supports it, checked daily by `scripts/pq-check.mjs`; files and backups are AES-256. Chat is end-to-end encrypted with post-quantum keys (ML-KEM-768 with X25519): only the people in a chat can read it, not the server, admins or CEOs; photos, files, voice messages and calls are locked the same way ([decisions 0024](docs/decisions/0024-encryption.md), [0035](docs/decisions/0035-chat.md) and [0036](docs/decisions/0036-encrypted-chat.md)).
13. **Positions carry the powers:** everyone joins as a Member. Only the Chairman and the CEOs (second sign-in step needed) place, move and dismiss people on the People page, never themselves; nobody can write a title, role or CEO flag through the API. A position can be held as an intern, and somebody permanent can be an intern in one more next to it ([decision 0034](docs/decisions/0034-interns.md)). A dismissal ends the sessions, blocks sign-in and stops the API keys; it deletes no work ([decision 0025](docs/decisions/0025-company-structure.md)). Whoever removes a person chooses whether the same email may apply again or never ([decision 0033](docs/decisions/0033-two-ways-to-remove.md)).
14. **Code of Conduct:** once a CEO publishes a text, every member signs it once, with a full name and a drawn signature, before the workspace opens. No identity document is collected. Signatures sit in a private bucket; a CEO can read one for five minutes after opening the record, and each opening is written to `identity_access_log`.
15. **Connected apps (Claude, ChatGPT and any other assistant):** a member may let an assistant work in the workspace under their name (`https://workspace.craftlyrobot.com/mcp`, [decision 0086](docs/decisions/0086-assistants-connect-to-the-workspace.md)). They choose what it may do on our own page after a fresh code; a website we do not know gets a red warning, an extra tick and never the team, connections end by themselves after 30 or 90 days, and Account Profile shows and ends them. Chats, meetings, files and keys are not reachable. Switching it off: [runbook](docs/runbooks/connected-apps.md).
