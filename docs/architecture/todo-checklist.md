# Implementation To-Do Checklist — One Small Change at a Time

> This is the execution checklist for the [migration roadmap](migration-roadmap.md)
> and the coding rules in [`backend-conventions.md`](backend-conventions.md),
> [`frontend-conventions.md`](frontend-conventions.md), and
> [`working-agreement.md`](working-agreement.md). Nothing here has been
> implemented yet; this file tells contributors the exact order so small fixes
> are not forgotten.
>
> **How to use**
>
> - **Do not make all changes at once.** Work top to bottom, one checklist item
>   at a time. Do not start the next item until the current one is implemented,
>   tested, verified, committed, pushed, and ticked here. Do not start a later
>   phase while an earlier phase's gate is red.
> - **One item = one separate commit/PR.** Never mix two checklist items, or a
>   folder move, refactor, behavior change, dependency upgrade, or migration in
>   one batch.
> - **Mahmud is the maintainer** and only person who may authorize production
>   access/deploys/schema/secret changes. If you are not Mahmud, do not start an
>   item unless you have enough AI plan/quota/context to finish it completely,
>   including tests and verification. If the limit is close, stop before editing;
>   never leave a half-finished slice.
> - **Claude/Gemini/other tools:** read `AGENTS.md`, the skill,
>   `working-agreement.md`, and this next item at the start of every session.
>   Print the compliance check, git status, next item ID/title, files, tests and
>   risks; do not rely on previous-session memory.
> - Tick the box in the same commit that completes it and add a one-line note
>   in `docs/architecture/migration-status.md` (create that status file in 0.6).
> - On every task: run and print the compliance gate from `AGENTS.md` first,
>   run all affected tests, inspect `git status`/`git diff`, and update docs in
>   the same commit. Rebase on latest `origin/main` before pushing; never commit
>   unrelated dirty files such as `package-lock.json`.
> - If a task turns out to be bigger than one commit, split it and add the
>   sub-items here before continuing.
> - **Never** mark a task done by adding a new direct Supabase/database call in
>   `frontend/` or `cli/`.

---

## 0. Environment and baseline (do this first)

- [ ] **0.0 Operator and AI-limit check.** Confirm whether you are Mahmud
      (maintainer) or another contributor. If not Mahmud, confirm you have
      enough AI plan/quota/context to complete the entire next checklist item
      plus tests/verification. If the limit is close, stop before editing. Never
      paste production secrets into AI prompts/logs/tests; use local staging.
- [ ] **0.1 Run the compliance gate** exactly as written in `AGENTS.md`; record
      Pass/Fail for Toolchain, Documentation, and File size.
- [ ] **0.2 Fix local Node to 26.x** (`nvm use` / `.nvmrc`); confirm
      `node -v` is 26.x.
- [ ] **0.3 Reinstall dependencies from the lockfile** with `npm ci`; confirm
      `package.json` and `package-lock.json` are clean afterwards.
- [x] **0.4 Upgrade the outdated `@fontsource*` packages** to the latest
      compatible versions in one dependency-only commit; run typecheck/build.
- [ ] **0.5 Confirm all six existing CI checks pass locally**:
      `npm run typecheck`, `npm run build`, `npm run test:gate`,
      `npm run test:sync`, `(cd static-suite && python -m unittest discover -v)`,
      and local staging (`scripts/local-staging/up.sh` + newest migration twice).
- [ ] **0.6 Create `docs/architecture/migration-status.md`** with: current
      phase, completed items, next item, open decisions, and the live
      direct-access count table (per file). Link it from
      `docs/architecture/README.md`.
- [ ] **0.7 Confirm the recorded decisions** in
      `docs/decisions/0056-backed-by-api.md` (Vite kept, standalone Node 26
      Express 5 backend, HttpOnly cookie sessions, signed storage URLs, keep
      SQL/functions without a Prisma rewrite). If the maintainer changes one,
      write a new ADR before coding against it.
- [ ] **0.8 Record the initial metric counts** in migration-status:
      files importing `lib/supabase`, `.from(` count, `.rpc(` count, `.auth`
      count, `.storage` count, `.channel(` count, `/functions/v1/` count,
      service files, schema/migration counts.
- [ ] **0.9 Verify no secrets, `.env*`, `.local/`, or `dist/` are tracked**
      (`git status`, `git ls-files` scan).
- [ ] **0.10 Commit 0.x separately from all later work.**

---

## 1. Phase 0 — Architecture guardrail tooling (remaining work)

The ADR, architecture docs, skill, and agent rules already exist. Finish the
automated guardrail before moving code:

- [ ] **1.1 Add the architecture checker** at
      `tools/checks/architecture.checks.mjs`. It must scan current source
      locations (`src/`, `scripts/`) and future target paths (`frontend/`,
      `backend/`, `cli/`), and fail on:
  - frontend imports of `@supabase/supabase-js`, `pg`, `@prisma/client`, or any
    DB driver;
  - `VITE_SUPABASE_` env references in frontend source/config;
  - `.from(`, `.rpc(`, `.auth`, `.storage`, `.channel(`, `functions/v1/`, or
    `*.supabase.co` in frontend source (allowlisted baseline only);
  - direct DB imports or database URLs in CLI source;
  - controllers/routes importing the DB client or containing SQL/raw query
    building;
  - controllers containing `try`/`catch` boilerplate instead of `catchAsync`
    (see `backend-conventions.md`);
  - backend files reading `process.env` outside `config/index.ts` and
    `console.log` in application code (once backend exists);
  - any layer importing another app's internal source; only
    `@craftly/contracts` or HTTP API is allowed;
  - schema files not imported into `schema.sql`, or `schema.sql` modified
    without regenerating from fragments (checked once `database/` exists in
    2.5.3–2.5.5);
  - file-size limit >400 lines for new/edited source.
- [ ] **1.2 Add the baseline allowlist**
      `tools/checks/architecture-baseline.json` containing every current
      direct-access call/import with file path and count. It may only shrink.
      Add a test that adding a fake direct Supabase import fails the checker.
- [ ] **1.3 Wire `npm run check:architecture`** in `package.json` and add it to
      the `gate` CI job (or its own CI job).
- [ ] **1.4 Add checker unit tests**: all forbidden patterns fail; baseline
      entries disappear once fixed; new file with a violation fails; clean file
      passes; baseline increase fails.
- [ ] **1.5 Update docs/skill/AGENTS** for the new command and paths; run the
      full check suite and confirm no behavior change.
- [ ] **1.6 Do not proceed to Phase 1 until 1.1–1.5 are green.**

---

## 2. Phase 1 — Mechanical folder split and schema split (no behavior change)

- [ ] **2.1 Add npm workspaces** in root `package.json`:
      `["frontend", "backend", "cli", "contracts"]`; root scripts orchestrate
      workspaces; no business logic in root config.
- [ ] **2.2 Move frontend files with `git mv`**:
  - `src/` → `frontend/src/`, `index.html`, `vite.config.ts`,
    `tailwind.config.js`, frontend `tsconfig.json`, static assets → `frontend/`;
  - move frontend-only dependencies into `frontend/package.json`;
  - update imports/aliases/assets paths; update `vercel.json` output/root and
    CSP;
  - keep existing `src/features/*` internals temporarily; do not rewrite logic
    in this move.
- [ ] **2.3 Move CLI files with `git mv`**:
  - `scripts/craftly-corpus.mjs`, `scripts/lib/cli-*.mjs`,
    `scripts/build-cli.mjs`, CLI checks/tests → `cli/`;
  - create `cli/package.json` scripts (`build`, `test`) and
    `cli/dist/craftly.mjs` output;
  - update frontend build/public copy step; verify `craftly.mjs` still served.
- [ ] **2.4 Move tooling**:
  - `static-suite/` → `tools/static-suite/`;
  - verification/maintenance/backup scripts (`scripts/verify-corpus-sync.mjs`,
    `scripts/verify-static-upload-gate.mjs`, `scripts/prompt-release.mjs`,
    `scripts/db-backup.sh`, `scripts/uptime-check.sh`, `scripts/check-api-health.mjs`,
    `scripts/pq-check.mjs`, `scripts/lib/*.checks.mjs`, etc.) →
    `tools/scripts/` / `tools/checks/` (keep the Phase 0 architecture checker at
    `tools/checks/architecture.checks.mjs` and update its scan paths);
  - update all relative imports, npm scripts, CI paths, docs.
- [ ] **2.5 Move database and split schema**:
  - [ ] **2.5.1** Move `supabase/migrations/` → `database/migrations/`,
        `supabase/schema.sql` → generated `database/schema.sql`, and
        `scripts/local-staging/` → `database/local-staging/`.
  - [ ] **2.5.2** Create `database/schema/` fragments in dependency order:
        `00_extensions.sql`, `01_enums_and_helpers.sql`, `10_profiles.sql`,
        `20_people_departments.sql`, `30_work_workspace.sql`, `40_uploads.sql`,
        `50_review.sql`, `60_training_tasks.sql`,
        `70_chat_calls_meetings.sql`, `80_push_notifications_feedback.sql`,
        `90_cli_keys_audit.sql` (split further with numeric sub-prefixes when a
        fragment exceeds 400 lines). Keep every table, function, trigger,
        policy, index, and grant in its domain fragment.
  - [ ] **2.5.3** Create `tools/scripts/build-schema.mjs`: reads
        `database/schema/*.sql` in filename order, concatenates with a
        generated-file header, writes `database/schema.sql`; support
        `--check` mode that fails if the committed `schema.sql` differs from a
        fresh generation.
  - [ ] **2.5.4** Add npm scripts `build:schema` and `verify:schema`; add schema
        generation check (`build-schema.mjs --check`) + schema apply check +
        migration-replay/equivalence check to CI `schema` job and `test:sync`
        (or a new `schema` check); ensure generated `schema.sql` is marked
        do-not-edit.
  - [ ] **2.5.5** Update `database/local-staging/up.sh` to apply generated
        `database/schema.sql`; add a check applying all migrations to an empty
        DB and comparing the resulting table/function/policy catalogue with the
        fragment-built schema; add a check that applies the newest migration
        twice (idempotency).
  - [ ] **2.5.6** Keep `supabase/config.toml` and `supabase/functions/`
        temporarily as legacy backend; document Supabase CLI path handling so
        there are not two hand-maintained migration copies.
  - [ ] **2.5.7** Verify the generated `schema.sql` is identical in behavior
        to the previous file (same objects), then remove the old single
        hand-edited workflow.
- [ ] **2.6 Move CLI/tooling docs and paths** in README, AGENTS, mirrors,
      runbooks, workflows and scripts. Update all relative paths.
- [ ] **2.7 Create `contracts/` package** (`@craftly/contracts`) with
      `src/common.ts` shared Zod primitives (`zUuid`, `zIsoDate`,
      `zPaginationQuery`, `zIdParam`) and `src/index.ts`. No React/Express/DB
      imports.
- [ ] **2.8 Add minimal `backend/` scaffold** (`package.json`, `tsconfig.json`,
      unused build/typecheck script) — no routes yet.
- [ ] **2.9 Update CI workflows** for workspaces: `typecheck`, `build` (web +
      CLI + backend as available), `gate`, `python` (now
      `tools/static-suite`), `sync`, `schema`, and architecture check.
- [ ] **2.10 Full verification:** all checks green from new paths; app behavior
      and CLI output unchanged; `git mv` used for history; commit only the
      move.

---

## 3. Phase 2 — Backend foundation and shared helpers

Build the reusable pieces **before** any domain module uses them. Each helper
gets unit tests before the first consumer.

- [ ] **3.1 Backend package setup**: `backend/package.json` (Node 26 engine),
      `tsconfig.json`, dependencies (`express@5`, `cookie-parser`, `cors`,
      `zod`, `http-status`, server-only DB client, logger), dev scripts
      (`dev`, `build`, `start`, `typecheck`, `test`). Pin versions via lockfile.
- [ ] **3.2 Config**: `backend/src/app/config/index.ts` reads **all**
      `process.env` through a validated Zod schema; `backend/.env.example` lists
      server-only keys with descriptions and no real secrets; tests prove
      missing required values fail fast and secrets are never logged.
- [ ] **3.3 Logger + request ID**: `lib/logger.ts` and
      `middleware/requestId.ts`; request ID accepted/generated, attached to
      response and logs; no `console.log` in app code.
- [ ] **3.4 `AppError`**: `utils/AppError.ts` with HTTP status, stable error
      `code`, optional details; tests.
- [ ] **3.5 `catchAsync`**: `utils/catchAsync.ts`; forwards async rejections to
      `next`; test that rejected promises reach the error handler.
- [ ] **3.6 `sendResponse`**: `utils/sendResponse.ts` with the exact
      `{ success, statusCode, message, data, meta? }` envelope; tests.
- [ ] **3.7 Pagination helpers**: `utils/pagination.ts` — parse page/limit with
      defaults (`20`) and max (`100`), reject/normalize invalid values, build
      `meta` (`page`, `limit`, `total`, `totalPages`); tests for boundaries and
      overflow.
- [ ] **3.8 `pickFields` / allowed-field helper**: `utils/pickFields.ts` prevents
      mass assignment; tests.
- [ ] **3.9 `validateRequest` middleware**: Zod validation for `body`, `query`,
      `params`; replaces request input with parsed values; returns standardized
      `400`; tests for each location and multiple issues.
- [ ] **3.10 Error handling middleware**: `globalErrorHandler.ts` and
      `notFound.ts`; map `AppError`, Zod, DB constraint codes, JSON parse,
      payload-too-large, auth errors, 404, rate limit, unknown 500; stack only
      in development; never leak SQL/secrets; tests for each mapping.
- [ ] **3.11 DB adapters**: `lib/db.ts` (system/server-only client) and
      `requestDb.ts` (per-request actor/RLS client); no `process.env` outside
      config; typed query helper; unit tests with local staging; verify
      controllers/routes cannot import them (architecture check).
- [ ] **3.12 Transaction helper**: `lib/transaction.ts` (`withTransaction`);
      passes one client through all statements; rolls back on error; tests.
- [ ] **3.13 Query builder**: `lib/queryBuilder.ts`:
  - [ ] whitelist config for filterable/searchable/sortable/selectable fields
        and allowed joins;
  - [ ] parameterized SQL placeholders only; operators (`eq`, `in`, `gte`,
        `lte`, `ilike`) documented in JSDoc;
  - [ ] search escaping for `%`/`_`; optional full-text search hook;
  - [ ] sort whitelist with `asc`/`desc` only and stable `id` tie-breaker;
  - [ ] page/offset pagination and optional cursor helper;
  - [ ] max limit and count query; no arbitrary identifiers from request;
  - [ ] accepted query syntax documented (`page`, `limit`, `search`, `sortBy`,
        `sortOrder`, `filter[field][op]`) and example whitelist config added to
        `backend-conventions.md`;
  - [ ] unit tests: every operator, invalid field/operator/order, wildcard
        escaping, pagination boundaries, injection-shaped strings, default
        sort, tie-breaker, empty filters, count/meta.
- [ ] **3.14 Shared authz and adapters** (each adapter has a small interface and
      tests/mocks; no provider calls spread through modules):
  - [ ] **3.14.1** `lib/authz.ts` — `assertRole`, `assertOwner`, policy
        helpers; tests for admin/member/owner/unauth.
  - [ ] **3.14.2** `lib/retry.ts` — bounded retry/backoff, no retries for
        validation/auth errors; tests.
  - [ ] **3.14.3** `lib/audit.ts` — `recordAudit` helper for admin/download/
        security events; tests and no secrets logged.
  - [ ] **3.14.4** `lib/storage.ts` — bucket/path/size/type validation +
        short-lived signed URLs only (upload/download/delete/list); tests and
        path traversal rejection.
  - [ ] **3.14.5** `lib/mailer.ts`, `lib/push.ts`, `lib/supabaseAuth.ts` —
        server-only adapters; mocks for tests; no provider secrets logged.
- [ ] **3.15 Security middleware**:
  - [ ] `middleware/checkAuth.ts` (`checkAuth`, `auth(...roles)`) reading HttpOnly
        cookie or Bearer CLI key, loading user/role, rejecting blocked/held users,
        attaching typed `req.user`;
  - [ ] `middleware/cors.ts` with explicit `FRONTEND_URL` allowlist +
        `credentials: true`;
  - [ ] `middleware/csrf.ts` for cookie-authenticated mutations;
  - [ ] `middleware/rateLimit.ts` with per-route policies and `Retry-After`;
  - [ ] tests for missing/invalid/expired tokens, wrong role, cookie vs Bearer,
        CSRF failure, CORS origin rejection.
- [ ] **3.16 Health routes**: `GET /api/v1/health` (no secrets) and readiness
      check verifying DB connectivity without leaking details; tests.
- [ ] **3.17 App wiring**: `src/app.ts` middleware order (request ID, logger,
      security headers, CORS, cookies, JSON body limits, rate limiter,
      `/api/v1` routers, `notFound`, `globalErrorHandler`); `src/server.ts`
      validates config first, starts scheduler/jobs through `jobRunner`, and
      handles `SIGTERM`/`SIGINT` gracefully. No business logic in either file.
- [ ] **3.18 Test harness**: `backend/tests/helpers/` with local staging DB
      reset/seed, auth fixtures, fake storage/mail/push providers, request
      helper; add backend test command and CI job (`typecheck`, unit,
      integration).
- [ ] **3.19 Expand architecture checker** for backend rules: controllers/routes
      cannot import DB or build SQL; controllers cannot contain `try/catch`
      boilerplate; routes must use validation/auth middleware where required;
      no `process.env` outside `config/index.ts`; no `console.log` in app code;
      no hand-built `WHERE`/`ORDER BY`/`LIMIT` in services; file-size limit.
- [ ] **3.20 Run all checks**, update docs/status, commit helper groups
      separately (errors/response/pagination, query builder, middleware,
      DB/adapters). Do not batch these helper commits into one change; finish,
      verify, commit, push, and tick each item before moving on.

---

## 3B. Frontend state and test foundation (before any domain slice)

Complete these after the backend helpers and before Phase 3 domain work. Read
[`frontend-conventions.md`](frontend-conventions.md) first.

- [ ] **3.21 Add frontend foundation dependencies** in `frontend/package.json`:
      `@tanstack/react-query`, `zustand`, `vitest`, `@testing-library/react`,
      `@testing-library/jest-dom`, `jsdom`, `msw`; pin via lockfile, add
      `test`/`test:unit` scripts, and document the state/test stack. Never add
      Redux or a second state library without a new approved ADR.
- [ ] **3.22 Configure TanStack Query**: `src/providers/query.provider.tsx`
      (`QueryClientProvider`, devtools dev-only), `src/lib/queryKeys.ts` typed
      key factory, sensible per-domain defaults (no infinite `staleTime`,
      validation/auth errors not retried unnecessarily), and a test wrapper
      that creates a fresh `QueryClient` per test.
- [ ] **3.23 Define Zustand store conventions**: small domain stores under
      `src/store/<domain>.store.ts`, selector hooks, verb actions, `reset()`,
      sign-out reset wiring, and persist only non-sensitive preferences. Add
      examples for workspace/UI state; never store tokens, E2E keys, chat/
      meeting plaintext, or private file data.
- [ ] **3.24 Configure frontend tests**: Vitest + React Testing Library + MSW
      setup, test setup file, MSW handlers for `/api/v1/*`, and sample tests
      for a query hook, Zustand store action/selector/reset, and a component
      loading/success/empty/error/forbidden state. No snapshot-only tests.
- [ ] **3.25 Sign-out/reset safety test**: verify query cache clears and all
      user-scoped Zustand stores reset; verify sensitive values are not written
      to localStorage/sessionStorage/IndexedDB by stores or query persistence.
- [ ] **3.26 Expand architecture checker** for state rules: no Redux/second
      state library without approved dependency, frontend components/hooks do
      not call `apiClient`/`fetch` directly outside `api/*.api.ts`, and no
      direct server data persisted in stores (review checks/tests).
- [ ] **3.27 Update README/layers/skill/docs** with exact state folder paths,
      commands, test locations, and reset behavior; run all frontend/backend/
      existing checks; commit this foundation before the first domain slice.

---

## 4. Phase 2 — Auth, session, MFA, passkeys, recovery boundary

- [ ] **4.1 Auth/session contract**: define request/response DTOs and Zod
      schemas in `contracts/src/auth.ts`; include login, signup, logout,
      refresh, me, password forgot/reset/update, Turnstile, MFA, passkeys,
      recovery codes, account recovery, held/pending-account errors.
- [ ] **4.2 `auth` module**: route/controller/service/validation/interface;
      endpoints under `/api/v1/auth/*`; controllers use `catchAsync` +
      `sendResponse`; validation via `validateRequest`; errors via `AppError`.
- [ ] **4.3 Auth adapters**: Supabase Auth server adapter in `lib/`; Turnstile
      verification adapter server-side; audit login/security events through
      `recordAudit`; never log tokens/passwords/MFA codes.
- [ ] **4.4 Sessions**: HttpOnly `accessToken`/`refreshToken` cookies (Secure,
      SameSite, rotation), CSRF protection for mutations; CLI uses Bearer keys
      (not cookies); tests for expiry/refresh/logout/CSRF.
- [ ] **4.5 MFA + verification modules**: TOTP enroll/challenge/verify/unenroll
      and factors; passkeys, recovery codes, account recovery waiting rules;
      preserve `aal2` admin requirement and existing SQL rules; port logic
      from `account-signup`, `account-verify`, and mfa helpers; do not
      reimplement cryptography or weaken recovery rules.
- [ ] **4.6 Frontend auth boundary**:
  - [ ] `src/lib/apiClient.ts` (ofetch/fetch, `VITE_API_URL`, credentials
        include, CSRF header handling, error mapping);
  - [ ] `src/api/auth.api.ts` + `src/hooks/auth.hook.ts` +
        `src/providers/auth.provider.tsx` (TanStack Query auth bootstrap;
        session comes from backend HttpOnly cookies, never JS-readable tokens);
  - [ ] `src/components/auth/` guards/loading/access-denied;
  - [ ] `src/validation/auth.validation.ts`;
  - [ ] rewrite/delete old `context/AuthContext.tsx`,
        `features/auth/auth.service.ts`, `mfa/mfa.service.ts`,
        `mfa/verification.service.ts` direct Supabase auth; do not turn
        `AuthContext` into a general store; use small Zustand UI flags only if
        needed;
  - [ ] preserve held-signup/pending-approval messages, MFA gate, passkey and
        recovery UI flows.
- [ ] **4.7 Remove `supabase.auth` from frontend**; lower baseline; verify
      browser network only hits backend `/api/v1/*`.
- [ ] **4.8 Tests**: backend integration for each auth route (success, 400,
      401, 403, held account, CSRF, MFA/passkey/recovery); frontend hook/store/
      component tests for auth states (loading/success/error/forbidden/MFA/
      recovery), not only smoke; architecture check zero
      `@supabase/supabase-js` / `supabase.auth` in frontend.
- [ ] **4.9 Update docs/status/AGENTS/skill**; commit auth separately from
      later domains, after tests and checks pass.

---

## 5. Phase 3 — Domain-by-domain API migration

### 5.0 Standard slice playbook — do all 13 steps for every domain

- [ ] **S1** List every table/RPC/storage/realtime/edge-function call the
      domain makes today; list endpoints, roles, ownership rules, and inputs.
- [ ] **S2** Add request/response DTOs + Zod schemas in
      `contracts/src/<domain>.ts`.
- [ ] **S3** Create `backend/src/app/module/<domain>/` with
      `<domain>.route.ts`, `.controller.ts`, `.service.ts`, `.validation.ts`,
      `.interface.ts` (and split sub-routers if >400 lines).
- [ ] **S4** Route only middleware + controller; every async controller wrapped
      in `catchAsync`; no repeated `try/catch`; use `AppError`/`sendResponse`.
- [ ] **S5** All list/search/filter/sort/pagination endpoints use
      `queryBuilder` or an explicit whitelist config; never hand-build query
      strings; enforce max limit and stable sort; add indexes for filter/sort/
      search fields if missing and verify with `EXPLAIN` on local staging.
- [ ] **S6** All writes validate input, pick allowed fields (`pickFields`),
      check authz/ownership in backend, use `withTransaction` where multiple
      writes must be atomic, and return the standard envelope. If schema
      changes, edit `database/schema/<domain>.sql`, add one migration,
      regenerate `database/schema.sql`, and pass schema checks. Reuse shared
      helpers instead of adding local catch/response/retry/auth boilerplate.
- [ ] **S7** Backend integration tests: success, validation 400, unauthenticated
      401, forbidden 403 (including admin-only and ownership tests), not-found
      404, conflict 409 where applicable, pagination/filter/sort tests for
      list endpoints.
- [ ] **S8** Frontend: add `src/api/<domain>.api.ts` (only caller of
      `apiClient`), `src/hooks/<domain>.hook.ts` (TanStack Query), and
      `src/store/<domain>.store.ts` only if global client/UI state is needed
      (never server data); move UI to `src/components/modules/<domain>/`, add
      `src/validation/<domain>.validation.ts` if forms exist, and move types to
      `src/types/` or import contracts.
- [ ] **S9** CLI: update/remove any CLI code that called the old path; if CLI
      needs this domain, add the endpoint client call in `cli/src/`.
- [ ] **S10** Delete the old `*.service.ts` direct Supabase/direct edge-function
      code and any parallel copy only after the new path is verified in
      staging and, where practical, behind a safe cutover; remove unused
      imports/dependencies. Do not delete old production paths in the same
      deploy that first introduces the replacement.
- [ ] **S11** Remove the domain's entries from
      `architecture-baseline.json` (only downwards), run architecture check,
      backend route matrix/helper/query-builder tests, frontend hook/store/
      component tests, typecheck/build/py/schema checks.
- [ ] **S12** Update `domain-mapping.md`, `migration-status.md`, docs and
      AGENTS/skill if conventions changed; tick this checklist; commit one
      slice at a time only after it is complete and verified.
- [ ] **S13** Live-safety verification: no production testing/secrets; existing
      request/response/error behavior checked against staging fixtures; rollback
      or forward-fix plan written; post-deploy health/smoke checks listed. Stop
      and ask if any risk is unclear.

### 5.1 Ordered slice queue (do not skip ahead without a reason)

#### Group A — read-heavy / first proof

- [ ] **5.1** `profile` + account profile (`api/profile.api.ts`,
      `hooks/profile.hook.ts`; avatar signed upload via `lib/storage.ts`).
- [ ] **5.2** `workspace` home/today (`workspace_today` RPC behind service;
      counts only, no scores; reuse `queryBuilder` for work lists).
- [ ] **5.3** `people` directory and member detail reads.
- [ ] **5.4** `departments` reads (membership from `org_members`, never
      `profiles.department`; special-unit visibility rules preserved).
- [ ] **5.5** `notifications` inbox read/read-state endpoints (and prepare push
      adapter for Phase 4; replace edge inbox calls later).
- [ ] **5.6** `leaderboard` contributors/list endpoints (no direct
      `corpus-upload` call).
- [ ] **5.7** `subjects`, `handbooks`, `drafts` read endpoints (drafts hidden
      from non-admin as today; handbook content model stays safe, no HTML
      injection).
- [ ] **5.8** `review` read endpoints (queue, case, priority data, coaching,
      contributor feedback) with admin role middleware; `training` preview
      reads.
- [ ] **5.9** `signups` pending list/status reads (replace `signups.live.ts`
      realtime with backend live endpoint in Phase 4; keep count consistent).
- [ ] **5.10** app bootstrap/user profile/current-role reads (`/api/v1/auth/me`,
      `/api/v1/me` or documented profile route).

#### Group B — writes and admin actions

- [ ] **5.11** `conduct` status/sign/admin text (signing state transitions in
      service, audit/notifications preserved).
- [ ] **5.12** `handbooks` versions/edit/publish; `drafts` publish/create;
      `subjects` admin changes (admin-only backend checks; transactional list
      updates).
- [ ] **5.13** `feedback` report create, screenshot signed upload, admin inbox,
      resolve (deleting objects via storage helper; `feedback_trash` behavior
      preserved; server-only service key).
- [ ] **5.14** `signups` approve/decline decisions (`decide_signup_request`
      rules, auth-level hold behavior, notifications; no direct table writes).
- [ ] **5.15** `workspace` work entries, lists, leave requests, approvals
      (`my_upload_days`, `org_approvers` rules; empty list NOT converted to
      NULL; transactions for list changes).
- [ ] **5.16** `people` and `profile` writes, position/role changes via
      backend helpers and existing `SECURITY DEFINER` functions; avatar upload.
- [ ] **5.17** `review` actions: submit review, disputes, gold, priority,
      coaching edits, feedback; admin checks; gate-flag enforcement on approve.
- [ ] **5.18** `training` selection/policy save, freeze/export manifest
      endpoints (port `corpus-cli/training.ts` logic; server computes preview).
- [ ] **5.19** `tasks` contributor upload/list, admin package/list/review,
      validation queue claim/report, custody sweep (signed storage, R2 private
      prefixes; OIDC verification server-side; own-upload review rule).
- [ ] **5.20** `cli` keys create/list/revoke/delete (upload-only vs admin scope,
      expiry preserved) and bug reports create/list; never return raw key
      except on creation.
- [ ] **5.21** `audit` workbench reference data and audit read APIs (reuse
      `recordAudit` for new events).
- [ ] **5.22** Any remaining small reads/writes discovered by searching
      `src/features/` for `.from(`, `.rpc(`, `.storage`, `.auth`, edge calls;
      migrate one endpoint at a time, no new direct calls.

#### Group C — uploads and R12 pipeline (highest risk, do carefully)

- [ ] **5.23** Upload contracts + query builder config: upload list filters
      (status, dataset, contributor, date), search, sort whitelist, pagination
      meta; tests.
- [ ] **5.24** Upload staging/presign endpoint: backend validates auth/size/
      quota before issuing short-lived signed upload URL (request body/size
      limits enforced before buffering); browser uploads bytes only to signed
      storage host; no DB/bucket credentials in browser; enforce upload size
      range (200–800 KB) and admin-only signed bypass rules.
- [ ] **5.25** Upload finalize/commit endpoints: backend verifies object,
      screens/validates R12 server-side, writes via existing RPCs in service,
      handles duplicate/backpressure/retry/atomic failure classes; idempotent
      requests.
- [ ] **5.26** Direct API/CLI ZIP upload endpoint in three stages matching
      current `api_zip_body` / `api_zip_screen` / `api_zip_publish`; scoped
      CLI-key middleware; admin-only bypass rules preserved.
- [ ] **5.27** Upload list/detail/download link/bulk download/delete/restore/
      trash/permanent delete endpoints; signed URL lifetimes and audit logging
      via `recordAudit`; max bulk sizes/rate limits.
- [ ] **5.28** Upload diagnostics endpoints and auto-resolve/recording helpers;
      duplicate checks; storage/index audit/reconciliation endpoints admin-only.
- [ ] **5.29** R12 server validation/screening/receipts: port/import existing
      TS validator, note fields, quote sources, text hygiene, sealed, intake
      contract, replay, own-check, case shape, checker stamp, case hashes/
      intake hashes; keep Python reference sync checks green; server is source
      of truth.
- [ ] **5.30** Upload background jobs ported to `backend/src/app/jobs/`:
      staged upload recovery, server screen, diagnostics auto-resolve sweep,
      intake hash sweep, duplicate/index updates; tests/idempotency/timeouts.
- [ ] **5.31** Port `corpus-api` and `corpus-cli` routes/actions behind
      `/api/v1` with API-key scoped auth and rate limits; update CLI client.
- [ ] **5.32** Port `corpus-upload` shared logic/tests and run migration parity
      tests against local staging; remove new dependency on old edge routes.
- [ ] **5.33** Frontend upload slice: `api/uploads.api.ts`,
      `hooks/uploads.hook.ts`, `components/modules/uploads/`; move upload
      queue/prep/backpressure to backend errors/retries; remove direct
      Supabase storage/upload calls and direct RPCs from `R12MixCard`/`
      UploadZone`.
- [ ] **5.34** Retire upload baseline entries and verify `architecture.checks`
      sees no upload direct access.

#### Group D — chat, files, calls, meetings, realtime, push

- [ ] **5.35** `chat` module: conversations, messages (ciphertext only),
      read state, reactions/edits/marks, groups, keys metadata; server never
      logs/stores plaintext or keys; sync checks for chat E2E crypto stay green.
- [ ] **5.36** `chatFiles` module: file metadata, signed upload/download
      sessions, size limits, server sees no plaintext/keys; private storage
      access via backend only.
- [ ] **5.37** `calls` module: signaling/session metadata, ICE/token endpoint
      via backend; WebRTC media stays browser-to-browser/encrypted per existing
      ADRs; preserve `room/meetKey.ts`/frame lock rules.
- [ ] **5.38** `meetings` module: room/session metadata, join/leave/signaling,
      record announcement/history; never send media session ids/keys/notes text
      to logs; Cloudflare SFU media exceptions documented; browser recording
      worker stays browser-only.
- [ ] **5.39** Realtime: backend `GET /api/v1/live` SSE (or WebSocket) with
      cookie auth; backend listens via Postgres `LISTEN/NOTIFY` or
      change-marker poller; reconnect/backoff/auth-expiry handling; replace
      `src/lib/live.ts` and `signups.live.ts`; keep `src/lib/poll.ts` polling
      backend endpoints only; remove all frontend Supabase channels.
- [ ] **5.40** Push/notifications backend: subscription endpoints, VAPID send
      via `lib/push`, inbox notification storage/read endpoints; port
      `prompt-push` inbox/signup/health/review-report routes; service worker
      registration only from frontend; remove direct `prompt-push` fetches.
- [ ] **5.41** `meetings` record/related jobs, calls, chat files tests;
      remove old chat/meetings edge-function calls from frontend after parity.

---

## 6. Phase 4 — Storage, jobs, scheduler, and operational cutover

- [ ] **6.1 Storage adapter hardening**: backend is sole holder of Supabase
      Storage service keys and R2 keys; signed URL helper supports upload,
      download, delete, list, avatars, feedback screenshots, task packages;
      validate bucket/key/size/type; never trust client paths.
- [ ] **6.2 Storage lifecycle**: move/keep buckets private; remove browser
      bucket write/list/read policies after signed-URL cutover; test that old
      direct storage requests are refused.
- [ ] **6.3 Background jobs catalogue**: list every current pg_cron/edge job
      (upload recovery, server screen, diagnostics sweep, intake hash sweep,
      R2 offload/storage sweep, R2 vault, ops health watchdog, signup notice,
      review weekly report, task custody/runner callbacks, cleanup jobs),
      owner, schedule, env secrets, timeout, idempotency key.
- [ ] **6.4 Port each job through `jobRunner`** with timeout/retry/logging/
      dry-run tests; keep existing schedules until parity verified.
- [ ] **6.5 Scheduler wiring**: start scheduler/worker in `server.ts` (or
      separate worker entrypoint using same code); ensure process restart does
      not double-run locked jobs; graceful shutdown.
- [ ] **6.6 Migrate pg_cron external HTTP callbacks** to internal backend jobs
      or server-only internal endpoints; keep pure SQL maintenance jobs in DB;
      document remaining SQL crons.
- [ ] **6.7 GitHub Actions task runner** calls backend OIDC-verified endpoint;
      test token verification locally with fixtures/mocks.
- [ ] **6.8 Push notifications/send flow** fully via backend; verify no
      `prompt-push` edge URL remains in frontend or service worker.
- [ ] **6.9 Update `vercel.json` CSP** `connect-src` to allow only self,
      backend API origin, signed storage host if used, Turnstile, WebRTC/SFU
      media endpoints, push endpoints; remove Supabase origins after cutover.
- [ ] **6.10 Run full load/upload burst tests** on local staging
      (`database/local-staging/load-test.py` / `workspace-load.sh`) and
      verify limits/backpressure still work.
- [ ] **6.11 Write and verify the live cutover plan** before any production
      deploy: backup confirmation, expand-contract order, backward-compatible
      old/new paths, feature flag/canary where practical, rollback or
      forward-fix plan, post-deploy health/smoke checks, and an explicit
      Mahmud approval step. Never test against production; stop if any step is
      unclear or destructive.

---

## 7. Phase 5 — Database hardening and key cutover

- [ ] **7.1 Define DB roles**: backend app runtime role with least-privilege
      grants, explicit system/admin role only for backend jobs/admin paths,
      keep `craftly_backup` read-only. Put grants in `database/schema/`
      fragment and a migration.
- [ ] **7.2 Backend DB credentials** come only from backend env/secret store;
      no `DATABASE_URL`/service key/R2 key in frontend build, public env, or Git.
- [ ] **7.3 Actor/RLS model tests**: request-scoped client preserves
      `auth.uid()` behavior for existing policies/RPCs; explicit system client
      only after backend role/ownership checks; add table-driven forbidden-access
      tests (member vs admin vs unauth).
- [ ] **7.4 Schema security hygiene**: audit `SECURITY DEFINER` functions
      (`search_path`, execute grants, public exposure), enable RLS on
      user-facing tables, verify policies default-deny; keep schema fragments +
      generated `schema.sql` + sync check updated.
- [ ] **7.5 Revoke direct browser database access**: revoke `anon`/
      `authenticated` grants on application tables/functions no longer needed;
      disable/restrict exposed PostgREST endpoints to backend-only roles;
      remove browser storage bucket policies after signed-URL cutover.
- [ ] **7.6 Remove `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`** from
      `.env.example`, Vercel public env, frontend build config, README/runbooks
      and workflows; replace with `VITE_API_URL` and backend env.
- [ ] **7.7 Bundle scan check** in CI: built frontend contains no
      `SUPABASE`, service-role/JWT/secrets, Supabase URL, or direct DB origin;
      `vercel.json` CSP has no Supabase origin.
- [ ] **7.8 Rotate keys** after cutover (anon, service role, any DB keys);
      verify old browser credentials/requests fail; monitor logs for no
      direct client DB traffic.
- [ ] **7.9 Update local staging and backup scripts** for new roles/grants;
      run schema CI job and backup restore test.
- [ ] **7.10 Production schema-change safety rehearsal** on staging: confirm
      fresh backup, expand-contract migration order, old-client compatibility,
      no dangerous locks, rollback/forward-fix steps, and post-deploy health
      checks. Applied migrations are never edited; credentials/keys never enter
      prompts, logs, tests, or commits.

---

## 8. Phase 6 — CLI full separation and contract alignment

- [ ] **8.1 Move remaining CLI source to `cli/src/`**: commands (`upload`,
      `task`, `case-hashes`, `intake-hashes`, `report-bug`, `maintain`,
      `doctor`, `check-api`), lib (`api-client`, config, zip, upload,
      busy-retry, case-hashes, tasks), tests, build config.
- [ ] **8.2 Remove CLI API/Supabase URL derivation**: `cli/src/lib/api-client.mjs`
      calls only `CRAFTLY_API_URL` (alias `CRAFTLY_CORPUS_URL` if needed);
      auth via `CRAFTLY_CLI_KEY` Bearer; never read `VITE_SUPABASE_*` or
      `DATABASE_URL`; CLI isolates errors/retries per existing UX.
- [ ] **8.3 Align CLI commands with backend endpoints/contracts**:
      `--upload`, `--signed`, `--task-check`, `--task-upload`,
      `--case-hashes`, `--intake-hashes`, `--report-bug`, `--my-bugs`,
      `--bugs`, `--maintain`, `--check-api`; update CLI help/docs/prompt
      references; verify upload-only key scope.
- [ ] **8.4 Build `cli/dist/craftly.mjs`** with embedded Python task check;
      frontend serves `/craftly.mjs`; update `scripts/lib/cli-build.checks.mjs`
      path/assertions; test both clone and downloaded bundle.
- [ ] **8.5 CLI tests**: upload success/failure/diagnostics, task upload/check,
      hashes, bug report, busy retry, missing file, network error, expired/
      revoked key; no Supabase URL/key in bundle.
- [ ] **8.6 Remove obsolete CLI files/scripts** from `tools/scripts/`; update
      all docs/README/runbooks/prompts that mention `scripts/craftly-corpus.mjs`
      or old edge action URLs.

---

## 9. Phase 7 — Decommission old paths and final verification

- [ ] **9.1 Delete frontend direct Supabase code**:
      `frontend/src/lib/supabase.ts` and all remaining `.from/.rpc/.auth/
      .storage/.channel`/`functions/v1` calls; remove `@supabase/supabase-js`
      from frontend dependencies.
- [ ] **9.2 Delete old edge functions** under `supabase/functions/` once
      grep/monitor shows no frontend/CLI/db-cron/job references; remove
      legacy `supabase/` deployment config or move remaining non-code config
      per ADR. Do not delete before parity/cutover checks pass.
- [ ] **9.3 Remove remaining legacy `src/` root folder and old single-file
      `supabase/schema.sql`/`supabase/migrations` paths**; canonical paths are
      `frontend/`, `backend/`, `database/`, `cli/`, `contracts/`, `tools/`.
- [ ] **9.4 Remove `VITE_SUPABASE_*` and old function URLs** from
      `.env.example`, README, docs/runbooks, workflows, `vercel.json`, scripts,
      tests; add `backend/.env.example` and frontend `VITE_API_URL` docs.
- [ ] **9.5 Update `AGENTS.md` + mirrors + skill + architecture docs** to
      final state: remove "migration not started" notes, remove legacy section,
      update project map/paths/commands, keep hard bans and helper rules.
- [ ] **9.6 CI final matrix**: architecture check with **empty** baseline,
      full `typecheck`, `build` (web/API/CLI), `gate`, `python`, `sync`,
      `schema` (fragments build, `schema.sql` generated check, migrations
      replay, local staging), backend tests, frontend build/bundle scan,
      CLI build/tests.
- [ ] **9.7 Cleanup scan**:
  - [ ] zero `@supabase/supabase-js` / `.from(` / `.rpc(` / `.auth` /
        `.storage` / `.channel(` / `/functions/v1/` / `*.supabase.co` in
        `frontend/` and `cli/`;
  - [ ] zero `VITE_SUPABASE_` in repo except historical ADRs/backup docs if
        explicitly marked;
  - [ ] zero `process.env` outside `backend/src/app/config` (documented
        tools/CLI exceptions);
  - [ ] zero raw SQL in controllers/routes;
  - [ ] zero repeated `try/catch` boilerplate in controllers;
  - [ ] zero source files >400 lines;
  - [ ] `database/schema.sql` equals generated output from fragments;
  - [ ] system client/service-role usage only in approved backend adapters.
- [ ] **9.8 Manual smoke test every flow end-to-end**: sign-in/sign-up
      approval/held account, MFA/passkey/recovery, upload ZIP (browser + CLI +
      API), R12 validation/replay/hashes, archive download, leaderboard,
      profile/avatar, conduct, department/people, handbooks/drafts/subjects,
      feedback, chat message/file/call/groups, meeting create/join/record,
      notifications/push, review/coaching/priority, training preview/freeze/
      export, coding task upload/review/runner, CLI bug reports.
- [ ] **9.9 Rotate all keys**, verify old browser credentials fail, monitor
      logs/alerts, update runbooks/backup restore test.
- [ ] **9.10 Post-deploy verification**: run the recorded health/smoke checks,
      confirm rollback/forward-fix readiness and backups, monitor logs for
      direct client DB traffic or secret leakage, then mark migration status
      complete; final commit with definition of done checked.

---

## 10. Per-commit micro checklist (use on every small change)

Before opening/merging any code, database, frontend, CLI, or docs change,
verify:

- [ ] **Only one checklist item is in scope.** The previous item was
      implemented, tested, verified, committed, pushed, and ticked before this
      one started. No batch/all-at-once changes.
- [ ] Operator/AI-limit rule respected: if not Mahmud, enough AI quota/context
      to finish this item and tests; no half-finished slice; no production
      access assumed.
- [ ] Compliance gate printed and passing (or only docs/test task per rules).
- [ ] No new direct DB/Supabase access in frontend/CLI; baseline only
      decreased; `npm run check:architecture` passes.
- [ ] Async controller wrapped in `catchAsync`; no new repeated `try/catch`;
      errors thrown as `AppError`; global handler formats response; `try/catch`
      only at recovery/cleanup boundaries.
- [ ] Response goes through `sendResponse`; envelope shape exact; list response
      includes correct `meta`; status codes use shared constants.
- [ ] Input validated with Zod/`validateRequest` (body/query/params); no raw
      `req.body` spread; `pickFields` used for writes; contracts updated.
- [ ] List/search/filter/sort/pagination uses `queryBuilder`/whitelist;
      parameterized SQL placeholders only; no hand-built SQL in
      services/controllers; escaped `%`/`_`; stable sort tie-breaker (`id`);
      max limit; count/meta tested; indexes exist and `EXPLAIN` checked.
- [ ] Authn/authz/ownership checked in backend using shared authz helpers;
      admin-only tested against non-admin; no role/user id trusted from client.
- [ ] DB access only in service/repository/lib; controller/route has no SQL or
      DB import; transactions use `withTransaction`; DB client import checked by
      architecture scan.
- [ ] Shared helper reused rather than copied (error, response, validation,
      auth, pagination, pickFields, query builder, transaction, storage, audit,
      retry, logging, config, jobs). If a second copy is needed, extend the
      shared helper first.
- [ ] Only `backend/src/app/config/index.ts` reads `process.env`; no
      `console.log`; no secret/token/plaintext/file content in logs or errors;
      no `any` unless documented and isolated.
- [ ] Frontend state: TanStack Query for server state, Zustand small domain
      stores for global client/UI state, Context only for providers/theme/
      QueryClient; no server data duplicated in Zustand; no Redux/second state
      library without approved ADR; user-scoped stores/query cache reset on
      sign-out; no sensitive values persisted.
- [ ] Schema change updates `database/schema/<domain>.sql` fragment (<=400
      lines), adds exactly one timestamped migration, regenerates
      `database/schema.sql` with `tools/scripts/build-schema.mjs`, and passes
      all schema checks (generated matches, empty-DB apply, migration replay
      equivalence, newest migration twice); never hand-edit generated
      `schema.sql`; no edit to applied migration.
- [ ] Live safety: no production testing/secrets in code/tests/logs/prompts;
      backup + expand-contract + rollback/forward-fix + post-deploy health
      check for production schema changes; no destructive/unclear action;
      old path removed only after safe observation.
- [ ] Tests added/updated for every changed code path: route success, 400
      validation, 401 unauth, 403 role/ownership, 404 where relevant, conflict
      409 where relevant; list pagination/filter/sort/search/escaping tests;
      query-builder/helper/auth/transaction-rollback unit tests; frontend hook/
      store/component behavior tests; regression test for bug fixes; no
      snapshot-only or skipped tests.
- [ ] Backend/frontend/CLI typecheck, build, existing tests, Python tests,
      sync/gate/schema/architecture checks pass.
- [ ] Names are meaningful domain names; no vague `data/item/temp`, no
      `@ts-ignore`/dead code/placeholders/swallowed errors; self-reviewed diff.
- [ ] File names/responsibilities/layering match docs; files <=400 lines
      (target <=300); no parallel old/direct copy left behind.
- [ ] Git sync: `git fetch origin`, rebase on `origin/main` before push,
      conflicts resolved carefully or stopped, checks re-run after rebase,
      `git status`/`git diff` inspected; only intended files staged; no dirty
      unrelated `package-lock.json`; never force-push shared branch.
- [ ] Docs/ADR/skill/status/todo checkbox updated if commands, paths, env, API
      shape, schema, or conventions changed; tick current item only after
      commit/push.
