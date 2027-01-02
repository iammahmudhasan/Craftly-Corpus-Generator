# Detailed Migration Roadmap

> Status: planned work. This document, the contributor skill, and the
> architecture conventions were added as instructions only; no application
> code, dependencies, folders, or runtime behavior were changed. Contributors
> implement the phases below in small, verified commits when the work is picked
> up.
>
> **Exact one-by-one execution list:** [`todo-checklist.md`](todo-checklist.md).
> **Backend/database coding rules and shared helpers:**
> [`backend-conventions.md`](backend-conventions.md). Do every task in the
> order listed in the checklist; do not skip small conventions (catchAsync,
> query builder, schema fragments, validation, shared adapters, tests).

This roadmap moves Craftly from browser → Supabase direct access to:

```text
user/clients → frontend/cli → backend API → database
```

It is intentionally incremental. Every phase must leave the app working, keep
all existing CI gates green, and reduce the direct-access baseline. No phase
mixes a behavior change with a folder move or a refactor.

---

## Current state inventory (baseline at 27 Dec 2026)

Re-measure these numbers when starting and after each slice; the architecture
check baseline becomes the authoritative ratchet once added.

- Frontend is Vite + React 19 + TypeScript 7 SPA under `src/`.
- **57 source files** import `src/lib/supabase.ts`; **54 `*.service.ts`** files
  exist across **24 feature modules** in `src/features/`.
- Direct client access in `src/`:
  - **156** `.from(...)` table queries
  - **62** `.rpc(...)` calls
  - **49** `.auth` references
  - **63** `.storage` references
  - **1** realtime channel (`src/lib/live.ts`)
  - direct `fetch` to **6** `/functions/v1/*` function paths (`chat-calls`,
    `chat-files`, `corpus-api`, `corpus-upload`, `meetings`, `prompt-push`)
  - `src/components/R12MixCard.tsx`, `UploadZone.tsx`, `AuthContext.tsx`, and
    several upload components call Supabase directly outside services
- Backend today is Supabase Edge Functions under `supabase/functions/`:
  - `corpus-upload`, `corpus-api`, `corpus-cli`, `account-signup`,
    `account-verify`, `chat-files`, `chat-calls`, `meetings`, `mcp`, `prompt-push`
  - they use server-side `SUPABASE_SERVICE_ROLE_KEY` and some authenticate
    browser JWTs / CLI keys themselves
- Database: `supabase/migrations/` (155), `supabase/schema.sql` (31k lines),
  100 tables, 121 policies, 555 functions, 516 `SECURITY DEFINER`.
- CLI source lives mixed into `scripts/` (`scripts/craftly-corpus.mjs`,
  `scripts/lib/cli-*.mjs`, `scripts/build-cli.mjs`).
- Python `static-suite/`, verification scripts, backup scripts, and build
  scripts are mixed into root `scripts/` and `static-suite/`.
- Root `package.json` builds frontend + CLI together and root source is one
  `src/` tree.

### Baseline allowlist strategy

The architecture check must initially **freeze** current direct-access counts
per file, not fail immediately on all legacy code. Each migration commit
removes entries from the allowlist. CI fails if:

- a new direct Supabase call/import appears in `frontend/` outside the baseline;
- a migrated domain still has a Supabase reference;
- the total count goes up instead of down;
- backend imports the wrong layer.

The baseline file lives at `tools/checks/architecture-baseline.json` and must
go to an empty list by the final phase.

---

## Phase 0 — Decision record, skill, and architecture guardrail

**Goal:** make the rule visible and enforceable before moving code.

### Already added (instructions only)

- `docs/architecture/README.md`, `layers.md`, `migration-roadmap.md`,
  `domain-mapping.md`, `contributor-guide.md`, `working-agreement.md`,
  `backend-conventions.md`, `frontend-conventions.md`, `todo-checklist.md`
- `docs/decisions/0056-backed-by-api.md` — ADR recording:
  - layered flow `frontend/cli → backend → database`;
  - frontend/CLI never hold DB/auth/storage secrets;
  - backend owns Express modules, middleware, validation, jobs;
  - reference folder layouts;
  - pre-signed storage and non-DB browser exceptions;
  - decision to keep Vite for now (or record separate Next.js ADR if chosen);
  - decision to keep SQL/SQL functions and not rewrite to Prisma during this
    migration;
  - shared-helper/query-builder/schema-fragment rules;
  - TanStack Query for server state, Zustand for global client/UI state, and
    React Context only for providers/theme/QueryClient.
- `.opencode/skills/craftly-architecture/SKILL.md` — contributor skill.
- Updated `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`,
  `.github/copilot-instructions.md`, `.cursor/rules/project.mdc`,
  `.windsurfrules`, and `README.md` with the architecture rules, live-project
  protocol, one-item gate, tests-for-all rule, reference boundaries, and links.

### Still to do in Phase 0 (code/tooling work)

- Add `tools/checks/architecture.checks.mjs` — import/path scanner.
- Add `tools/checks/architecture-baseline.json` — current direct-access
  allowlist.
- Add the architecture check to CI (`gate` or its own job).

### Acceptance gate

- `node tools/checks/architecture.checks.mjs` passes with baseline; fails when
  a fake direct Supabase import is added in a test fixture.
- All existing checks still pass (`typecheck`, `build`, `gate`, `python`,
  `sync`, `schema`).
- No behavior changes in this phase.

---

## Phase 1 — Mechanical top-level split (no behavior change)

**Goal:** stop mixing everything in one root `src/` tree. Move files/build
paths only; keep the app's behavior identical.

### Target after this phase

```text
frontend/               # current src/, index.html, vite config, styles, public
backend/                # scaffold only (real API starts Phase 2)
cli/                    # CLI source/build/tests moved from scripts/
contracts/              # workspace package scaffold
database/               # migrations + schema + local staging SQL
tools/                  # static-suite + non-CLI scripts/checks
```

### Steps

1. Add npm workspaces in root `package.json`: `frontend`, `backend`, `cli`,
   `contracts`.
2. Move frontend files:
   - `src/` → `frontend/src/`
   - `index.html`, `vite.config.ts`, `tailwind.config.js`, `tsconfig.json`
     (frontend-specific), `src` assets into `frontend/`
   - move frontend ESLint/TS/Tailwind deps into `frontend/package.json`
   - keep `src/features/...` internal layout temporarily until domain phases
     convert it to `src/api`, `src/hooks`, `src/components/modules`, etc.
3. Move CLI files:
   - `scripts/craftly-corpus.mjs`, `scripts/lib/cli-*.mjs`,
     `scripts/build-cli.mjs`, CLI check scripts → `cli/`
   - define `cli/package.json` scripts (`build`, `test`)
   - update frontend build copy step that publishes `craftly.mjs`.
4. Move tooling:
   - `static-suite/` → `tools/static-suite/`
   - generic verification/maintenance scripts (`verify-corpus-sync.mjs`,
     `prompt-release.mjs`, `maintain-corpus.mjs`, `auth-emails.mjs`,
     `db-backup.sh`, `uptime-check.sh`, `check-api-health.mjs`,
     `pq-check.mjs`, etc.) → `tools/scripts/`
   - update all relative imports, CI paths, docs, and local scripts.
5. Move database and split the schema:
   - `supabase/migrations/*` → `database/migrations/`
   - split the single `supabase/schema.sql` into domain fragments under
     `database/schema/*.sql` (numeric order, each fragment <=400 lines) and
     make `database/schema.sql` a generated import file built by
     `tools/scripts/build-schema.mjs`; never hand-edit generated `schema.sql`.
   - add CI checks: generated file matches fragments, schema applies to empty
     DB, migrations replay to same object set, newest migration applies twice.
   - `scripts/local-staging/*` → `database/local-staging/`; update
     `scripts/local-staging/up.sh` references, CI `schema` job,
     `verify-corpus-sync.mjs`, `db-backup` workflow and docs.
   - keep `supabase/config.toml` / `supabase/functions/` temporarily while edge
     functions are ported; document them as legacy backend. Update Supabase CLI
     workflow/scripts to point to `database/migrations` or use a deploy-time
     generated copy (do not hand-maintain two sources).
   - exact sub-steps are listed in `todo-checklist.md` section 2.5.
6. `contracts/`: create package `@craftly/contracts` with `src/index.ts`.
7. Create empty `backend/` package + `src/server.ts` health-only skeleton in
   Phase 2 (or a minimal placeholder here with build script wired, no routes).
8. Update root scripts, Vercel config (build output directory/root), GitHub
   workflows, `vercel.json` CSP paths, docs and `AGENTS.md` path references.

### Acceptance gate

- App builds and runs from `frontend/` exactly as before.
- CLI builds from `cli/` and is served identically.
- All tests/checks pass from new paths.
- No behavior/API change; no migration of direct Supabase calls yet.
- `git mv` used where practical to preserve history; do not rewrite code in
  this change.

---

## Phase 2 — Backend application foundation + auth boundary

**Goal:** create the real Express backend and move authentication/session out
of the browser.

### 2.1 Backend foundation

Add under `backend/`:

- `src/server.ts`: load config, connect DB, start cron/worker loop, listen.
- `src/app.ts`: Express 5 app with:
  - CORS `origin: config.frontend_url`, `credentials: true`
  - `express.json`, `express.urlencoded`, `cookie-parser`, multipart as needed
  - `/api/v1/auth`, `/api/v1/health`, `/api/v1/me` routers
  - `globalErrorHandler`, `notFound`
- `src/app/config/index.ts`: ALL env vars, startup validation, no other
  `process.env` reads outside config (tools/CLI exceptions documented).
- `src/app/lib/db.ts`: single server DB client (`pg` pool or Supabase admin
  client), plus `requestDb.ts` for user-scoped RLS calls.
- Shared helpers built and unit-tested before any domain uses them:
  `lib/transaction.ts` (`withTransaction`), `lib/queryBuilder.ts`
  (`buildListQuery` with per-domain whitelists, parameterized SQL, escaped
  search, stable sort, max limit, count/meta), `lib/authz.ts`, `lib/retry.ts`,
  `lib/audit.ts`, `lib/storage.ts`, `lib/mailer.ts`, `lib/push.ts`,
  `lib/supabaseAuth.ts`, `lib/logger.ts`; `utils/pagination.ts`,
  `utils/pickFields.ts`. Full rules/examples: `backend-conventions.md`; exact
  order: `todo-checklist.md` section 3.
- `middleware/checkAuth.ts` (`auth(...roles)` pattern), `validateRequest.ts`,
  `requestId.ts`, `csrf.ts`, `rateLimit.ts`, `globalErrorHandler.ts`,
  `notFound.ts`.
- `utils/AppError.ts`, `catchAsync.ts`, `sendResponse.ts`, `pagination.ts`,
  `pickFields.ts`, `jwt.ts`.
- Shared test stack: Vitest, Supertest, React Testing Library, MSW, and local
  staging DB/API health + helper tests. Every code change requires tests; see
  `working-agreement.md`.
- Frontend state foundation before the first domain slice: install/configure
  `@tanstack/react-query` + `zustand`; add `QueryClientProvider`, query-key
  factory, domain-store convention, and reset-on-sign-out behavior. Server
  state stays in TanStack Query; global client/UI state in Zustand; React
  Context only for providers/theme/dependency injection. See
  `frontend-conventions.md`; exact order in `todo-checklist.md`.

### 2.2 Auth/session migration

Move auth logic into `backend/src/app/module/auth`, `mfa`, `account`:

- Endpoints (initial contract):
  - `POST /api/v1/auth/login`
  - `POST /api/v1/auth/register` (or `/auth/signup`; signup request pending)
  - `POST /api/v1/auth/logout`
  - `POST /api/v1/auth/refresh-token`
  - `GET  /api/v1/auth/me`
  - `POST /api/v1/auth/forgot-password`
  - `POST /api/v1/auth/reset-password`
  - `POST /api/v1/auth/update-password`
  - `POST /api/v1/auth/verify-turnstile` / signup path
  - `POST /api/v1/auth/mfa/enroll`, `/challenge`, `/verify`, `/unenroll`,
    `/factors`
  - `POST /api/v1/auth/passkeys/*`, recovery codes, account recovery
- Backend sets HttpOnly `accessToken`/`refreshToken` cookies (or opaque session
  cookie) and calls Supabase Auth Admin/internal APIs with server secrets.
- Preserve existing behavior for paused/held sign-ups, approval states, MFA
  gate, passkeys, recovery codes, Turnstile verification, rate limits, and
  `aal2` admin requirement. Port/reuse existing `account-signup`,
  `account-verify`, `mfa` logic; do not reimplement cryptography.
- Add CSRF protection for cookie-authenticated mutations; CLI uses Bearer key.
- Frontend:
  - `src/lib/apiClient.ts` using `ofetch`/fetch with `credentials: 'include'`.
  - move auth code to reference shape:
    - `src/api/auth.api.ts`
    - `src/hooks/auth.hook.ts`
    - `src/providers/auth.provider.tsx`
    - `src/components/auth/` (AuthGuard, RoleGuard, AuthLoading,
      AccessDenied)
    - `src/validation/auth.validation.ts`
  - rewrite `src/context/AuthContext.tsx` / `auth.service.ts` / `mfa.service.ts`
    / `verification.service.ts` to backend calls only.
  - remove `supabase.auth` from all frontend files.

### Acceptance gate

- Sign in, sign up, reset, update password, MFA, passkey, recovery flows work
  end-to-end.
- Browser network shows auth requests only to backend `/api/v1/*`.
- `grep` architecture gate finds zero `supabase.auth` and zero
  `@supabase/supabase-js` in `frontend/`.
- Backend tests cover 401/403/validation/CSRF/cookie cases.

---

## Phase 3 — Domain-by-domain API migration

**Goal:** every application table/RPC call goes through a backend module and a
frontend `src/api/<domain>.api.ts`.

### Required pattern for every vertical slice

1. **Contract** in `contracts/src/<domain>.ts`: request/response DTOs + Zod
   (reuse shared primitives from `contracts/src/common.ts`).
2. **Backend module** `backend/src/app/module/<domain>/`:
   - `<domain>.route.ts` with `auth(...roles)`, `validateRequest(...)`, and
     controller reference only (no inline business logic/SQL).
   - `<domain>.controller.ts` wrapped in `catchAsync`, calls service once,
     returns via `sendResponse`; no repeated `try/catch`; throws `AppError` via
     service for expected errors.
   - `<domain>.service.ts` (all business rules, authorization via `authz`
     helpers, calls DB/adapters, uses `withTransaction` for multi-writes,
     `pickFields` for allowed write fields, `recordAudit` for audit-worthy
     actions).
   - `<domain>.interface.ts`, `<domain>.validation.ts`.
   - Every list/search/filter/sort/pagination endpoint uses `queryBuilder` +
     per-domain whitelist config; never hand-assemble SQL in services/routes.
   - integration tests using local staging (success, 400, 401, 403, 404,
     conflict, list query tests).
3. **Database** if schema changes: edit owning
   `database/schema/<domain>.sql` fragment, add one timestamped migration,
   regenerate `database/schema.sql` with `build-schema.mjs`, run all schema
   checks; never hand-edit generated `schema.sql`.
4. **Frontend**:
   - `src/api/<domain>.api.ts` (only place calling `apiClient`)
   - `src/hooks/<domain>.hook.ts` (TanStack Query `useQuery`/`useMutation`)
   - `src/store/<domain>.store.ts` only for global client/UI state; never copy
     server data here; reset user-scoped stores on sign-out
   - move UI into `src/components/modules/<domain>/` (rename in same slice
     only if not spilling into unrelated refactor)
   - validation schemas in `src/validation/<domain>.validation.ts`
   - add hook/store/component tests (loading/success/empty/error/forbidden/
     mutation/reset behavior); no snapshot-only tests
   - delete old `*.service.ts` Supabase code once replaced; no parallel copies.
5. **CLI** if affected: update CLI command to call new endpoint.
6. **Checks**: lower `architecture-baseline.json` entry; run architecture
   check + backend route matrix + frontend tests + schema checks if changed;
   update docs/status and tick this checklist item in the same commit. Do not
   start the next slice/section until this slice is verified and pushed. Use
   `working-agreement.md`, `backend-conventions.md`,
   `frontend-conventions.md`, and the slice playbook in `todo-checklist.md`
   section 5 for the granular per-domain checklist.

### Migration order

#### Slice group A — read-heavy / low-risk (first proof)

- profile/account profile
- workspace/home/today
- people directory
- departments/company structure
- notifications/inbox
- leaderboard
- subjects/handbooks/drafts (reads first)
- review/training read endpoints
- signups list / latest pipeline status
- app bootstrap/user profile reads

#### Slice group B — normal writes

- conduct signing
- handbooks editing/publishing/versions
- drafts/subjects admin changes
- feedback report creation/screenshots/inbox/resolve
- signups approve/decline
- work section entries/leaves/requests
- people/profile updates, avatar upload
- review actions/disputes/gold/priority/coaching
- training selection/export freeze
- tasks upload/list/review/custody
- CLI keys create/list/revoke/delete
- audit workbench reference data

#### Slice group C — uploads and R12 pipeline (highest complexity)

Port existing `supabase/functions/corpus-upload` handlers into backend modules
behind REST routes. Do not stop at proxying? An interim backend may call
existing edge handlers internally, but the final state is backend-owned code.

- Upload lifecycle endpoints:
  - `POST /api/v1/uploads/batch`
  - `POST /api/v1/uploads/:id/finalize`
  - `POST /api/v1/uploads/direct` (API/CLI ZIP)
  - `GET  /api/v1/uploads` (list/filter/paginate)
  - `GET  /api/v1/uploads/:id`
  - `GET  /api/v1/uploads/:id/download-link` / bulk download
  - `DELETE /api/v1/uploads/:id`, restore/trash
  - diagnostics, duplicate checks, storage reconciliation, audit/reference
  - CLI key auth middleware for `/api/v1/cli/*` or scoped upload routes
- Browser uploads:
  - request upload session/staging via backend;
  - backend returns short-lived pre-signed storage upload URL (or proxied
    stream if strict mode chosen);
  - browser PUTs bytes to object storage only (storage host, no DB);
  - browser tells backend commit/finalize; backend validates/screens/commits.
- R12:
  - server-side validation, screening, receipts, intake contract, replay gate,
    case shape, checker stamp, hashes implemented/ported in backend (reuse
    existing TS/Python parity rules; never trust client-only validation);
  - frontend may keep local preflight validation for UX but server is source
    of truth;
  - `static-suite` remains Python reference and CLI local check.
- Port upload background jobs from edge functions to `backend/src/app/jobs`:
  recovery, server screen, R2 offload/vault, staging/storage sweep, diagnostics
  auto-resolve, intake hash sweep.

#### Slice group D — chat, calls, meetings, realtime

- Backend modules: `chat`, `chatFiles`, `calls`, `meetings`:
  - messages/groups/read state/reactions/edits/locked marks;
  - server stores ciphertext only, never plaintext chat/file/call keys;
  - file upload sessions and download links through backend (signed storage);
  - call/meeting signaling endpoints, room tokens/session metadata;
  - meeting record announcement and history via backend.
- Frontend:
  - keep E2E crypto and WebRTC media/SFU in browser;
  - `src/api/chat.api.ts`, `calls.api.ts`, `meetings.api.ts`, hooks;
  - remove direct Supabase table/RPC calls from chat controllers.
- Realtime:
  - backend `GET /api/v1/live` SSE (or `/ws` WebSocket) with auth cookie;
  - database `LISTEN/NOTIFY` or change-marker polling inside backend;
  - replace `src/lib/live.ts` Supabase channel and `postgres_changes`;
  - `src/lib/poll.ts` polls backend endpoints only.
- CLI/API edge functions `corpus-api`/`corpus-cli`/`prompt-push` ported into
  backend modules with API-key auth; update CLI base URL.

### Acceptance gate per slice

- Frontend file for that domain has zero `lib/supabase` references.
- API integration tests: success, 401, 403, validation 400, not found, rate
  limit where relevant.
- Browser smoke test of main user flow.
- Architecture check count reduced; no new direct DB usages anywhere.
- Existing Python/sync/gate/build/typecheck/schema checks pass.

---

## Phase 4 — Storage, realtime, and jobs complete

### Storage

- Backend is sole holder of `SUPABASE_SERVICE_ROLE_KEY`, R2 keys, bucket names.
- Endpoints for pre-signed upload/download/delete/list/avatars/feedback files.
- Frontend never calls `supabase.storage` or gets public bucket URLs except
  backend-returned signed/public asset URLs.
- Move storage policies/keys so browser has no direct bucket write/list access.
- If strict "all bytes through backend" is required, add a streaming proxy mode;
  default recommendation is backend-authorized pre-signed transfers.

### Realtime

- No `supabase.channel` in frontend; only backend SSE/WS.
- Long-lived backend connections authenticate via cookie; reconnect/backoff
  handled client-side; no secrets in URL query strings.
- Push notifications: frontend service worker registers and sends subscription
  to backend; backend `push`/notifications module sends via VAPID/web-push and
  stores inbox entries. Remove direct browser calls to `prompt-push` edge URL.

### Background jobs / cron

- `backend/src/app/jobs` owns scheduled work. Either Node scheduler in backend
  process or separate worker process (same codebase) invokes internal functions
  directly (no HTTP).
- Database pg_cron jobs that called edge function URLs with recovery secret
  become backend scheduler jobs or backend-internal endpoints with server-only
  tokens. Document which DB crons remain pure SQL maintenance.
- GitHub Actions task runner calls backend `/api/v1/tasks/queue/*` using OIDC;
  backend verifies OIDC token.

### Acceptance gate

- No Supabase storage/auth/realtime/functions host in frontend CSP or code.
- All background jobs have tests or dry-run commands.

---

## Phase 5 — Database hardening and credential cutover

**Goal:** make direct database access impossible from clients and reduce blast
radius.

1. Create dedicated database roles for backend:
   - runtime app role with least-privilege grants/RLS;
   - explicit system role only for admin/jobs if needed;
   - keep `craftly_backup` read-only role for backups.
   - Put role grants in the owning `database/schema/*.sql` fragment + a
     timestamped migration; extend role tests in local staging.
2. Backend uses server-only connection strings; all secrets in backend env/
   secret store, never frontend env.
3. Update RLS/auth context strategy:
   - preserve `auth.uid()` calls by using request-scoped server client/user JWT
     where existing SQL relies on it;
   - for explicit backend actor context, introduce helper SQL only where needed;
   - RLS stays as defense-in-depth; backend checks authorization first.
4. Revoke/disable direct browser DB API:
   - remove `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`;
   - remove Supabase origins from frontend CSP `connect-src`;
   - restrict PostgREST exposed grants/endpoints to backend-only credentials;
     revoke `anon`/`authenticated` grants from application tables/RPCs that the
     browser no longer uses;
   - ensure no storage bucket direct browser access outside signed URLs.
5. Rotate Supabase anon/service keys and any database credentials after
   cutover; verify old browser bundles cannot access DB.
6. Update `database/` docs and local staging scripts for new roles.
7. Verify in CI: direct request with old browser key/URL fails; frontend build
   has no `SUPABASE` string; bundle scan passes.

### Acceptance gate

- A fresh frontend build contains no database/Supabase credential or URL.
- Direct DB/PostgREST/RPC call with old browser credentials is refused.
- Backend authz tests prove non-admin cannot perform admin operations even if
  they craft API requests directly.

---

## Phase 6 — CLI full separation and contract alignment

1. Move remaining CLI code to `cli/src/`; remove CLI helpers from `tools/scripts`.
2. Update CLI to talk only to `CRAFTLY_API_URL` (e.g.
   `https://workspace.craftlyrobot.com/api/v1`), not Supabase functions URLs.
   Keep `CRAFTLY_CORPUS_URL` as deprecated alias if useful.
3. Update CLI auth: `CRAFTLY_CLI_KEY` sent as Bearer; upload-only key scope
   enforced in backend; task runner uses GitHub OIDC against backend.
4. Update CLI commands to match backend endpoints/contracts:
   `--upload`, `--task-check`, `--task-upload`, `--case-hashes`,
   `--intake-hashes`, `--report-bug`, `--my-bugs`, `--bugs`, `--maintain`,
   `--check-api`, etc.
5. Build pipeline: `cli/build.mjs` bundles CLI + embedded Python task check to
   `cli/dist/craftly.mjs`; frontend build copies it to public output; tests in
   `cli/tests` and `tools/scripts/cli-build.checks.mjs` updated path.
6. Update all docs/prompts that tell contributors to run `node craftly.mjs`.
7. Destroy any CLI code path that reads `VITE_SUPABASE_*` or constructs
   Supabase function URLs.

### Acceptance gate

- CLI works against a local backend and production-like backend only.
- CLI bundle contains no Supabase URL/key derivation.
- CLI build check tests upload/task/hash/report-bug flows.

---

## Phase 7 — Decommission old paths and documentation

- Delete frontend `src/lib/supabase.ts`, all Supabase `.from/.rpc/.auth/
  .storage/.channel` code, and `@supabase/supabase-js` dependency.
- Delete `backend/` legacy proxies and `supabase/functions/` once all handlers
  are ported and no scheduled job/listener calls them.
- Remove old root `scripts/` files after move; update all references.
- Remove `VITE_SUPABASE_*` from `.env.example`, README, runbooks, GitHub
  workflows, Vercel config; replace with `VITE_API_URL`,
  `DATABASE_URL`/server secrets in backend `.env.example`.
- Update `AGENTS.md` and all mirrors with final architecture and skill link.
- Update CI:
  - add backend test job;
  - add architecture check job (or fold into `gate`);
  - add frontend build + CLI build;
  - keep `python`, `sync`, `schema`;
  - scan frontend bundle for secrets/Supabase strings.
- Run full verification plus manual smoke: sign-in, sign-up approval, upload
  ZIP (browser + CLI), archive download, leaderboard, profile/avatar, conduct,
  department, chat message/file/call, meeting create/join/record, notifications,
  review action, training export, task upload/review/runner, feedback.
- Rotate all keys and confirm monitored logs show no direct client DB traffic.

### Final definition of done

```text
- architecture.checks.mjs passes with EMPTY baseline
- 0 @supabase imports in frontend/
- 0 .from/.rpc/.auth/.storage/.channel/functions-v1 in frontend/
- 0 VITE_SUPABASE_* references in frontend/.env/docs build
- root src/ no longer exists; layers live in frontend/ backend/ database/ cli/
- every backend module follows route/controller/service/interface/validation
- every async controller uses catchAsync/sendResponse/AppError; no repeated
  try/catch boilerplate; all list endpoints use queryBuilder whitelist config
- shared helpers cover validation, pickFields, transactions, authz, storage,
  audit, retry, logging, config, job runner; no process.env outside config
- database schema is split in database/schema/*.sql fragments; schema.sql is
  generated by tools/scripts/build-schema.mjs; every logical change has one
  migration; generated/migration/apply checks pass
- frontend follows api/hooks/components/modules/types/validation/providers/
  routes/utils/lib structure; server state uses TanStack Query, global client/
  UI state uses small Zustand domain stores, React Context is only for
  providers/theme/QueryClient; no server data duplicated in Zustand and no
  sensitive state persisted
- frontend/backend/contracts/helper/query-builder/auth/schema tests cover every
  changed code path; no skipped/missing tests; local staging only, no production
  test data
- live safety followed: no production secrets in code/logs/tests, no applied
  migration edits, backup/expand-contract/rollback plan verified for schema
  changes, old paths removed only after safe observation
- CLI is an HTTP-only client in cli/
- database has backend-only roles/credentials and RLS defense-in-depth
- all CI green: typecheck, build, gate, python, sync, schema, architecture,
  backend tests, frontend tests
- every todo-checklist item is ticked/recorded in migration-status; each item
  was completed/tested/verified/committed/pushed one at a time
- docs/decisions/0056-backed-by-api.md + docs/architecture/* + working
  agreement + skill committed
```

---

## Risk register and safeguards

| Risk | Safeguard |
| --- | --- |
| Auth/MFA/passkey/recovery breakage | Migrate auth first with contract tests; keep detailed tests for Turnstile, held signups, aal2, recovery; stage behind env switch; no concurrent behavior changes |
| Upload/data loss during migration | Keep existing backend edge handlers until backend route parity; compare receipts/DB rows in staging; pre-signed upload flow tested with retry; keep recovery jobs |
| RLS/`auth.uid()` behavior changes | Pass server-side user-scoped client/JWT for existing policies; add RLS integration tests before/after; admin operations use explicit system path after role check |
| Chat/calls/meetings E2E broken | Never move keys/plaintext to backend; only move signaling/API/storage metadata; retain WebCrypto tests; test browser-to-browser flow |
| Realtime replacement regressions | Keep polling fallback; implement SSE/WS behind endpoint; verify reconnect/auth expiry; remove old channel last |
| Huge folder move merge conflicts | Do mechanical move in isolated commit with `git mv`; announce freeze; no behavior edits in same commit |
| Performance/cold starts/upload limits | Backend on Node 26 with streaming/body limits matching current sizes; load test local staging; keep rate limits and backpressure in backend |
| Secret leakage | Backend config validates env; CI/bundle scan; `.gitignore`; rotate keys; CSP allowlist; no service role in frontend; never paste production secrets into AI prompts/logs/tests |
| Scope explosion / "big rewrite" | One domain slice per PR/commit; never all changes at once; finish/test/commit/push/tick one checklist item before the next; architecture baseline ratchets down; feature work touching unmigrated domain must add backend route rather than new Supabase call |
| Broken partial work when AI runs out of quota/context | Non-Mahmud contributors require enough paid AI quota/context for the whole item; stop before editing if close to limit; never leave half-migrated slice; Mahmud-only production authority |
| AI mixes reference projects into Craftly | References are style-only; never copy Next.js/Prisma/auth/env/domain assumptions; Craftly SQL/cookie sessions/Vite/docs win; if tool docs conflict, `AGENTS.md` wins |
| Context overload / state bugs | TanStack Query for server state, Zustand small domain stores for global client/UI state, Context only for providers; no duplicated server state; reset stores/query cache on sign-out; tests for every hook/store/component |
| Missing or shallow tests | Tests required for every code change; route matrix + query-builder operators/escaping/pagination + transaction rollback + frontend behavior + regression tests + schema checks; no skipped/failing tests |

## Suggested first implementation PRs

1. **PR 1 (guardrail):** add `tools/checks/architecture.checks.mjs` and
   `architecture-baseline.json`; wire into CI. (ADR, architecture docs, skill,
   and agent-rule updates already exist.)
2. **PR 2 (mechanical layout):** create workspaces, split `database/schema/*.sql`
   fragments + `build-schema.mjs`, and `git mv` frontend/CLI/tools/database;
   update CI/build/docs. No behavior change.
3. **PR 3 (backend skeleton + shared helpers + state/test foundation):**
   Express app, config, middleware, `catchAsync`/`AppError`/`sendResponse`/
   `validateRequest`/`pagination`/`pickFields`, `queryBuilder`, `withTransaction`,
   authz/storage/audit/retry/logger adapters, health endpoint, Vitest/Supertest/
   RTL/MSW test setup, TanStack Query + Zustand providers/store pattern, root
   scripts.
4. **PR 4 (auth boundary):** auth/mfa/passkey backend routes + frontend auth
   hooks/provider + cookies/CSRF; remove `supabase.auth` from frontend.
5. **PR 5 (first slice):** profile/workspace read endpoints + frontend api/hooks
   migration; baseline count reduced.
6. Continue one slice group at a time; do not start the next item until the
   current one is tested, committed, pushed, and its checklist box is ticked.
