# Target Architecture and Folder Layout

> Status: target design and contributor instruction. The repository still uses
> the pre-migration layout (`src/`, `supabase/`, `static-suite/`, `scripts/`).
> Paths below describe the destination of the [migration
> roadmap](migration-roadmap.md).

## 1. Request flow (strict)

```text
Browser user / CLI user
        │
        │ HTTPS, cookies or API key
        ▼
Frontend (UI) / CLI (terminal client)
        │
        │ HTTP only: /api/v1/*
        ▼
Backend API application
  ├─ parse request
  ├─ authenticate (cookie session or CLI key)
  ├─ authorize (role + resource ownership)
  ├─ validate (Zod + domain rules)
  ├─ rate limit / CSRF / request ID / audit
  ├─ call service → repository / DB layer
  ├─ sign storage URL if needed
  └─ return standard response envelope
        │
        │ server-only credentials
        ▼
PostgreSQL / Supabase Postgres + object storage (R2 / Supabase Storage)
```

A frontend request must never contain a database query, Supabase URL, Supabase
anon key, Supabase service key, or direct RPC name. If a feature needs data, add
a backend endpoint and a frontend `src/api/<domain>.api.ts` function.

## 2. Repository root

```text
craftly-corpus-generator/
├── frontend/                  React UI application (own package.json)
├── backend/                   Express 5 + TypeScript API (own package.json)
├── database/                  SQL schema, migrations, local staging
├── cli/                       Craftly CLI (own package.json / build)
├── contracts/                 Shared API types + Zod schemas (workspace package)
├── tools/                     Python static-suite + maintenance/verification scripts
├── docs/                      ADRs, architecture, runbooks
├── public/                    Static assets served by frontend (if not inside frontend/)
├── package.json               npm workspaces + orchestration scripts only
├── .github/workflows/         CI, deploy, backup, task runner, uptime
└── README.md
```

### Root `package.json`

Root scripts should orchestrate, not contain app logic:

```json
{
  "private": true,
  "workspaces": ["frontend", "backend", "cli", "contracts"],
  "scripts": {
    "dev:web": "npm run dev -w frontend",
    "dev:api": "npm run dev -w backend",
    "build:web": "npm run build -w frontend",
    "build:api": "npm run build -w backend",
    "build:cli": "npm run build -w cli",
    "build": "npm run build:web && npm run build:api && npm run build:cli",
    "typecheck": "npm run typecheck --workspaces --if-present",
    "test:gate": "node tools/scripts/verify-gate.mjs",
    "test:sync": "node tools/scripts/verify-corpus-sync.mjs",
    "check:architecture": "node tools/checks/architecture.checks.mjs"
  }
}
```

During migration, root scripts can temporarily delegate to the old locations so
CI stays green while folders move.

## 3. Frontend layout — mirror of PH-Healthcare-Nextjs structure

Target: `frontend/`

```text
frontend/
├── package.json
├── index.html                 (Vite SPA entry)
├── vite.config.ts
├── tsconfig.json
├── tailwind.config.js
├── public/
└── src/
    ├── api/                   one file per domain, calls backend only
    │   ├── auth.api.ts
    │   ├── uploads.api.ts
    │   ├── r12.api.ts
    │   ├── workspace.api.ts
    │   ├── chat.api.ts
    │   ├── meetings.api.ts
    │   ├── review.api.ts
    │   ├── training.api.ts
    │   ├── tasks.api.ts
    │   ├── cli.api.ts
    │   ├── feedback.api.ts
    │   ├── notifications.api.ts
    │   └── index.ts
    ├── app/                   route groups / page components
    │   ├── (public)/
    │   │   └── (authentication)/
    │   │       ├── login/page.tsx
    │   │       ├── register/page.tsx
    │   │       └── ...
    │   ├── (dashboard)/
    │   │   ├── layout.tsx      app shell / guards
    │   │   ├── home/page.tsx
    │   │   ├── work/page.tsx
    │   │   ├── department/page.tsx
    │   │   ├── people/page.tsx
    │   │   ├── chat/page.tsx
    │   │   ├── meetings/page.tsx
    │   │   ├── training/page.tsx
    │   │   ├── review/page.tsx
    │   │   ├── profile/page.tsx
    │   │   └── admin/page.tsx
    │   ├── layout.tsx          root shell/providers
    │   └── page.tsx
    ├── assets/                 SVG/logo/image imports
    ├── components/
    │   ├── auth/               AuthGuard, RoleGuard, AuthLoading, AccessDenied
    │   ├── dashboard/          AppShell, Sidebar, MobileNav
    │   ├── form/               shared form components
    │   ├── layout/             Header, Footer, public shell
    │   ├── modules/            feature-specific UI only
    │   │   ├── auth/
    │   │   ├── uploads/
    │   │   ├── r12/
    │   │   ├── workspace/
    │   │   ├── people/
    │   │   ├── departments/
    │   │   ├── conduct/
    │   │   ├── handbooks/
    │   │   ├── drafts/
    │   │   ├── subjects/
    │   │   ├── feedback/
    │   │   ├── signups/
    │   │   ├── review/
    │   │   ├── training/
    │   │   ├── tasks/
    │   │   ├── chat/
    │   │   ├── calls/
    │   │   ├── meetings/
    │   │   ├── notifications/
    │   │   ├── cli/
    │   │   ├── profile/
    │   │   ├── leaderboard/
    │   │   ├── appUpdate/
    │   │   ├── boot/
    │   │   └── install/
    │   └── ui/                 shared primitives (button, card, dialog, etc.)
    ├── hooks/                  React hooks / React Query wrappers
    │   ├── auth.hook.ts
    │   ├── uploads.hook.ts
    │   ├── workspace.hook.ts
    │   ├── chat.hook.ts
    │   └── index.ts
    ├── store/                  Zustand stores: global client/UI state only
    │   ├── workspace.store.ts
    │   ├── ui.store.ts
    │   └── review.store.ts
    ├── lib/
    │   ├── apiClient.ts        ofetch/fetch instance with credentials:"include"
    │   ├── queryKeys.ts        central typed TanStack Query key factory
    │   ├── utils.ts
    │   ├── poll.ts
    │   ├── live.ts             backend SSE/WebSocket client only
    │   ├── crypto/             browser-side E2E primitives (chat/files/calls)
    │   ├── workers/            browser workers (recording/compression)
    │   └── pwa/                service worker / push registration helpers
    ├── providers/
    │   ├── auth.provider.tsx
    │   ├── query.provider.tsx
    │   ├── theme.provider.tsx
    │   └── index.tsx
    ├── routes/                 route metadata/sections (mirror reference)
    │   ├── public.routes.ts
    │   ├── workspace.routes.ts
    │   ├── admin.routes.ts
    │   └── index.ts
    ├── types/
    │   ├── auth.type.ts
    │   ├── uploads.type.ts
    │   ├── chat.type.ts
    │   ├── user.type.ts
    │   └── index.ts
    ├── utils/                  pure client helpers only
    │   ├── format.util.ts
    │   ├── file-size.util.ts
    │   └── index.ts
    └── validation/             Zod client-side form schemas
        ├── auth.validation.ts
        ├── uploads.validation.ts
        └── index.ts
```

### Frontend rules

- `src/api/*.api.ts` is the **only** place that calls `apiClient`.
- `src/lib/apiClient.ts` is the only place that knows `VITE_API_URL`:
  ```ts
  import { ofetch } from 'ofetch';
  const apiClient = ofetch.create({
    baseURL: import.meta.env.VITE_API_URL ?? '/api/v1',
    credentials: 'include',
  });
  export default apiClient;
  ```
- `src/hooks/` wraps `src/api/` in TanStack Query `useQuery` / `useMutation`.
  Server state stays in TanStack Query; never copy API data into a store.
- `src/store/<domain>.store.ts` holds small Zustand stores for global client/UI
  state only (active section, admin view mode, panel/modal flags, selections).
  Keep selectors narrow, actions as verbs, reset every user-scoped store on
  sign-out, and never persist tokens, E2E keys, private content, or personal
  data. Do not add Redux or another state library without a new approved ADR.
- React Context is only for providers/dependency injection/theme/QueryClient;
  do not use `AuthContext` as a general application store.
- `src/components/modules/<feature>/` holds feature presentation/components;
  business API calls stay in hooks/api. Every hook/store/component behavior
  needs tests (loading/success/empty/error/forbidden/mutation/reset), using
  Vitest + React Testing Library + MSW; no snapshot-only tests.
- Test locations: co-locate `*.test.ts`/`*.test.tsx` next to source or in a
  feature `__tests__/` folder; keep behavior tests deterministic and isolated.
- `src/validation/` holds client-side Zod schemas for immediate UX feedback;
  backend repeats all validation authoritatively.
- `src/lib/crypto/` holds E2E chat/files/calls encryption. This is allowed
  browser-only code because the server must never hold plaintext/keys.
- `src/app/` route files can remain plain React components under Vite. The
  folder/route-group layout mirrors the Next.js reference without requiring a
  Next.js rewrite. If the team later chooses Next.js 16 App Router, the folder
  taxonomy is already prepared for it.
- No `src/lib/supabase.ts`, no `@supabase/supabase-js`, no `.from/.rpc/.auth/
  .storage/.channel`, no Supabase URL/key, no `VITE_SUPABASE_*`.
- No data fetching in presentational components: move to hooks/api.
- Keep files <= 400 lines (existing gate). Split by feature/domain inside
  `components/modules/` and `hooks/`.

### Current layout during migration

Until the folder move and domain slices happen, existing frontend files remain
under root `src/` and `src/features/<module>/`. The current vertical modules use
`<module>.service.ts`, `<module>.controller.ts`, `<module>.model.ts`,
`<module>.constants.ts`, `<module>.types.ts`, `components/`, and `index.ts`.
That pattern is **temporary**. Do not add new `supabase`/`.from`/`.rpc` code to
it; use the target API boundary described in this plan.

## 4. Backend layout — mirror of L2B7-Project-PH-Healthcare-Backend structure

Target: `backend/`

```text
backend/
├── package.json
├── tsconfig.json
├── .env.example
├── src/
│   ├── server.ts                     # db connect, background jobs, listen
│   ├── app.ts                        # express app, cors, cookies, routers
│   └── app/
│       ├── config/
│       │   └── index.ts              # ONLY file reading process.env
│       ├── lib/
│       │   ├── db.ts                 # server-only DB pool/client (pg or Supabase admin)
│       │   ├── requestDb.ts          # per-request actor/RLS client
│       │   ├── transaction.ts        # withTransaction helper
│       │   ├── queryBuilder.ts       # shared search/filter/sort/pagination builder
│       │   ├── authz.ts              # role/ownership policy helpers
│       │   ├── retry.ts              # bounded retry/backoff helper
│       │   ├── audit.ts              # recordAudit helper
│       │   ├── supabaseAuth.ts       # Auth Admin integration; server-only
│       │   ├── storage.ts            # Supabase Storage / R2 signing
│       │   ├── mailer.ts
│       │   ├── push.ts
│       │   ├── logger.ts
│       │   ├── queue.ts / cron.ts    # scheduled jobs
│       │   └── ...
│       ├── middleware/
│       │   ├── checkAuth.ts          # cookie/Bearer auth + auth(...roles)
│       │   ├── validateRequest.ts    # Zod body/query/params validation
│       │   ├── globalErrorHandler.ts
│       │   ├── notFound.ts
│       │   ├── csrf.ts
│       │   ├── rateLimit.ts
│       │   └── requestId.ts
│       ├── module/
│       │   ├── auth/
│       │   │   ├── auth.route.ts
│       │   │   ├── auth.controller.ts
│       │   │   ├── auth.service.ts
│       │   │   ├── auth.interface.ts
│       │   │   └── auth.validation.ts
│       │   ├── mfa/
│       │   ├── account/
│       │   ├── profile/
│       │   ├── uploads/
│       │   ├── r12/
│       │   ├── leaderboard/
│       │   ├── audit/
│       │   ├── workspace/
│       │   ├── people/
│       │   ├── departments/
│       │   ├── conduct/
│       │   ├── handbooks/
│       │   ├── drafts/
│       │   ├── subjects/
│       │   ├── feedback/
│       │   ├── signups/
│       │   ├── review/
│       │   ├── training/
│       │   ├── tasks/
│       │   ├── chat/
│       │   ├── chatFiles/
│       │   ├── calls/
│       │   ├── meetings/
│       │   ├── notifications/
│       │   ├── push/
│       │   └── cli/
│       ├── jobs/                     # scheduled/background workers
│       │   ├── uploadRecovery.ts
│       │   ├── r2Offload.ts
│       │   ├── r2Vault.ts
│       │   ├── healthWatchdog.ts
│       │   ├── signupNotices.ts
│       │   ├── reviewReport.ts
│       │   └── intakeHashSweep.ts
│       ├── templates/                # email templates (Bangla/English)
│       └── utils/
│           ├── AppError.ts
│           ├── catchAsync.ts
│           ├── sendResponse.ts
│           ├── pickFields.ts
│           ├── jwt.ts
│           └── pagination.ts
└── tests/
    ├── unit/
    └── integration/
```

### Backend module contract (every domain uses the same files)

| File | Responsibility |
| --- | --- |
| `<domain>.route.ts` | Express `Router`, method/path mapping, middleware (`auth(...roles)`, `validateRequest(schema)`) |
| `<domain>.controller.ts` | Parse req/res only; call service; `sendResponse`; no SQL/business logic |
| `<domain>.service.ts` | Business rules, authorization decisions, orchestration, transactions |
| `<domain>.validation.ts` | Zod schemas for body/query/params |
| `<domain>.interface.ts` | Domain types/interfaces used inside the module |

Additional rule: database statements/RPC calls live in a repository helper or
`src/app/lib/*` service adapter; controllers never import `db.ts` directly. For
small modules the service may call `requestDb`/`db` directly, matching the
reference structure; forbid controllers/routes from direct DB access.

### Shared helper rules — write boilerplate once

Do not copy the same catch/response/query/auth code into every module. Full
rules and examples are in [`backend-conventions.md`](backend-conventions.md).

- Async controllers are wrapped with `catchAsync` (or routes wrap them); never
  repeat `try/catch` boilerplate. Throw `AppError`; the single
  `globalErrorHandler` maps every error to the standard envelope.
- Success responses always use `sendResponse(res, { statusCode, message, data,
  meta })`.
- Request validation always uses `validateRequest` with Zod schemas from
  `contracts/` (or module validation files).
- Every list/search/filter/sort endpoint uses the shared `queryBuilder`
  whitelist config: parameterized SQL only, no hand-built `WHERE`/`ORDER BY`/
  `LIMIT` in services/controllers, stable sort tie-breaker, max page limit,
  count/meta helper. No SQL in controllers/routes.
- Shared helpers cover auth/role/ownership checks, transactions, field picking
  (`pickFields`), storage paths/signing, retries, audit logging, logging,
  environment config, and background jobs. Add to the shared helper instead of
  copying a second version.
- `try/catch` is only allowed at real recovery/cleanup boundaries (provider
  fallback in `lib/`, `try/finally` cleanup, startup/shutdown/job runner);
  never silent swallowing, never repeated per controller.

### Express app conventions

- API prefix: `/api/v1/<domain>`.
- Standard response envelope (matching reference):
  ```json
  {
    "success": true,
    "statusCode": 200,
    "message": "Uploads fetched successfully",
    "data": {},
    "meta": { "page": 1, "limit": 20, "total": 0, "totalPages": 0 }
  }
  ```
- Standard error envelope:
  ```json
  {
    "success": false,
    "statusCode": 400,
    "message": "Validation failed",
    "error": null
  }
  ```
  Stack/details only in development.
- `checkAuth.ts` mirrors reference `auth(...requiredRoles)`:
  - reads access token from HttpOnly cookie, or `Authorization: Bearer` for CLI;
  - verifies session;
  - loads current user/profile/role;
  - rejects blocked/held users;
  - attaches `req.user`.
- `validateRequest.ts` parses `body/query/params` with Zod; never trust
  unvalidated input.
- CORS: explicit `FRONTEND_URL` origin with `credentials: true`; no `*`.
- Cookies: `HttpOnly`, `Secure` in production, `SameSite=Lax/Strict`, refresh
  token rotation; CSRF token/cookie for state-changing requests.
- Logging: request ID, duration, status, route, user id (never tokens/passwords/
  chat plaintext); centralized error handler.
- Environment: all env read in `src/app/config/index.ts` only; validate required
  vars at startup and fail fast.

### Backend authentication and DB actor model

1. Browser signs in at `POST /api/v1/auth/login` (and MFA/passkey/recovery as
   needed). Backend talks to Supabase Auth internally and creates backend
   session cookies.
2. For existing RLS/RPCs that use `auth.uid()` and `SECURITY DEFINER`, the
   backend performs DB calls through a server-only request client initialized
   with the user's Supabase access token when user-scoped RLS is desired. The
   browser never sees that token/key.
3. Privileged/system operations (admin approvals, cron jobs, storage sweep)
   use an explicit `systemDb`/service client only inside backend services after
   backend checks role/ownership. Never let a route accept a client-supplied
   role or user id as authority.
4. Long-term hardening can replace `auth.uid()` usage with explicit backend
   actor context in SQL, but that is a separate database project; do not block
   the boundary migration on rewriting 555 SQL functions.
5. Browser Analyst role checks based on profile are reflected in backend
   middleware; UI hiding is not security.

## 5. Database layout

Target: `database/`

```text
database/
├── README.md               how to apply/migrate/test
├── schema/                 canonical schema source, split by domain
│   ├── 00_extensions.sql
│   ├── 01_enums_and_helpers.sql
│   ├── 10_profiles.sql
│   ├── 20_people_departments.sql
│   ├── 30_work_workspace.sql
│   ├── 40_uploads.sql
│   ├── 50_review.sql
│   ├── 60_training_tasks.sql
│   ├── 70_chat_calls_meetings.sql
│   ├── 80_push_notifications_feedback.sql
│   └── 90_cli_keys_audit.sql
├── schema.sql              GENERATED import file built from schema/*.sql
├── migrations/             timestamped SQL migrations (from supabase/migrations)
├── seeds/                  seed/dev fixtures if any
└── local-staging/          throwaway local PostgreSQL + Supabase stand-ins
    ├── up.sh
    ├── load-test.py
    ├── workspace-load.sh
    └── case-shapes.sql
```

Rules:

- Database schema/migrations live only here. Backend queries/functions live in
  backend source; SQL migrations never import frontend/backend code.
- **Never put all schema SQL in one hand-edited file.** Split schema objects by
  domain under `database/schema/*.sql` (numeric filename order; split further
  if a fragment exceeds 400 lines). Edit the owning fragment, add a timestamped
  migration for the change, then regenerate `database/schema.sql` with
  `node tools/scripts/build-schema.mjs` (the script concatenates/imports
  fragments in order into one standalone file for Supabase's SQL editor and
  local bootstrap). `schema.sql` starts with a generated-file header and is
  never edited by hand. CI checks: generated output matches committed file,
  schema applies to empty DB, migrations replay to the same object set, newest
  migration applies twice. Full rules: `backend-conventions.md` section 5.
- Keep `database/schema/*.sql`, generated `database/schema.sql`, and
  `database/migrations/` in sync (existing no-third-source rule, now with the
  generated file as the build artifact).
- RLS remains enabled as defense-in-depth; backend is the only client role.
- After cutover, revoke direct table/RPC/storage grants for browser-exposed
  roles and rotate Supabase anon/service keys; browser build contains none.
- Move pg_cron external HTTP calls to backend scheduled jobs or internal
  backend endpoints with server-only credentials. SQL triggers can stay for
  data integrity.

Supabase CLI note: if Supabase CLI requires `supabase/migrations/` path, either
configure the CLI project path to `database/` via tooling/scripts or keep a
temporary symlink/generated copy in deployment tooling, but **canonical files
are in `database/`**. Never maintain two copies by hand.

## 6. CLI layout

Target: `cli/`

```text
cli/
├── package.json
├── README.md
├── src/
│   ├── craftly.mjs                 main executable
│   ├── commands/
│   │   ├── upload.mjs
│   │   ├── task.mjs
│   │   ├── case-hashes.mjs
│   │   ├── intake-hashes.mjs
│   │   ├── report-bug.mjs
│   │   ├── maintain.mjs
│   │   └── doctor.mjs
│   └── lib/
│       ├── api-client.mjs          backend API client only
│       ├── config.mjs              env/flag resolution
│       ├── zip.mjs
│       ├── upload.mjs
│       ├── busy-retry.mjs
│       ├── case-hashes.mjs
│       └── tasks.mjs
├── tests/
└── build.mjs                        bundles src + Python task check → dist/craftly.mjs
```

Rules:

- CLI talks only to backend API (`/api/v1/uploads`, `/api/v1/tasks`, etc.) with
  `CRAFTLY_API_URL` + `CRAFTLY_CLI_KEY`; never directly to Supabase/Postgres.
- `CRAFTLY_CORPUS_URL` can remain as an alias for CLI endpoint during migration,
  mapped to the new backend URL.
- Build output `dist/craftly.mjs` served by frontend at `/craftly.mjs` remains a
  static artifact; the frontend build copies it into public output but CLI
  source lives under `cli/`.
- Existing `scripts/craftly-corpus.mjs` and `scripts/lib/cli-*.mjs` move here.
  Non-CLI scripts move to `tools/`.

## 7. Contracts and shared code

Target: `contracts/`

```text
contracts/
├── package.json
└── src/
    ├── common.ts
    ├── auth.ts
    ├── profile.ts
    ├── uploads.ts
    ├── r12.ts
    ├── workspace.ts
    ├── people.ts
    ├── departments.ts
    ├── conduct.ts
    ├── handbooks.ts
    ├── subjects.ts
    ├── feedback.ts
    ├── review.ts
    ├── training.ts
    ├── tasks.ts
    ├── chat.ts
    ├── meetings.ts
    ├── notifications.ts
    ├── cli.ts
    └── index.ts
```

`contracts/` exports request/response DTO TypeScript types and Zod schemas.
It must not import React, Express, database clients, or environment variables.
Frontend/backend/CLI import from `@craftly/contracts`. In a monorepo workspace,
this can be source-only initially and built later.

## 8. Python static-suite and tools

Target: `tools/`

```text
tools/
├── static-suite/          moved from root static-suite/ (Python validator)
├── scripts/               verify-corpus-sync.mjs, prompt-release.mjs,
│                          db-backup.sh, uptime-check.sh, app misc scripts
└── checks/                architecture.checks.mjs, repo gate scripts
```

The Python static-suite remains independent reference/offline CLI validation
tooling. Backend may call/port validator logic or shell out only where already
designed; path docs/CI updated when moved. It must not be imported by frontend.

## 9. Dependency rules (enforced by `tools/checks/architecture.checks.mjs`)

| From → To | frontend | backend | cli | contracts | database | tools |
| --- | --- | --- | --- | --- | --- | --- |
| frontend | ✓ | ✗ | ✗ | ✓ | ✗ | ✗ |
| backend | ✗ | ✓ | ✗ | ✓ | SQL/DB only via `lib` | ✗ |
| cli | ✗ | ✗ | ✓ | ✓ | ✗ | ✗ |
| contracts | ✗ | ✗ | ✗ | ✓ | ✗ | ✗ |
| tools | ✗ | may read/verify paths only | read only | ✓ optional | SQL/tests | ✓ |

Additional automatic failures:

- `frontend/` imports `@supabase/supabase-js`, `pg`, `@prisma/client`, or any
  `VITE_SUPABASE_*` env.
- `frontend/` contains `.from(`, `.rpc(`, `supabase.storage`, `supabase.auth`,
  `.channel(`.
- `frontend/` fetches `*.supabase.co` or `/functions/v1/`.
- `frontend/` source contains Supabase anon/service keys or JWT secrets.
- `cli/` imports database libs or reads database URLs.
- `backend/` controllers/routes import the DB client directly (except allowed
  service/data layer).
- Any layer imports another app's internal source path; only workspace package
  entry points (`@craftly/contracts`) or HTTP API allowed.
- Any new file exceeding 400 JS/TS lines (existing gate retained).

> The `tools/checks/architecture.checks.mjs` script does not exist yet. Adding
> it (with the frozen baseline) is the next Phase 0 implementation task; see
> [`migration-roadmap.md`](migration-roadmap.md).

## 10. Browser-approved external connections

After migration, Vercel CSP `connect-src` should contain only:

- self (`'self'`)
- backend API origin (if separate domain)
- approved pre-signed object-storage origin if using direct signed PUT/GET
- Cloudflare Turnstile (`challenges.cloudflare.com`)
- WebRTC/SFU endpoints required for calls/meetings
- push service endpoints as browser-managed
- no `supabase.co` or database origins

Document these in the architecture ADR. They are not database access paths.
