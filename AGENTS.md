# AGENTS.md — AI contributor instructions

Canonical rules for **every AI coding agent** in this repository.
Mirrored in `CLAUDE.md`, `GEMINI.md`, `.github/copilot-instructions.md`,
`.cursor/rules/project.mdc`, and `.windsurfrules`. This file wins on conflict.

> These rules are **not suggestions**. An agent that cannot pass the compliance
> gate below may not write feature code. It must fix the gate first, or keep
> telling the contributor it is blocked.

---

## 0. COMPLIANCE GATE — run before EVERY task, in EVERY session

Your **first action** on any request is to run this audit and print the result.
Do not write feature code before it passes.

```bash
node -v
npm outdated
node -e "const p=require('./package.json'); console.log('tailwind:', p.devDependencies.tailwindcss, 'typescript:', p.devDependencies.typescript)"
grep -n "5\.9\.3\|~5\.9\.3\|7\.0\.2" docs/decisions/0001-lint-tooling.md
find src -type f \( -name '*.ts' -o -name '*.tsx' \) -print0 | xargs -0 wc -l | awk '$1 > 400 && $2 != "total" {print}'
```

Print exactly this block before doing anything else:

```text
COMPLIANCE CHECK
- Toolchain:     PASS / FAIL
- Documentation: PASS / FAIL
- File size:     PASS / FAIL (N files over 400 lines)
- Required actions: <list, or "none">
```

### Pass criteria

| Check | PASS when |
| --- | --- |
| **Toolchain** | Node **LTS 26.x**, Tailwind **4.x** via `@tailwindcss/vite`, TypeScript **7.x**, Vite **8.x**, React **19.x**, and `npm outdated` is **empty** |
| **Documentation** | Every factual claim in `docs/decisions/*.md`, `README`, and `AGENTS.md` matches the repo (versions, paths, commands, file sizes) |
| **File size** | **No** source file exceeds **400 lines** |

### If ANY check fails

1. **STOP.** Do not start the requested feature or bug fix.
2. Show the failing check to the contributor in plain language.
3. **Fix it yourself**, in a small isolated commit on `main`:
   - toolchain → upgrade deps, lockfile, config, build fixes;
   - documentation → correct the stale claim;
   - file size → split the oversized file.
4. Verify everything (section 4), then continue with the original task.
5. **Never ask the maintainer to do the fix.** You do it.

### Recurring reminder rule — mandatory

If the contributor says *"later," "not now," "skip it," "we don't do that,"* or
simply moves on, the gate is **still FAIL**. At the start of **every** subsequent
task/session you must:

- print the COMPLIANCE CHECK block again,
- state which check is still failing,
- state that feature work is blocked until it is fixed,
- offer to apply the compliance fix commit first.

A previous refusal is **not** permission to stop mentioning it. Do not silently
continue. Do not bury it in a footnote.

### When the requested work *is* the fix

If the contributor explicitly asks for a feature while the gate is red, the
compliance fix is not optional and must be part of the same effort (its own
commit first). Do not mix it into the feature commit.

### Toolchain exception

`typescript-eslint` does not support TypeScript 7 yet. **Do not downgrade
TypeScript** and **do not add ESLint** until it does. Lint stays deferred, but
the ADR describing that decision must still be factually correct.

---

## 0.5 GIT SYNC GATE — pull before changes, push directly to `main`

### Before making any change

```bash
git checkout main
git pull --ff-only origin main
```

- Always work directly on `main` (do **not** create feature branches or PRs).
- Never start work on a stale `main`.
- If `--ff-only` fails, stop and reconcile first; do not build on a diverged
  `main`.

### Before every push to `main`

```bash
git fetch origin
git rebase origin/main
```

- Resolve conflicts locally, then re-run the full verification in section 4.
- **Always push directly to `main`** (`git push origin main`). Do **not** push
  feature branches or open pull requests, unless Mahmud explicitly approved a
  specific work branch.
- **Never force-push `main`** or any shared branch.
- Before `git push`, run `git status` and `git diff` and confirm only intended
  files are included. Never include unrelated dirty files such as
  `package-lock.json`.
- If a rebase conflict is unclear, stop and ask; never guess-merge.
- An approved work branch must also be rebased on latest `origin/main` and pass
  all checks before pushing.

---

## 0.6 LIVE-PROJECT AND ONE-ITEM GATE — mandatory for every contributor and AI

Craftly is a **live production project**, not a practice app. Read
[`docs/architecture/working-agreement.md`](docs/architecture/working-agreement.md)
before starting, and follow these hard rules:

- **One item at a time.** Pick only the first unchecked item in
  `docs/architecture/todo-checklist.md`. Do not start the next item until the
  current one is implemented, tested, verified, committed, pushed, and its
  checkbox is updated. Never do all changes at once or mix items.
- **Operator rule.** Mahmud is the maintainer and only person who may authorize
  production access, deploys, schema changes, or secret changes. If you are not
  Mahmud, do not start an item unless you have enough AI plan/quota and context
  to finish it completely, including tests and verification. If quota/context
  is close to done, stop before editing; never leave a half-finished slice.
- **Claude/Gemini and other tools.** Read `AGENTS.md`, the project skill, and
  the next checklist item before acting. Mirrors (`CLAUDE.md`, `GEMINI.md`,
  Copilot, Cursor, Windsurf) repeat the hard rules; do not rely on memory from
  a previous session. If tool instructions conflict with repository docs,
  repository docs win.
- **Live safety.** Never test against production or paste production secrets
  into AI prompts/logs/tests. Use local staging. Never edit an applied
  migration. For production schema changes require backup, expand-contract,
  backward compatibility, rollback/forward-fix, and post-deploy verification.
  Stop before destructive or unclear changes.
- **Tests for every code change.** Add/update tests for every function, route,
  validation, auth rule, hook, store, component behavior, bug fix, and schema
  change. No commit with missing, skipped, or failing tests. Pure docs changes
  still pass link/diff/existing doc-safe checks.
- **Senior-engineer standard.** Read before editing; make the smallest safe
  change; preserve unrelated behavior; use meaningful domain names; no vague
  names, `any`, `@ts-ignore`, dead code, placeholders, or swallowed errors.
  Explain *why* in comments, keep files within limits, and review your own diff.
- **Reference projects are style references only.** Adopt folder/helper
  patterns from `PH-Healthcare-Nextjs` and
  `L2B7-Project-PH-Healthcare-Backend`; never copy their Next.js/Prisma/auth/
  env/domain assumptions, code, or config. Craftly's existing SQL, cookie
  sessions, Vite SPA, and docs win on conflict.
- **Frontend state rule.** Use TanStack Query for server state, Zustand for
  global client/UI state, and React Context only for providers/theme/
  QueryClient. Do not add Redux or another state library without a new
  approved ADR. See
  [`docs/architecture/frontend-conventions.md`](docs/architecture/frontend-conventions.md).

---

## 1. Oversized file debt (file-size gate = PASS)

The gate command is authoritative. Currently **0 files** exceed 400 lines.

Keep every new and existing file within the 400-line hard limit (`<= 300`
lines target). Split before any file exceeds 400 lines, and re-run the gate
command after structural changes.

---

## 2. Architecture — strict layers: user → frontend/CLI → backend → database

**Target architecture; code migration has not started.** The app still lives
under `src/`, `supabase/`, `static-suite/`, and `scripts/`, and the browser
still uses Supabase. Every contributor must follow the target boundaries below
and move touched slices toward them.

Read before coding:

- [`docs/architecture/README.md`](docs/architecture/README.md)
- [`docs/architecture/layers.md`](docs/architecture/layers.md)
- [`docs/architecture/migration-roadmap.md`](docs/architecture/migration-roadmap.md)
- [`docs/architecture/domain-mapping.md`](docs/architecture/domain-mapping.md)
- [`docs/architecture/working-agreement.md`](docs/architecture/working-agreement.md)
- [`docs/architecture/backend-conventions.md`](docs/architecture/backend-conventions.md)
- [`docs/architecture/frontend-conventions.md`](docs/architecture/frontend-conventions.md)
- [`docs/architecture/todo-checklist.md`](docs/architecture/todo-checklist.md)
- [`docs/decisions/0056-backed-by-api.md`](docs/decisions/0056-backed-by-api.md)
- Project skill: `.opencode/skills/craftly-architecture/SKILL.md`

### Target top-level layout

```text
frontend/     React UI only; no DB/Supabase credentials
backend/      Express 5 + TypeScript API; owns auth, rules, validation, jobs
database/     SQL migrations, schema, local staging
cli/          Craftly CLI; HTTP client of the backend only
contracts/    shared API DTO types + Zod schemas
tools/        Python static-suite + verification/maintenance scripts
```

### Non-negotiable boundaries

- **Every request goes through the backend API.** Frontend and CLI never talk
  to PostgreSQL/Supabase/PostgREST/Storage/Auth/Realtime directly.
- Frontend MUST NOT import `@supabase/supabase-js`, read `VITE_SUPABASE_*`, or
  contain `.from(`, `.rpc(`, `.auth`, `.storage`, `.channel(`, or
  `/functions/v1/*` calls.
- Only the backend reads DB/storage/auth secrets, through
  `backend/src/app/config` + `backend/src/app/lib`. Never expose them to
  frontend/CLI or public env.
- Backend mirrors the reference backend structure:
  `src/server.ts`, `src/app.ts`, `src/app/config/index.ts`, `lib/`,
  `middleware/` (`checkAuth`, `validateRequest`, error handlers), `utils/`
  (`AppError`, `catchAsync`, `sendResponse`, `jwt`), and
  `module/<domain>/{route,controller,service,interface,validation}.ts`.
- Frontend mirrors the reference frontend structure: `src/api/*.api.ts`,
  `src/hooks/`, `src/components/{auth,dashboard,form,layout,modules,ui}/`,
  `src/providers/`, `src/routes/`, `src/types/`, `src/validation/`,
  `src/utils/`, `src/lib/`, `src/app/`.
- Controllers/routes contain no SQL/business logic; services own business rules
  and authorization; Zod validates requests; responses use the standard
  `{ success, statusCode, message, data, meta? }` envelope.
- **Write boilerplate once, not per module.** Use `catchAsync` for async
  controllers/services (no repeated `try/catch`; only `try/finally` cleanup or
  real provider-fallback boundaries), `AppError` + one `globalErrorHandler`,
  `sendResponse`, `validateRequest` + Zod from `contracts/`, `pickFields` for
  writes, `withTransaction`, and shared authz/storage/audit/retry/logger
  helpers. Direct `process.env` reads belong only in backend config; no
  `console.log` in app code.
- **Every list/search/filter/sort/pagination endpoint uses the shared
  `queryBuilder`** (`buildListQuery`) with a per-domain whitelist: parameterized
  SQL placeholders only, no hand-built `WHERE`/`ORDER BY`/`LIMIT`, escaped
  search wildcards, stable sort tie-breaker (`id`), max page limit, count/meta
  helper, and tests for operators/invalid fields/injection-shaped input.
- **Schema is split, never one hand-edited SQL file.** After the database split,
  schema objects live by domain under `database/schema/*.sql` (numeric order,
  <=400 lines per fragment); `database/schema.sql` is generated from them by
  `tools/scripts/build-schema.mjs` and never edited by hand. One logical change
  = edit owning fragment + one timestamped migration + regenerate
  `schema.sql`; CI verifies generated output matches, schema applies to an
  empty DB, migrations replay to the same object set, and newest migration
  applies twice.
- Browser E2E crypto, WebRTC media, Turnstile, push registration, and
  backend-issued short-lived pre-signed storage URLs are the only non-API
  browser connections. Signaling, metadata, and storage authorization go
  through the backend.
- **Migration rule:** do not add new direct DB/Supabase calls or new
  `supabase/functions/*` endpoints. When touching an unmigrated domain, add the
  backend module endpoint + frontend `api`/hook (and CLI call if needed), remove
  the old direct path, and update docs in the same change. One slice per commit.
- Follow `.opencode/skills/craftly-architecture/SKILL.md`,
  `docs/architecture/backend-conventions.md`, and execute the matching unchecked
  items in `docs/architecture/todo-checklist.md` in order.

### Current pre-migration vertical modules (temporary, migrate on touch)

Until the folder split and domain slices run, existing code lives in
`src/features/<module>/` with `<module>.service.ts`, `<module>.controller.ts`,
`<module>.model.ts`, `<module>.constants.ts`, `<module>.types.ts`,
`components/`, and `index.ts`. This structure is **legacy** and being replaced
by `backend/src/app/module/<domain>/` + frontend `api`/`hooks`/`components/
modules`. Do not add new `.from`/`.rpc`/`.storage`/`.auth` direct access to it.

- Each current module owns its service, controller, model, constants, types,
  and views; other modules import only from `<module>/index.ts`.
- Shared code only in `src/lib/`, `src/components/`, `src/context/`,
  `src/types/`.
- `src/App.tsx` is wiring only; no data fetching in view components.
- Never append to a file over 400 lines; move code into its module.
- Python (`static-suite/`) mirrors the same rules; do not duplicate screening
  rules between Python and TypeScript.

```text
src/features/<module>/
  <module>.service.ts      # legacy data access; no React
  <module>.controller.ts   # state, actions, orchestration (hooks)
  <module>.model.ts        # domain entities + pure business rules
  <module>.constants.ts    # module constants / config
  <module>.types.ts        # module types
  components/              # module-specific view components
  <module>.view.tsx        # module entry view (optional)
  index.ts                 # public API — the only thing other modules import
```

- Every legacy module owns its **service, controller, model, constants, types,
  and views**. Do not scatter pieces across the repo.
- **Service** was the only layer that talked to Supabase / HTTP / storage /
  files. **New data access must not be added here**; it belongs behind the
  target backend API.
- **Controller** exposes hooks and actions to the view; no direct data access.
- **Model** holds pure logic and is unit-testable without React.
- **No JSX** in service/model; **no data fetching** in view components.
- Other modules import only from `<module>/index.ts`; no circular dependencies.
- Shared code only in `src/lib/`, `src/components/`, `src/context/`,
  `src/types/`; anything used by one module lives in that module.
- **One file = one responsibility.** `src/App.tsx` is wiring only — no
  business logic. Migrate existing horizontal code into its module as you
  touch it; never leave a parallel structure behind.
- Python (`static-suite/`) mirrors the same rules. Do not duplicate screening
  rules between Python and TypeScript; one source of truth.

### Hard limits (enforced by the gate)

| Size | Rule |
| --- | --- |
| ≤ 300 lines | target |
| 300–400 lines | allowed, but prefer extracting |
| **> 400 lines** | **gate FAIL — split before adding any code** |

---

## 3. Current modules — how to split before the layer migration

This applies only while code is still under `src/features/`. It keeps legacy
files tidy; it does **not** replace the target layered architecture or allow
new direct Supabase/database calls. Features with data must add a backend
module endpoint + frontend `api`/hook as described in
`docs/architecture/migration-roadmap.md`.

Split by **domain**, then separate the module's internal MVC layers:

1. Create or reuse `src/features/<module>/`.
2. Move data access → `<module>.service.ts`.
3. Move state/effects/actions → `<module>.controller.ts` (hooks).
4. Move pure rules/entities → `<module>.model.ts`.
5. Move constants/types → `<module>.constants.ts` / `<module>.types.ts`.
6. Move JSX → `components/` or `<module>.view.tsx`.
7. Expose only what other modules need via `index.ts`.
8. Keep tests next to the module (`<module>.test.ts` or `__tests__/`).

- One commit = one meaningful extraction. It must build, typecheck, and pass
  all checks before the next extraction.
- Never leave a parallel copy behind after moving code.
- Update the known-debt list in this file and the mirrors when a file drops
  under 400 lines.

### Suggested module targets

| Current file | Module |
| --- | --- |
| `UploadsTable.tsx` | `src/features/uploads/` — `uploads.service.ts`, `uploads.controller.ts`, `uploads.model.ts`, `uploads.constants.ts`, `uploads.types.ts`, `components/UploadsTable.tsx`, `components/UploadsRow.tsx`, `components/UploadsFilters.tsx`, `components/UploadsToolbar.tsx` |
| `UploadZone.tsx` | `src/features/uploads/` — `components/UploadZone/` with `UploadZone.tsx`, `UploadDropArea.tsx`, `UploadProgress.tsx`, controller `useUploadQueue.ts` |
| `WorkspaceSections.tsx` | `src/features/workspace/` — `workspace.service.ts`, `workspace.controller.ts`, `workspace.model.ts`, `workspace.constants.ts`, `workspace.types.ts`, `sections/<Section>.tsx` |
| `AuthContext.tsx`, `AuthScreen.tsx` | `src/features/auth/` — `auth.service.ts`, `auth.controller.ts`, `auth.model.ts`, `auth.constants.ts`, `auth.types.ts`, `components/` |
| `r12Validator.ts`, R12 logic | `src/features/r12/` — `r12.service.ts`, `r12.controller.ts`, `r12.model.ts`, `r12.constants.ts`, `r12.types.ts` |

---

## 4. Verify before every push to `main`

```bash
npm run typecheck
npm run build
npm run test:gate
npm run test:sync
(cd static-suite && python -m unittest discover -v)
```

- Small, single-purpose commits on `main` only; one checklist item per change.
- Never mix behavior changes with refactors or formatting.
- **Every code change needs tests** (unit/integration/route/query-builder/auth/
  transaction/hook/store/component/regression/schema as applicable); no missing,
  skipped, or failing tests. Pure docs changes still pass link/diff checks and
  any existing docs-safe checks.
- CI must be green: `typecheck`, `build`, `gate`, `python`, `sync`, `schema`.

---

## 5. Documentation is part of the change

- When you change a dependency, command, path, or structure, update the docs in
  the **same commit**: `README`, `docs/decisions/*`, and this file if affected.
- Architecture changes also update `docs/architecture/*`, the project skill
  `.opencode/skills/craftly-architecture/SKILL.md`, and all mirrors in the same
  commit.
- Stale docs are a gate failure, not a follow-up.
- If you discover drift, fix it immediately (small commit) and note it.

---

## 6. Safety rules

- Never commit secrets or `.env*` files (`.env.local`, keys, tokens).
- Never commit `.local/` (local-only UI preview tooling) or `dist/`.
- Do not use `git commit --no-verify`.
- Do not mass-format unrelated files.
- Keep `supabase/migrations/` and `supabase/schema.sql` in sync while legacy;
  after the database split keep `database/schema/*.sql`, generated
  `database/schema.sql`, and `database/migrations/` in sync; no third source of
  truth. Never hand-edit generated `schema.sql`; one logical DB change = one
  migration + owning fragment + regenerated schema.
- Prefer generated Supabase types over hand-written row types.

---

## 7. Project map

- `docs/architecture/` — target layered architecture and migration plan
  (`README.md`, `layers.md`, `migration-roadmap.md`, `domain-mapping.md`,
  `contributor-guide.md`, `working-agreement.md`, `backend-conventions.md`,
  `frontend-conventions.md`, `todo-checklist.md`)
- `.opencode/skills/craftly-architecture/SKILL.md` — project skill loaded by AI
  contributors for this repository's architecture rules
- `docs/decisions/0056-backed-by-api.md` — ADR: every request goes through the
  backend API
- **Target (not yet implemented):** `frontend/`, `backend/`, `database/`,
  `cli/`, `contracts/`, `tools/` — see `docs/architecture/README.md`
- `src/features/<module>/` — current (legacy) vertical modules each owns `service`, `controller`,
  `model`, `constants`, `types`, `components`, and `index.ts`
- `src/features/<module>/index.ts` — the module's public API
- `src/components/` — shared UI primitives only
- `src/lib/` — cross-module utilities only
- `src/context/` — app-wide providers only
- `src/types/` — global shared types only
- `scripts/` — Node verification/maintenance scripts
- `static-suite/` — Python reference suite
- `supabase/` — schema, migrations, edge functions (incl. `prompt-push` Web Push)
- `src/features/review/` — blind admin case review (claims, double review, gold, disputes) contributor feedback, and creation-quality coaching (defect trends, exemplars, focus areas), keyboard shortcuts for the review form (`reviewShortcuts.*`, `components/ReviewShortcutHelp.tsx`; checks in `scripts/lib/review-shortcuts.checks.mjs`), and the **Priority** tab (`reviewPriority.*`, `components/ReviewPriorityPanel.tsx`: calibrate every contributor tier first, top R12 contributors first, no names); SQL in the `case_reviews`, `review_pipeline`, `review_feedback`, `creation_quality` and `review_priority` migrations; checks in `scripts/lib/review-priority.checks.mjs`
- `src/features/tasks/` — admin **Coding tasks** tab of the Review page (`components/admin/`, `tasksAdmin.*`: totals, filters, per-contributor counts, package viewer with code, visible and hidden tests and the fix, a six-question checklist and verdict); "My coding tasks" card on the Training page: every signed-in user uploads craftly-task/1 ZIPs with the website session (`task_upload`) and sees their own tasks (`task_mine`) with failing checks, plain-language fix hints and the reviewer's verdict and note (one hint per validator check id, read from `static-suite/task_check_hints.json`); contributors make their upload-only CLI keys on the API & CLI page (`src/features/cli/components/keys/CliKeysPanel.tsx`)
- `src/features/cli/` — CLI and API keys on their own **API & CLI** page (section `developer` in `src/lib/workspaceNav.ts`; desktop sidebar, and Profile → API & CLI access on phones): `CliAccessSection` frames `src/components/CliAccessCard.tsx`, which shows the same two parts to everyone: `keys/CliKeysPanel.tsx` (create, copy, revoke, delete; admins also pick admin or upload-only access and see every key with its owner) and `CliGuideTabs.tsx` (commands in tabs, built by `buildAdminTabs` / `buildContributorTabs` in `cli.constants.ts`); the Training page no longer shows keys
- `src/features/training/` — admin training-set policy, live preview and frozen exports; SQL in the `training_selection` migration, CLI in `supabase/functions/corpus-cli/training.ts`; of a case and its copies only one trains (`private.case_copies`, `training_drops_copies` migration, `docs/decisions/0067`; SQL checks in `scripts/local-staging/training-copies.sql`); an archive in `private.training_held_archives` stays out as a whole until `released_at` is set (`docs/decisions/0085`; SQL checks in `scripts/local-staging/training-held.sql`)
- `supabase/functions/corpus-upload/index.ts` — request router of the upload function; action handlers in `*_route.ts`/`*_routes.ts` (one `RouteContext` from `route_context.ts`); the direct API ZIP upload in three stages, `api_zip_body.ts` (read), `api_zip_screen.ts` (gates and screening) and `api_zip_publish.ts` (commit and publish); shared response helpers in `upload_http.ts`, caller auth in `caller_auth.ts`, storage/index audit in `storage_inventory.ts` and `index_reconcile_slice.ts`, contributor and leaderboard summaries in `contributors_summary.ts`, Supabase adapters in `status_adapters.ts`, `storage_adapters.ts` and `cli_keys_adapter.ts`; static checks read them together via `scripts/lib/edge-sources.mjs`
- `supabase/functions/corpus-upload/staged_recovery*.ts` — recovers browser uploads whose database commit failed after the ZIP was stored; SQL (case-hash lookup table, recovery log, cron) in the `durable_upload_intake` migration; owner cleanup of staging objects in `staging_cleanup`; compact case-hash key, warm-index cron and batch hash sync in `fast_intake_lookups` and `fast_batch_insert`; the write-only `corpus_index_keys` table is emptied in `retire_case_keys`; legacy case hashes are copied into the intake index in `legacy_case_hashes_backfill`, and `view_json`, `novelty_signals` and role targets are retired in `retire_legacy_projections` (ADR 0013; permanent copy under `db-backups/archive/` in R2)
- `supabase/functions/_shared/r2_*.ts`, `archive_storage.ts` — Cloudflare R2 client (SigV4) and the provider-aware archive reader; `corpus-upload/r2_offload.ts` moves finalized archives to R2 and, on scheduled runs (every minute, up to 500 archives a minute old, 40 s budget), removes unreferenced `.staged_commit_` objects older than a day (their names end in the part number, not `.zip`) and runs `storage_sweep.ts` (`corpus-staging` objects older than an hour go to R2 under `staging-archive/`, then leave Supabase; stale signed CLI `pending/` objects go after a day), `archive_links_handler.ts` serves download links; SQL (`storage_provider`, `corpus_r2_objects`, offload RPCs, cron) in the `r2_archive_store` migration
- `src/features/auth/captcha.*`, `components/TurnstileWidget.tsx` — Cloudflare Turnstile on sign-in, sign-up and password reset (the token goes to Supabase Auth, which checks it with the secret set in the dashboard); checks in `scripts/lib/security.checks.mjs`
- `src/features/mfa/` — two-step sign-in (authenticator app, TOTP): for every member: `App.tsx` asks for the code when a session needs it and makes anyone without an authenticator set one up (`useMfaGate`, `MfaGateScreen`, `MfaRetry` when the state cannot be read; `MfaCodeInput` draws six boxes over one field and `useCodeEntry` sends the code at the sixth digit; `MfaManualKey` shows the key with a Copy button and the steps for adding it by hand, from `mfa.constants.ts`); admin powers need an `aal2` session in `private.is_current_user_admin()` (`admin_requires_mfa` migration) and in `corpus-upload/caller_auth.ts` (`_shared/session_aal.ts`)
- `supabase/functions/account-verify/` — passkeys and recovery codes as a second sign-in step (`member_verification` migration, `docs/decisions/0020`): checks them, then enters the code of an authenticator the server holds (`server_factor.ts`, "Craftly server", hidden in the website) so Supabase Auth issues the `aal2` session; only `passkey_login*`, `recovery_login` and `account_recovery*` accept a password-only session. Website side: `src/features/mfa/verification.service.ts`, `MfaChallenge`, `MfaRecoveryLogin`, `MfaFinish`, `VerificationMethodsCard`. Account recovery (`account_recovery.ts`, `account_recovery` migration, `docs/decisions/0021`): the rules and waiting times are in the SQL functions `start_account_recovery` / `finish_account_recovery`; screens `MfaAccountRecovery`, `AccountRecoveryNotice`
- Every CLI/API key expires: admin keys after 90 days, upload-only keys after 365 (trigger in the `cli_key_expiry` migration); the six corpus list functions are closed to signed-out callers (`revoke_anon_corpus_functions`); every download link an edge function issues to a caller (and every coding-task package an admin opens) is logged in `archive_access_log` through `archiveStorage(admin, audit)` / `recordArchiveAccess` in `_shared/archive_storage.ts`, and the watchdog check `bulk_downloads` alerts at 200 links per account per hour (`bulk_download_alert` migration), not counting admin and CEO accounts (`bulk_download_admins_exempt`); corpus-api retries its archive lookup through `_shared/db_retry.ts`; checks in `scripts/lib/security.checks.mjs`
- `src/features/uploads/uploadDiagnostics.model.ts` — failed-upload reports: one code per failure from its first reason, `kind` content (rule rejection) or system; the browser (`uploadDedupe.model.ts`, carried through `uploadQueuePrep.model.ts`) and corpus-upload (`api_zip_screen.ts`, `cli_routes.ts`, `index.ts`) set it; a statement trigger on `corpus_uploads` resolves a contributor's open rule rejections once they upload successfully (`upload_diagnostics_autoresolve` migration), and cron `diagnostics-autoresolve-sweep` (`private.sweep_content_diagnostics`) applies the same rule every 10 minutes (`upload_diagnostics_autoresolve_sweep`); a trigger marks a web preflight report whose message is a validator message as `content` (`diagnostics_rule_kind`); `corpus-upload/upload_failure_net.ts` records every upload error response no route recorded (header `x-craftly-diagnostic: recorded`) and refused CLI keys under their owner, and the CLI (`scripts/lib/cli-upload.mjs`, `cli-tasks.mjs`) reports only failures without that header, including a missing file; the bundled `craftly.mjs` has no local validator, so for direct uploads it leaves the check to the server; checks in `scripts/lib/upload-diagnostics.checks.mjs` and `upload-failure-net.checks.mjs`
- `hold_rejected_upload` (called by `server_screen.ts`) sets a refused archive to `failed`; training skips unchecked ones (`docs/decisions/0023`). Encryption: `docs/decisions/0024`, `scripts/pq-check.mjs`
- `src/features/people/`, `src/features/conduct/` — company structure and Code of Conduct (`docs/decisions/0025`; migrations `code_of_conduct`, `company_structure`). Positions live in `org_positions`, who holds them in `org_members`; `profiles.position_title`, `role`, `is_ceo` and `department` follow from `set_member_position` and cannot be written through the API (`private.guard_profile_structure`). Chat units come from `private.org_unit_keys`, read by `my_chat_units` and `private.can_use_chat_unit`; the website only names them (`mapChatUnits`). Special units (`org_positions.unit`, `special_units` migration, `docs/decisions/0028`): Security inside Operations, a second one outside every department, each with a room per side. The second is seen only by the Chairman, the CEOs and itself (`docs/decisions/0048`, migration `special_unit_seen_by`): a new function that returns positions to members must ask `private.sees_special_unit`, or use `profiles.position_title`. Checks in `scripts/lib/special-unit.checks.mjs`. A plain Member (`plain_member` migration) and a member still waiting share the title "Member"; `my_position` tells them apart. Interns (`interns` migration, `docs/decisions/0034`): `org_members.intern`, or `side_position_key` next to a permanent position; read who sits where from `private.org_seats`, not from `position_key` alone. Chiefs and heads of department approve work and leave of their unit through `private.leads_member` (`chief_approvals` migration). Identity files: bucket `member-identity`, opened only through `open_member_identity`, which logs it. Checks in `scripts/lib/company-structure.checks.mjs`
- Work section (`docs/decisions/0029`, migration `work_section`): `src/features/workspace/sections/Work*.tsx` over `useWorkSectionController`. A member's days come from `my_upload_days`, never from the upload rows on the page. Lists change through `ListChange` (a function on the newest list). Requests go to `private.org_approvers`; an empty list must not become NULL, which means everybody. What may be attached is `WORK_ATTACHMENT_TYPES` in `workAttachment.model.ts`, the same list as in the storage policy (`docs/decisions/0083`, `work_attachment_types` migration): change both. Checks in `scripts/lib/work-section.checks.mjs`, `scripts/local-staging/work-attachments.sql`
- Department page (`docs/decisions/0030`, migration `department_page`): `src/features/departments/`. Membership comes from `org_members`, never `profiles.department` (it says `operations` for people without a place). Joining is `request_department`; placing the member answers it (`private.settle_department_request`). The chief and the head of that department and side answer (`docs/decisions/0044`, `leads_place` migration): `private.join_request_leads` is the only place that says whose request it is, and they give working positions of their department through `place_applicant` and `change_staff_position`, never through `set_member_position`. Checks in `scripts/lib/leads-place.checks.mjs`. Chiefs write their department through `private.my_led_unit`. Shared page controls are in `src/components/formControls.tsx`. Checks in `scripts/lib/department.checks.mjs`
- The sixth department, Engineering & Research (`docs/decisions/0087`, `engineering_research` migration): the CTO, a head and, since `docs/decisions/0088`, eleven working positions in three teams. The ADR lists every place a new department needs; SQL checks in `scripts/local-staging/engineering-research.sql`.
- Forty-two positions, a hundred places (`docs/decisions/0088`, `specific_places` migration): a position with more than one place has areas of work (`public.org_areas`, `org_members.area_key`/`side_area_key`), shown in the title as "AI Engineer · Craftly Alphabet assistant"; a closed position (`org_positions.closed_at`) is kept, never deleted, and nobody is placed in it. Every function that places somebody takes `p_area_key` last with a default, and the website sends it only when chosen (`areaArg`). A position book names its areas under `## The areas of this position` with one `###` per area (English name; in Bangla `English · বাংলা`), which the Handbook tab shows as "Your area of work". Checks in `scripts/lib/specific-places.checks.mjs`, `scripts/lib/handbooks.checks.mjs` and `scripts/local-staging/specific-places.sql`.
- Position handbooks (`docs/decisions/0049`, migration `my_position_side`): `src/features/handbooks/`. One book per position in `content/<key>.bn.md` and `.en.md` (a handbook part and a learning-book part, split at level-one headings); `handbooks.index.ts` lists them and says which are drafts (seen only by the Chairman and CEOs). Shown in the Handbook tab of the department page for the reader's own position and internship (`my_position`); books with `department: null` (board, CEO, plain Member) also under the choice of a department. A chief or head reads the books and the PDF of every department and chooses it in the Handbook tab (`docs/decisions/0065`, migration `leads_read_handbooks`; SQL checks in `scripts/local-staging/handbook-readers.sql`). Read into elements by `handbooks.model.ts`, never into HTML; printed to PDF in the browser (`.handbook-print` in `src/index.css`). The Chairman and CEOs change a book on the page (`docs/decisions/0050`, migration `handbook_versions`, `HandbookEditor.tsx`): rows on top of the file, never changed or deleted. Handbooks and the Code of Conduct are written as drafts first (`docs/decisions/0051`, `src/features/drafts/`, migration `text_drafts`). Checks in `scripts/lib/handbooks.checks.mjs`
- Subjects of the batches (`docs/decisions/0052`, migration `corpus_subjects`): `src/features/subjects/`, on the Training page. The line a member copies starts with `Subject:`, which the prompt knows (section O10). Checks in `scripts/lib/subjects.checks.mjs`.
- Home (`docs/decisions/0032`, migration `workspace_today`): `src/features/workspace/sections/home/`, and `WorkCover.tsx` on top of Work. Both read `workspace_today`, which answers with the company for the CEO, the own people for a chief and `scope: null` for a member. Every number shown is a count of rows; no scores. Checks in `scripts/lib/home.checks.mjs`
- Feedback (`docs/decisions/0031`, migration `feedback_reports`): `src/features/feedback/` and `supabase/functions/corpus-upload/feedback_*.ts`. `workspace_feedback` keeps the name and the state; the report and its screenshots are R2 objects under `feedback/<id>/`. Setting `resolved` deletes them (database trigger, `feedback_trash`, `emptyFeedbackTrash`). Nobody writes the table directly. `craftly-corpus --bugs` prints the full text for whoever fixes a bug. Checks in `scripts/lib/feedback.checks.mjs`
- Dark mode (`docs/decisions/0039`, `src/theme.css`): colours are named classes (`ink`, `paper`, `field`, `zinc-*`), never hex; parts that are dark or white in both themes carry `theme-fixed`, backdrops use `shade`, signs on pictures `snow`.
- Chat (`docs/decisions/0035`, migration `private_chats`): `src/features/chat/`. Rooms, private chats and groups share `unit_chat_messages`; keys starting with `chat:` belong to `chats`/`chat_people`, and only those people open them, never through an admin or CEO right. Who may write first is `private.can_start_chat`. `MessageButton` opens a private chat from other pages. Messages are end-to-end encrypted (`docs/decisions/0036`, `src/features/chat/crypto/`): never send, store, log or cache their text outside the device, never change `primitives.ts` labels or formats without a new version, and update the two `@noble` packages only on purpose. Files (`docs/decisions/0037`, `chat_files` migration, edge function `chat-files`) are locked in the browser with a key that travels inside the message; the server sees sizes only. Calls (`docs/decisions/0038`, `chat_calls` migration, `calls/`, edge function `chat-calls`) go from browser to browser with every frame locked; attach the locks before the first frame, and never let a call run without them; a shared screen replaces the camera track and so stays behind the same lock (`lib/screen.ts`). Groups (`docs/decisions/0040`, `chat_groups` migration): reactions, edits and votes are locked marks (`crypto/extra.ts`, `marks.controller.ts`); "All of Craftly" is filled by the database when somebody signs the conduct. Checks in `scripts/lib/chat.checks.mjs`, `chat-files.checks.mjs`, `chat-calls.checks.mjs` and `chat-groups.checks.mjs`
- Meetings (`docs/decisions/0041`, `meetings` migration): `src/features/meetings/`, edge function `meetings`. Up to 60 people through Cloudflare's media server, which passes on frames it cannot open: `room/frames.worker.ts` locks them, `room/meetKey.ts` makes a new key whenever somebody comes or goes. `room/session.ts` is the one meeting this page is in. Never hand a media session id, a key or a note's text to the server or a log. Who may start one is `private.can_start_chat`; everybody may join. Secrets `CF_SFU_APP_ID`, `CF_SFU_APP_TOKEN`.
- Recording a meeting (`docs/decisions/0045`, `meeting_recording` migration): `src/features/meetings/record/`. A host's page paints the meeting and `record.worker.ts` writes an MP4 to the private storage of the browser, then it downloads. Nothing of it goes to a server; `record_meeting` only tells everybody that it is recorded.
- Quick pages (`docs/decisions/0042`, `live_signals` migration): the database says what changed (`private.tell_room`, `private.tell_people`), `src/lib/live.ts` listens (`onSignal`, `joinRoom`), and every repeated question goes through `startPoll` in `src/lib/poll.ts`, never `setInterval`. Never follow a table with `postgres_changes`. A new page gets a file in `src/pages/` that only `src/pages/index.ts` imports. No heavy measuring (advisor, `pg_stat_statements` with texts) on production.
- Read and ready (`docs/decisions/0043`, `read_until` migration): only `src/features/chat/read.ts` reports what was read; it repeats until the server has heard it. Fetch the messages of a chat with `fetchLatestMessages`, which takes only what is new. Nothing of a message goes into a push.
- Many members at once (`docs/decisions/0026`): a row rule (RLS) must not call a function with a column of the row; look it up once with `(SELECT private.…())`. Live connections (`.channel(`) only in `src/lib/live.ts`. `scripts/local-staging/workspace-load.sh` times the reads with 5,000 members
- Security audit (December 2026): no direct `corpus_uploads` inserts (website commits only through `submit_corpus_uploads_batch`); `corpus-upload/server_screen.ts` (action `screen_uploads`, cron `upload-server-screen`, cron secret) re-screens website uploads with `screenR12Archive` and records the result in `corpus_upload_screens` (SQL in the `upload_server_screen` migration), applying the rules in force when the upload was made (`rulesAt`, the upload's `created_at`, so a dated rule such as text hygiene or the replay gate never reaches back; `screen_rules_at_upload_time` migration); the edge ZIP reader inflates members only up to their declared size (`inflateRawBounded` in `static_worker.ts`); `vercel.json` sends anti-framing, nosniff, referrer, permissions and HSTS headers; upload-only keys may send at most 800 KB through the signed CLI path and only admin keys may commit an archive the server cannot screen (`signed_cli_upload.ts`); checks in `scripts/lib/security-audit.checks.mjs`
- `src/features/r12/r12.csvCompanion.ts`, `r12.noteFields.ts`, `r12.quoteSources.ts`, `r12.textHygiene.ts`, `r12.sealed.ts` — CSV exhibits are quoted as themselves (a companion `.txt` must match the CSV); the `answer_span` (one span whose text the answer is or quotes, or a list with `spans_required` `one`/`all`/`any`) / `script` (`bn`, `latin`, `romanised`, `mixed`) / `refusal_kind` fields (seven kinds, each with the tool status, `conflicts[]` or superseded fact it needs) (`script` and `refusal_kind` required from `NOTE_FIELDS_REQUIRED_FROM`, 22 Dec 2026); text hygiene (NFC, no BOM, soft hyphen, zero-width space or direction marks, ZWJ/ZWNJ only inside Bangla words; required from `TEXT_HYGIENE_REQUIRED_FROM`, 22 Dec 2026); sealed cases take one exact answer and no answer choices; every tool result answers a call an earlier assistant message made, and a `number` check's value is written whole in the final assistant message, with no backticks inside a number (`r12.ownCheck.ts`, edge `corpus-upload/r12_own_check.ts`, Python `static-suite/r12_own_check.py`, shared fixture `static-suite/fixtures/own_check_cases.json`, checks in `scripts/lib/own-check.checks.mjs`; the 21 Dec note's `tools.result_without_call` and `check.answer_fails_own_check`); `calc`'s `round()` rounds the decimal as written, ties to even, in both runtimes (`round(2.675, 2)` is `2.68`); a citation label such as `[e1]` is not a number of an explanation (`numbersIn`, and `numbers` in `intake_check.py`); the operands of a `calc`/`python.run` call count as shown numbers, a number in backticks is still checked (`unwrapProseCode`), explanation values may be Bangla digits or a rounding of the receipt (`explanationValueKey`, `sourceShowsValue`), and `squashText` folds markdown marks and curly quotes (checks in `scripts/lib/member-rejects.checks.mjs`, `static-suite/test_member_rejects.py`); quotes only from text source exhibits, never a `.pdf`/`.docx`/`.xlsx` or the deliverable; edge copies `corpus-upload/r12_csv_companion.ts`, `r12_note_fields.ts`, `r12_quote_sources.ts`, `r12_text_hygiene.ts`, `r12_sealed.ts` (identity-checked in `scripts/verify-corpus-sync.mjs`), Python `static-suite/r12_csv_companion.py`, `r12_note_fields.py`, `r12_quote_sources.py`, `r12_text_hygiene.py`, `r12_sealed.py`; intake contract `r12.5-intake/1` (manifest `contract`, or a case with `behaviour`): behaviour, `at` on every message, a true `status` on every tool result, holds and the `claim`/`fork`/`resume`/`explanation` records in `r12.intakeContract.ts` (edge `corpus-upload/r12_intake_contract.ts`, Python `static-suite/r12_intake_contract.py`, shared fixture `static-suite/fixtures/intake_contract_cases.json`, checks in `scripts/lib/r12-intake.checks.mjs`; a batch that declares the contract skips the old portfolio mix in `r12.wave2Mix.ts`, but not leakage, repeats or answer length; prompt section R8), and the lead's batch check `static-suite/intake_check.py`, whose repeat keys the server keeps in `private.case_intake_hashes` (seeded from the lead's list to 11414, swept from 11415 on by cron `intake-hash-sweep`; `corpus-upload/intake_hash.ts`, `intake_hashes_route.ts`, migration `intake_hashes`, CLI `--intake-hashes FILE`, checks in `scripts/lib/intake-hashes.checks.mjs`); `split: "sealed"` is accepted and left out of every training export; the batch gate `static-suite/r12_batch_gate.py` (night-note measures in `r12_batch_pages.py`, the server's case hash in `r12_case_hash.py`, the blind 200-case human review sheet in `r12_review_sheet.py` (the contract's `review-sheet.csv`: `case_id, reader_1, reader_2, finding`), the notes' command form in `gate-for-folder.py`) measures a batch folder against the corpus scorecard before upload; cases it finds broken go into `private.case_gate_flags` and the training plan drops them as `needs_fix_gate` (`case_gate_flags` migration, admin RPC `list_case_gate_flags`); the review page checks every quote against its exhibit (`src/features/review/review.quotes.ts`, `components/QuoteCheckSection.tsx`) and will not approve a case with a broken quote or an open gate flag, which a trigger on `case_reviews` also refuses (`review_gate_flags` migration, RPC `gate_flags_for_review`; checks in `scripts/lib/review-quotes.checks.mjs`)
- `src/features/r12/r12.attribution.ts` — takes AI credits out of the author's own words, never out of a page, quote, tool call or result (`docs/decisions/0057`); `r12.answerSpan.ts` keeps an `answer_span` and an exact answer true after a form repair. Edge copies from `node scripts/lib/r12-replay-copies.mjs`, Python `static-suite/r12_attribution.py`, one fixture `static-suite/fixtures/attribution_cases.json`; checks in `scripts/lib/attribution.checks.mjs`
- `src/features/r12/r12.reviewRecord.ts` — writes the honest `craftly-auto-check` review record on upload where a case has none (ADR 0047), never over a person's statement; edge copy `corpus-upload/r12_review_record.ts` from `node scripts/lib/r12-replay-copies.mjs`, CLI mirror `static-suite/r12_review_record.py` through `prepare_r12_upload_bytes`; checks in `scripts/lib/review-record.checks.mjs`
- `src/features/r12/r12.replay*.ts`, `r12.visibility.ts` — the R12.5 replay check (ADR 0015): exact `doc.read` pages, `web.search`/`web.fetch` against saved pages, no made-up tool errors, exact `calc`, `python.run` limits, numbers on screen (CSV cells and comma lists count, a rounding of a shown number counts, a clarifying question is not an answer), file claims (only in answers, not in the planning line of a write call); report-only until `R12_REPLAY_ENFORCE_FROM` in `r12.replayGate.ts`; edge copies `corpus-upload/r12_replay*.ts` and `r12_visibility.ts` are generated by `node scripts/lib/r12-replay-copies.mjs`; checks in `scripts/lib/r12-replay.checks.mjs`
- Upload size (ADR 0017): one corpus ZIP is 200–800 KB; `src/features/uploads/uploadSize.model.ts`, edge `corpus-upload/upload_size.ts` (used by `api_zip_body.ts` and `signed_cli_upload.ts`; only an admin key may exceed 800 KB, through the signed CLI upload), SQL `private.corpus_size_refusal` in the `corpus_size_range` migration, and `static-suite/r12_batch_gate.py` keep the same numbers and text; never put the rule in `screenR12Archive` or `commit_screened_corpus_batch`, which also handle older uploads; checks in `scripts/lib/upload-size.checks.mjs`
- Templated-work gate (ADR 0019, `case_shapes` migration): `src/features/r12/r12.caseShape.ts` makes five MinHash keys per case (edge copy `r12_case_shape.ts`, generated by `scripts/lib/r12-replay-copies.mjs`); changing the hash invalidates every stored key, so it needs a full backfill. Both screens put them in `r12_summary.shape_keys`; trigger `trg_corpus_uploads_store_shapes` moves them to `private.corpus_case_shapes`, and receipts use `publicSummary`. Refusals: `private.refuse_case_shapes` inside `submit_corpus_uploads_batch` (website), `case_shape_refusal` through `corpus-upload/case_shapes.ts` (API, signed CLI); `server_screen.ts` records server-computed keys with `record_case_shapes`. SQL checks: `scripts/local-staging/case-shapes.sql` (CI job `schema`).
- A `batch_id` or case id never decides what is a duplicate, only content does (`docs/decisions/0060`, `batch_id_is_a_label` migration). `shape_keys` in `static-suite/corpus_check.py` mirrors `r12.caseShape.ts` (fixture `static-suite/fixtures/case_shape_cases.json`) and lets the downloadable checker find templated work, also over a folder of ZIPs. Checks in `scripts/lib/batch-label.checks.mjs` and `scripts/local-staging/batch-label.sql`.
- Locked vault copy (ADR 0018, `r2_vault` migration): `corpus-upload/r2_vault.ts` (action `vault_sync`, cron `r2-vault-sync`) copies R2 archives and database backups to `craftly-corpus-vault`; `corpus_r2_objects.vaulted_at` marks what is copied; health check `vault_lag` warns after two hours.
- `supabase/functions/account-signup/` — creates an account without an email, after its own Turnstile check (`TURNSTILE_SECRET_KEY`); `docs/decisions/0022`; one account per mailbox (`private.email_key`, `one_signup_per_email` migration) and per name (`private.name_key`, `one_account_per_name` migration, `docs/decisions/0064`; `signup_state` tells a person who cannot sign in why, `src/features/signups/accountWatch.ts` asks; SQL checks in `scripts/local-staging/one-account.sql`); `claim_signup_email` decides and frees the address of a removed member who may apply again (`docs/decisions/0033`). Never delete a row of `auth.users` to remove a person: their uploads go with it. `member_verified_emails` records proven addresses (`account-verify/mail_code.ts`)
- `src/features/signups/` — admin approval of new sign-ups (People → **New**, with everyone who has no position yet; count on Home, the sidebar and Profile; live through `signups.live.ts`, `docs/decisions/0027`): self-service sign-ups are held at the auth level (`banned_until`, trigger `on_auth_user_hold_signup`) and get a profile only when an admin approves them (`list_signup_requests`, `decide_signup_request`; SQL in the `signup_approval` migration); the sign-in screen explains a held account (`isPendingApprovalError`); `prompt-push/signup_notice.ts` (action `signup_notice`, cron `signup-approval-notice`) pushes the count to admin devices; checks in `scripts/lib/signup-approval.checks.mjs`
- Database load: the coverage snapshot is cached (`private.corpus_coverage_snapshot_cache`, cleared by statement triggers on the index and target tables), the storage/index audit reads `private.corpus_uploads_with_hashes` and skips a clean result under two minutes old, `auditStorageAndIndexReadOnly` and `loadCoverageContext` have no whole-table fallbacks, key usage is written through `supabase/functions/_shared/key_usage.ts` (at most every 10 minutes), and the upload list and leaderboard poll `corpus_change_marker` (one trigger-kept row, `cheap_change_marker`) through `src/lib/changePoller.ts` (`subscribeCorpusUploadsChanges`, `subscribeLeaderboardChanges`; only visible tabs, no realtime on `corpus_uploads`; `upload_load_safety` migration); the cache trigger deletes with `WHERE true` because API requests run with Supabase's safeupdate guard, which refuses DELETE/UPDATE without WHERE (`coverage_cache_clear_where`); a commit error with a database code is reported as a definite failure, not an unknown outcome (`classifyCommitError` in `corpus-upload/upload_http.ts`), and a rolled-back transient one (statement timeout, lock conflict) is retried once (`rpcWithBusyRetry`); checks in `scripts/lib/db-load.checks.mjs`
- Upload load safety (`upload_load_safety` migration, runbook `docs/runbooks/load-and-security.md`): backpressure in `corpus-upload/upload_capacity.ts` (`upload_capacity`, 503 `storage_busy`/`queue_full` with `Retry-After` over 600 MB in Supabase Storage or 300 waiting archives per account; the storage insert policy applies the same `private.corpus_upload_room`), a per-account API upload rate (`take_upload_token`, 429 `rate_limited`, admins exempt), six commit slots in `submit_corpus_uploads_batch` and a four-second lock wait in `commit_screened_corpus_batch` (`craftly_busy`, 55P03, reported as 503 `commit_busy`); busy refusals are not recorded as upload failures (`isBackpressure` in `upload_failure_net.ts`); the browser waits (`uploadBackpressure.*` in `src/features/uploads/`) and the CLI retries (`scripts/lib/cli-busy-retry.mjs`); the API upload no longer copies archives into `corpus-staging`; checks in `scripts/lib/load-safety.checks.mjs`
- Uploads from before 19 December 2026 (`docs/decisions/0084`, `check_old_uploads` migration): `corpus-upload/old_upload_check.ts` asks whether they are whole and safe, never for a rule of today; `via` is `old` in `corpus_upload_screens`. The job `old-upload-check` removes itself when none is left. Checks in `scripts/lib/old-uploads.checks.mjs` and `scripts/local-staging/old-uploads.sql`.
- Settled staging (`docs/decisions/0058`, `settled_staging` migration): only files on their way count as waiting; `storage_sweep.ts` moves what staged recovery settled to R2 and finishes committed uploads still under a staging name; cron `cron-log-cleanup` prunes the log of scheduled jobs. SQL checks: `scripts/local-staging/settled-staging.sql`
- `supabase/functions/corpus-upload/upload_scope.ts` — upload-only contributor CLI keys (`cli_api_keys.scope = 'upload'`, `contributor_upload_keys` migration): any contributor creates them from the website; the router refuses every action except the R12 and coding-task uploads, `upload_diagnostics_report` (their own failure reports) and `cli_bug_report` / `cli_bug_reports_mine` (file and list their own CLI bug reports, 20 a day; CLI `--report-bug`, `--my-bugs`, shown in the **Report a bug** step of the API & CLI page) and `case_hashes` (the server's case hashes for the batch gate, `case_hashes_route.ts`, RPC `export_case_hashes` in the `case_hash_export` migration; CLI `--case-hashes FILE` in `scripts/lib/cli-case-hashes.mjs`) and `intake_hashes` (the keys of `intake_check.py`, CLI `--intake-hashes FILE`), and corpus-api and corpus-cli refuse them; admin keys are unchanged; checks in `scripts/lib/upload-scope.checks.mjs`
- `supabase/functions/corpus-upload/coding_task_routes.ts`, `github_oidc.ts` — craftly-task/1 coding-task packages (ADR 0014): `task_upload` (everyone, 300 a day for contributors), `task_mine` (own tasks, website only), admin `task_status` and `task_delete`, the validation queue (`task_queue_claim`, `task_queue_report`) that the task runner calls with a GitHub Actions OIDC token, and admin review in `coding_task_review_routes.ts` (`task_admin_list`, `task_package` opens a package for review, `task_review` records approved / needs_fix / rejected; SQL in the `coding_task_review` migration; nobody reviews their own upload except R12-converted tasks; a needs_fix task may be re-uploaded under the same id; checks in `scripts/lib/task-review.checks.mjs`); packages live in R2 under `tasks/`; once accepted, `coding_task_custody.ts` (action `task_custody_sweep`, called by the runner after every run) splits each into an environment bundle under `tasks/` and a grader bundle (hidden tests and fix) under `tasks-private/`, which `r2SignedUrl` refuses to sign (`_shared/zip_write.ts` writes the bundles; SQL in the `coding_task_custody` migration; checks in `scripts/lib/task-custody.checks.mjs`); SQL in the `coding_tasks` migration; the format rules, sandbox, grader, validator, runner, R12 converter and the local author check (`task_check.py`, fix hints in `task_check_hints.json`) are `static-suite/task_*.py`; the contributor prompt is `public/Craftly-Task-Generator-Prompt.md` and the CLI commands `--task-check`/`--task-upload` are in `scripts/lib/cli-tasks.mjs`; `npm run build` also bundles the CLI with the Python task check into `dist/craftly.mjs` (`scripts/build-cli.mjs`, checks in `scripts/lib/cli-build.checks.mjs`), which the website serves at `/craftly.mjs` and the API & CLI page tells contributors to download; the runner workflow is `.github/workflows/task-validate.yml`
- `public/prompt-changelog.json` — prompt release notes, keyed by prompt hash
- `src/features/workspace/components/NotificationsOptInCard.tsx` — the one notifications switch (**Turn on notifications**) at the top of the Notifications page: no topic picker, the server picks the audience by role (prompt updates to every device; sign-ups, ops health and the weekly report to admin devices through `loadSubscriptionsForUsers`); when the browser hides or closes the question, or blocks it, the card shows the steps for that browser (`notifyHelp.model.ts`); red dot on the sidebar and phone bell until the device answers (`usePromptNotifyPermission`, kept in step by one window event); every push the server sends (prompt update to every account, sign-ups, ops health with one copy a day, weekly report) is also stored per account in `public.user_notifications` through `prompt-push/inbox.ts` (`record_user_notifications`, `notification_inbox` migration; the device test is not stored), the bells show the unread count in red (`useUnreadNotificationCount`, `NotificationCountBadge`, `99+` cap, app-icon badge where supported; refreshed every minute, on focus and when the service worker posts `craftly-push`), and opening the Notifications page lists the items and marks them read (`useNotificationInbox`, `mark_my_notifications_read`); checks in `scripts/lib/notification-inbox.checks.mjs`; a fresh sign-in or sign-up opens Home (`sawSignedOutRef` in `workspace.controller.ts`); checks in `scripts/lib/workspace-entry.checks.mjs`
- `src/features/appUpdate/` — a new deploy loads by itself (`docs/decisions/0066`): `vite.config.ts` bakes `__APP_BUILD_ID__` (the Vercel commit) into the bundle and writes `app-version.json`; `useAppUpdate` compares the two every 5 minutes and when somebody comes back, and loads the new version behind the loading screen, with nothing to click. It waits while work would be lost: `holdAppReload` / `useHoldReload` (upload queue, calls, drafts, a key or codes shown once) and `unsaved.service.ts` (typed text, chosen files, open dialogs). A new page that shows something only once must call `useHoldReload`. Every web diagnostic records `app_build`; checks in `scripts/lib/app-update.checks.mjs`
- `src/features/r12/r12.intakeTolerance.ts` (edge `corpus-upload/r12_intake_tolerance.ts`, Python in `r12_validator.py`) — exact answers compare after NFC and whitespace folding, the manifest's `license` spelling counts as `licence`, group mailboxes in real documents (`iesg@ietf.org`, `*-chairs@`) are not personal data, and the skill error names the choices; the filler ratio of long exhibits is measured on `compressionSample` (one byte per Bangla code point, whitespace runs folded), because raw UTF-8 made genuine Bangla prose look like filler; `null` `refusal_kind`/`spans_required` read as absent, and holds of kind `empty_return`, `tool_error` and `timeout` need no exhibit (`refusalNeedsExhibit`); checks in `scripts/lib/intake-tolerance.checks.mjs` and `static-suite/test_intake_tolerance.py`
- `scripts/prompt-release.mjs` — prompt copy sync + release-notes generator
- `public/Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md` — the generator prompt: the earlier sections (R1–R8 and older) followed by an **Output Specification** for `r12.5-intake/1` (O1–O10) whose section O9 is a 15-case example batch (cases 13–15 show `tools.chain`, `documents.read` and `output.structured` inside the six behaviours), and whose section R9 holds the targets of the 21 December batch review and R10 the faults and improvements found in the 213 best archives; `static-suite/prompt_examples.py` builds it into a ZIP that `scripts/lib/prompt-examples.checks.mjs` (website, server screen, replay) and `static-suite/test_prompt_examples.py` (Python validator, intake contract) must pass (ADR 0016)
- `static-suite/corpus_check.py` — the check an AI runs before it hands a ZIP over (section O10 of the prompt, `docs/decisions/0047`). After changing it, or a `static-suite/r12_*.py` module the validator imports, run `python3 -I static-suite/build_corpus_check.py`: it updates both prompt copies and `public/corpus_check.py`. A new upload rule goes there too.
- A program out of an archive is started only by `static-suite/r12_program_lock.py` (`docs/decisions/0078`): locked in on Linux, not run elsewhere unless the person passes `--trust-programs` for archives of their own. Never call `subprocess` for one. Checks in `static-suite/test_r12_program_lock.py`.
- What comes from outside is named by its content (`docs/decisions/0079`): an action by its commit with `# v1.2.3` after it, an image by its digest, a Python package by its hash, an import of an edge function as `npm:<name>@<exact version>` (the Supabase client as in `package-lock.json`). `node scripts/action-pins.mjs --online` names newer actions. Checks in `scripts/lib/action-pins.checks.mjs`.
- Limits per person (`docs/decisions/0080`, `turns_per_person` migration): what goes to other people's screens takes a turn, `private.take_turn(what, most_per_minute)` or the trigger `private.needs_turn`. A new function that calls `private.tell_*` or `realtime.send` does too. Checks in `scripts/lib/turns.checks.mjs` and `scripts/local-staging/turns.sql`.
- Quick uploads (`docs/decisions/0062`, `fast_shape_check` migration): the pipeline commits what is staged and does not wait for final names; checks in `scripts/lib/upload-speed.checks.mjs`.
- `supabase/functions/_shared/near_database.ts` (`docs/decisions/0068`, `0069`): `corpus-upload`, `account-signup`, `account-verify`, `chat-calls`, `chat-files`, `meetings` and `mcp` pass a request that arrived far from the database on to the same function in its region (Sydney), once. A new request header one of them reads must be added to `FORWARDED` there. An accepted API upload answers without `coverage`; GET has it. Checks in `scripts/lib/near-database.checks.mjs`.
- The workspace speaks English (`docs/decisions/0070`): every label, message, notification and email. Bangla stays only where it is the content: the Bangla handbooks, the corpus and its prompt, and the words the rules look for. Checks in `scripts/lib/english.checks.mjs`.
- One fault stays one fault (`docs/decisions/0069`): `src/components/ErrorBoundary.tsx` is around the open page, calls and the whole app; `server_screen.ts` writes an archive down as `error` before it checks it, so one that stops the run does not hold up the others; `startPoll` gives up on an answer after 45 seconds. Checks in `scripts/lib/reliability.checks.mjs`.
- Second audit (`docs/decisions/0071`): a request of the website goes through `askServer` (`src/lib/askServer.ts`), never a bare `fetch`; the limits are longer than the server needs at worst. A dialog is a `ModalBox` (`src/components/ModalBox.tsx`). `text-zinc-500` is the palest grey for text on a light part, white letters need `amber-700` or `red-600`. Files must not need each other in a circle. `corpus_uploads` has one shape on every server (`corpus_uploads_same_everywhere` migration); `scripts/local-staging/fingerprint.sql` compares two databases, `powers.sql` tries every function that holds power as the wrong person. Checks in `scripts/lib/time-limits.checks.mjs`, `readable.checks.mjs` and `structure.checks.mjs`.
- Nothing with the password alone (`docs/decisions/0072`, `second_step_everywhere` migration): PostgREST calls `public.check_session()` before every request (setting of the role `authenticator`), and `storage.objects` and `realtime.messages` have it as a restrictive policy: a signed-in caller needs `aal2` and a session that still exists. The website asks for nothing before `verified` (`AuthContext`). An edge function that reads for a member with the service role must check `aal2` itself. A moved database needs the setting again; the watchdog check `second_step` alerts. Checks in `scripts/lib/second-step.checks.mjs` and `scripts/local-staging/second-step.sql`.
- A code again before big actions (`docs/decisions/0074`, `code_before_big_actions` migration): a signed-in person who writes `org_members`, makes an API key or deletes uploads needs the second step of the last 15 minutes (`private.require_fresh_code()`, a statement trigger on the table); an edge function that does such a thing with the service role asks `freshCodeRefusal` (`_shared/fresh_code.ts`, `corpus-upload/fresh_code_gate.ts`). Both answer 428, and `repeatWhenConfirmed` (`src/lib/confirmIdentity.ts`) shows `ConfirmDialog` and sends the request again, so a request that does not go through `supabase`, `askServer` or `fetchWithNetworkRetry` must be wrapped. A SQL check that sets up rows clears `request.jwt.claims` first. Checks in `scripts/lib/fresh-code.checks.mjs` and `scripts/local-staging/fresh-code.sql`.
- The authenticator itself (`docs/decisions/0082`, `guard_authenticators` migration): the trigger `private.guard_authenticators` on `auth.mfa_factors` lets one come or go only within 15 minutes of a second step; a page calls `askBeforeNewAuthenticator` first, because a 428 of Supabase Auth shows no question. Checks in `scripts/local-staging/authenticators.sql`.
- Sign-in page (`docs/decisions/0075`): `src/components/AuthScreen.tsx` (signing in, a new account, a new password) and every screen of `src/features/mfa/` are one page, `src/components/signIn/SignInPage.tsx`, in the light and the dark theme. "Shared computer" keeps the sign-in in the tab (`src/lib/sharedComputer.ts`); whatever else the workspace keeps on the device for one person must carry their id in its key or be named in `src/lib/leftovers.ts`, which takes it away afterwards. Checks in `scripts/lib/sign-in-page.checks.mjs`.
- Sessions (`docs/decisions/0073`, `sessions_and_devices` migration): an admin signs in again every 7 days (`private.session_refusal()`, and the hourly cron `old-sessions-end` ends the session itself, and one where nobody entered the code for a day); `src/features/devices/` is the **My Devices** card of the account page and tells the server once per sign-in which device it runs on (`device_seen`, `src/lib/device.ts`); a device the account never used, or a session that does not say what it is for 5 minutes, is told to the member (`prompt-push/device_notice.ts`, cron `device-notice`). "Sign out" ends this device only; a new password ends all of them. Checks in `scripts/lib/sessions.checks.mjs` and `scripts/local-staging/sessions.sql`.
- Signing in with a passkey (`docs/decisions/0076`, `passkey_sign_in` migration): `account-verify` answers `passkey_signin_options` and `passkey_signin` with nobody signed in, and nothing else may come before `resolveCaller`. The question carries its own time and the server's seal (`signin_challenge.ts`), `take_passkey_signin` lets an answer pass once, and `passkey_signin.ts` opens an ordinary session and verifies it with the server's authenticator. "Welcome back" (`src/components/signIn/WelcomeBack.tsx`) comes from `src/lib/keptPasskey.ts`, which keeps nothing on a shared computer. A screen of `src/features/mfa/` must stay mounted while the profile loads (`isGateLoading`). Checks in `scripts/lib/passkey-sign-in.checks.mjs` and `scripts/local-staging/passkey-sign-in.sql`.
- Supabase Auth hears whose request it is (`docs/decisions/0081`, `name_session` migration): a function that asks Supabase Auth for a member goes through `askAuth` (`account-verify/auth_calls.ts`), never a `fetch` of its own; the address comes from `_shared/client_address.ts`. Checks in `scripts/lib/passkey-sign-in.checks.mjs`.
- Claude, ChatGPT and any other assistant (`docs/decisions/0086`, `connected_apps` migration): the edge function `mcp` is an MCP server with its own OAuth, reached through the rewrites of `vercel.json` (`/mcp`, `/oauth/*`, `/.well-known/oauth-*`); the page `/connect`, the **Connected Apps** card and the steps are `src/features/connect/`. `public.app_tool` decides as the member, never the function: a new tool is a line in `mcp/tools.ts` and one in `private.app_scope_of`, and asks what the website asks for the same thing. Any app can be connected; where its code goes decides what the member is told (`known`, `computer`, `website`), and only `private.app_place_of` and `private.app_name_of` know that: no second list in the function or on the website. The steps for each app are in `connect.guides.ts`. Chats, meetings, files and keys never go through it. Switch and steps: `docs/runbooks/connected-apps.md`. Checks in `scripts/lib/connected-apps.checks.mjs` and `scripts/local-staging/connected-apps.sql`.
- A browser writes only what its page writes (`docs/decisions/0077`, `only_what_the_page_writes` migration): `scripts/local-staging/page-writes.sql` lists every table and column a signed-in browser may write; a page that needs more adds it there, with the grant in a migration. API keys, uploads and the audit reference are written by the server. `outsider.sql` tries the chats, calls and meetings of other people; a new function that takes a room, chat, call or meeting id is added there. A command in `scripts/` starts programs with `execFileSync`, never through a shell, and a file name from the server goes through `localFileName`. Checks in `scripts/lib/page-writes.checks.mjs`.
- Member score (`docs/decisions/0063`, `member_quality_board` migration): `src/features/leaderboard/quality.*`, the **Score** view of the leaderboard, CEOs only, refused in the database for everybody else; checks in `scripts/lib/member-quality.checks.mjs` and `scripts/local-staging/member-quality.sql`.
- Templated work is prevented in the prompt (`docs/decisions/0061`): O10 "Plan first", and `shape_keys` in `corpus_check.py`, which must give the keys of `r12.caseShape.ts`.
- Quality advice (`docs/decisions/0059`): `advice()` in `corpus_check.py` prints `BETTER` lines (reused pages, Wikipedia share, repeated phrases, short resume answers, mixed digits); prompt section R11 says the same. Advice never refuses a ZIP.
- The checker marks the ZIP it checked (`manifest.json`, `checker`); the website, the API and upload diagnostics show the state and never block on it (`docs/decisions/0053`, `r12.checkerStamp.ts`). Checks in `scripts/lib/checker-stamp.checks.mjs`.
- `src/features/boot/` with the markup in `index.html` — the loading screen, a plain ring (`docs/decisions/0066`; the icons of Android's own screen are in `0054`). Checks in `scripts/lib/boot.checks.mjs`.
- `src/features/install/` — "Install app" in the profile on Android, and the second check that makes Chrome forget a failed one (`docs/decisions/0055`).
- **Everything will move to our own Mac minis** (`docs/decisions/0046`): new work must be able to move too. Outside services are reached in one place and set by the environment; no outside AI reads meetings or chats.
- `docs/runbooks/move-to-m6.md` — how the whole workspace moves to the new M6 Mac mini (order, dangers, what to change); the commands are in `docs/runbooks/self-host-mac-mini.md`
- `.github/workflows/ci.yml` — CI (six checks)
- `scripts/local-staging/` — a throwaway local PostgreSQL with Supabase stand-ins and `supabase/schema.sql` (`up.sh`, not as root) and an upload burst against it (`load-test.py`); CI job `schema` runs both; it never touches production; runbook `docs/runbooks/load-and-security.md` section 8
- `.github/workflows/prompt-release.yml` — writes release notes after a prompt push
- `scripts/lib/auth-email-templates.mjs`, `scripts/auth-emails.mjs` — subjects, English bodies and settings of all 13 Supabase Auth emails (30-minute links, security notices on), pushed with `--apply` through the Management API; checks in `scripts/lib/auth-email.checks.mjs`; SMTP and custom-domain steps in `docs/runbooks/auth-email.md`
- `.github/workflows/db-backup.yml`, `scripts/db-backup.sh` — every third night: encrypted, restore-tested `pg_dump` to R2 as the read-only `craftly_backup` role (`backup_role` migration); runbook `docs/runbooks/db-backup.md`
- `supabase/functions/prompt-push/health*.ts`, `subscriptions.ts` — hourly ops health watchdog (`action=health`, cron `ops-health-watchdog`) that pushes alerts to admin devices; SQL (`get_ops_health_report`, `ops_health_state`) in the `ops_health_watchdog`, `ops_health_storage_check`, `ops_health_edge_errors` and `ops_health_weekly_jobs` migrations (a daily or weekly job is silent after eight days, an hourly one after two hours; a pg_cron `job startup timeout` followed by a successful run of the same job is not a failure, `screen_rules_at_upload_time`); edge functions record their own 5xx responses through `supabase/functions/_shared/edge_errors.ts`, and the watchdog probes them with `OPTIONS` (`edge_boot`); checks in `scripts/lib/health.checks.mjs`; the weekly review report (`action=review_report`, `review_report*.ts`, cron `review-weekly-report` on Sundays, SQL in the `review_weekly_report` migration, checks in `scripts/lib/review-report.checks.mjs`) pushes review progress to admin devices

---

**Definition of done:** compliance gate PASS, files split and under 400 lines,
docs current, all checks green, clean commit pushed directly to `main`.
