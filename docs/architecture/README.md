# Craftly — Layered Architecture Plan

## Status

This documentation and the project skill define the **target architecture** and
the migration rules for contributors. The code migration has **not** started:
the application still lives under `src/`, `supabase/`, `static-suite/`, and
`scripts/`, and the browser still uses the Supabase client today.

Every contributor must follow the target boundaries when adding or changing
code. Touching an unmigrated domain is an opportunity to move that slice toward
the target API boundary; never add new direct browser/database access.

Paired with this plan:

- ADR: [`docs/decisions/0056-backed-by-api.md`](../decisions/0056-backed-by-api.md)
- Project skill: [`.opencode/skills/craftly-architecture/SKILL.md`](../../.opencode/skills/craftly-architecture/SKILL.md)
- Agent rules: [`AGENTS.md`](../../AGENTS.md) and its mirrors
- Live-project protocol: [`working-agreement.md`](working-agreement.md)
- Backend/database rules: [`backend-conventions.md`](backend-conventions.md)
- Frontend/state rules: [`frontend-conventions.md`](frontend-conventions.md)
- Ordered execution list: [`todo-checklist.md`](todo-checklist.md)

## Purpose

Craftly is currently a Vite React SPA that talks directly to Supabase from the
browser (`@supabase/supabase-js` in `src/`). That exposes Postgres/PostgREST,
RLS, RPCs, Storage, Auth, and Realtime directly to the client and mixes
frontend code with data-access/business logic.

The target is a strict layered architecture:

```text
User / Browser / CLI
        │
        ▼
┌──────────────────────────────┐
│ Frontend (UI only)           │   frontend/
│  - screens, components      │
│  - client state / hooks     │
│  - browser crypto (E2E)     │
│  - calls backend only       │
└──────────────┬───────────────┘
               │ HTTPS /api/v1/*
               ▼
┌──────────────────────────────┐
│ Backend API (all requests)   │   backend/
│  - auth + sessions          │
│  - authorization            │
│  - validation               │
│  - business rules           │
│  - rate limits / audit      │
│  - storage signing          │
│  - jobs / cron / webhooks   │
└──────────────┬───────────────┘
               │ server-only credentials / restricted role
               ▼
┌──────────────────────────────┐
│ Database + object storage    │   database/
│  - tables, SQL functions    │
│  - constraints, RLS backup  │
│  - migrations               │
└──────────────────────────────┘
```

Every application request originates in the user/client, passes through the
frontend, is handled by the backend API, and only the backend talks to the
database. The CLI is a separate first-class client of the same backend API.

## Reference projects and what we adopt

### Frontend reference: `Apollo-Level2-Web-Dev/PH-Healthcare-Nextjs`

The reference frontend uses this shape under `src/`:

```text
src/api/            endpoint wrappers using a single apiClient
src/app/            pages/routes grouped by audience/area
src/assets/         SVG and static assets
src/components/
  auth/             auth guards/loading/access denied
  dashboard/        app shell/sidebar
  form/             feature forms
  layout/           public header/footer
  modules/<name>/   feature-specific components
  ui/               shared UI primitives
src/hooks/          React Query hooks over src/api
src/lib/            apiClient + shared helpers
src/providers/      query/auth/third-party providers
src/routes/         route metadata
src/types/          domain and API types
src/utils/          small pure helpers
src/validation/     Zod schemas
```

We adopt this folder taxonomy for Craftly's frontend. See [`layers.md`](layers.md)
for the exact mapping and [`domain-mapping.md`](domain-mapping.md) for every
current feature module.

> Framework note: the reference is Next.js 16 App Router. Craftly is currently
> Vite + React 19 SPA. Reproducing the folder taxonomy does not require
> rewriting the app in Next.js. The **recommended** approach is to keep Vite
> initially and mirror the directory structure. A full Next.js migration is
> listed as an optional, separate decision in the roadmap because it is a
> framework rewrite, not a boundary fix, and Craftly relies heavily on browser
> workers, IndexedDB/local caches, service workers, and client-side E2E crypto.

### Backend reference: `Apollo-Level2-Web-Dev/L2B7-Project-PH-Healthcare-Backend`

The reference backend uses Node + Express 5 + TypeScript with this shape:

```text
src/
  server.ts                       starts server, DB, jobs
  app.ts                          express app, middleware, /api/v1 routes
  app/
    config/index.ts               all env vars read here only
    lib/                          db, Redis, mailer, auth, storage, external clients
    middleware/                   checkAuth, validateRequest, error handlers, 404
    module/<domain>/
      <domain>.route.ts
      <domain>.controller.ts
      <domain>.service.ts
      <domain>.interface.ts
      <domain>.validation.ts
    templates/                    email templates
    utils/                        AppError, catchAsync, sendResponse, jwt
prisma/ (or database/)            schema + migrations
```

We adopt this module structure for Craftly's backend:

- `middleware/checkAuth.ts` — cookie/Bearer session auth + role guard
- `middleware/validateRequest.ts` — Zod request validation
- `middleware/globalErrorHandler.ts`, `notFound.ts`
- `utils/AppError.ts`, `catchAsync.ts`, `sendResponse.ts`
- one module per domain with route/controller/service/interface/validation files
- `app.ts` registers `/api/v1/<domain>` routers
- environment variables are read only through `config/index.ts`

We do **not** adopt Prisma blindly. Craftly has 155 SQL migrations, 100 tables,
555 SQL functions, and many `SECURITY DEFINER` RPCs. Rewriting the database
access layer to Prisma at the same time as introducing the backend boundary
would be a huge, risky change. The backend uses the existing PostgreSQL schema
through a single server-only DB module (`src/app/lib/db.ts` / server Supabase
client or `pg` pool) and keeps module structure identical to the reference.

### Adopt vs never copy — do not mix the reference projects into Craftly

The two reference repositories are **style references, not templates** and are
separate applications. Never import their source, add them as dependencies, or
copy their credentials/config/domain names.

| Reference | Adopt | Never copy blindly |
| --- | --- | --- |
| `PH-Healthcare-Nextjs` | folder taxonomy (`api/hooks/providers/validation/components/modules`), single `apiClient`, React Query-style hooks, provider organization | Next.js App Router/server components/`next/*` imports, its auth flow, UI library, env names, or backend assumptions; Craftly stays Vite React SPA |
| `L2B7-Project-PH-Healthcare-Backend` | Express 5 module structure, route/controller/service/interface/validation split, config-only env reads, shared error/response/validation helpers | Prisma replacement for Craftly SQL, its auth/JWT scheme, database schema, domain modules, Redis/job assumptions, env names, or session design |

If a reference pattern conflicts with Craftly's existing SQL/functions/RLS,
cookie sessions, Vite SPA, tests, or docs, **Craftly docs win**. Ask before
inventing a hybrid.

## Target top-level repository layout

```text
/
├── frontend/          React UI only; no DB/Supabase credentials
├── backend/           Express 5 + TypeScript API application
├── database/          schema, migrations, local staging SQL
├── cli/               Craftly CLI source + bundle config/tests
├── contracts/         shared API request/response types + Zod schemas
├── tools/             Python static-suite, verification scripts, maintenance
├── docs/              ADRs, architecture docs, runbooks
├── public/ or static assets served by frontend
├── .github/workflows/ CI, deploy, backups, task runner, uptime
├── package.json       workspace orchestration only
└── README.md
```

The final repository must not contain a mixed `src/` directory at the root.
Each layer gets its own directory and its own `package.json` where applicable.
Root `package.json` becomes a workspace/orchestration file only.

Until Phase 1 of the [migration roadmap](migration-roadmap.md) moves files, the
current top-level folders (`src/`, `supabase/`, `static-suite/`, `scripts/`)
remain in place; the target folder names above are where those files are going.

## Hard boundaries (non-negotiable)

1. **Frontend never talks to the database.**
   - No `@supabase/supabase-js` in `frontend/`.
   - No `.from()`, `.rpc()`, `.storage`, `.auth`, `.channel()`, or Supabase URL
     in frontend source.
   - No `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, or service keys in
     frontend environment. Only `VITE_API_URL` (or relative `/api/v1`).
2. **Only backend talks to the database.**
   - Database credentials live only on the backend/server.
   - PostgreSQL RLS and SQL functions remain as defense-in-depth, not as the
     primary browser-facing authorization layer.
   - All permissions are checked in backend middleware/services before DB work.
3. **Frontend and CLI are independent clients of the same API.**
   - Both use `/api/v1/*`, auth cookies or API keys, and shared contract types.
   - CLI source and build live under `cli/`, not under `scripts/` mixed with
     deploy/maintenance scripts.
4. **Database is a separate deployable concern.**
   - Migrations, schema, seed/local staging SQL live under `database/`.
   - No frontend code may create/alter tables or depend on direct PostgREST
     endpoint shapes.
5. **Allowed non-DB browser connections**
   - Cloudflare Turnstile widget (`challenges.cloudflare.com`).
   - WebRTC media/SFU connections for calls/meetings (media transport only;
     signaling and room APIs go through backend).
   - Browser push service worker registration / Web Push subscription
     (subscription metadata is sent to backend).
   - Backend-issued short-lived pre-signed upload/download URLs to object
     storage (the request that authorizes it goes through backend).
   These are documented exceptions; they never expose database credentials.

## Plan documents

Read in this order:

1. [`working-agreement.md`](working-agreement.md) — mandatory live-project
   protocol: one checklist item at a time, Mahmud/operator and AI quota rule,
   Claude/Gemini start prompt, production safety, tests for all changes,
   meaningful naming, reference boundaries, and git sync before push.
2. [`layers.md`](layers.md) — exact app layouts, layer responsibilities,
   dependency rules, API/auth/storage/realtime/state model, and current vs
   target paths.
3. [`migration-roadmap.md`](migration-roadmap.md) — phased migration from the
   current state, phase gates, testing/CI, rollback, and completion checklist.
4. [`domain-mapping.md`](domain-mapping.md) — mapping of all current
   `src/features/*` modules to target backend/frontend/CLI locations and example
   endpoints.
5. [`contributor-guide.md`](contributor-guide.md) — how the instruction is
   enforced in agent rules, skills, CI, and docs.
6. [`backend-conventions.md`](backend-conventions.md) — detailed backend/database
   coding standards: shared helpers (`catchAsync`, `AppError`,
   `sendResponse`, `validateRequest`, query builder), no repeated boilerplate,
   schema fragments imported into generated `schema.sql`, tests, security,
   jobs.
7. [`frontend-conventions.md`](frontend-conventions.md) — frontend state and
   testing rules: TanStack Query for server state, Zustand for global client/UI
   state, Context only for providers, naming, and tests.
8. [`todo-checklist.md`](todo-checklist.md) — the exact granular, ordered
   checkbox list to implement every phase without missing small changes.

### Small-change rules (do not skip)

- **No repeated `try/catch`**: async controllers/services use `catchAsync` and
  throw `AppError`; one `globalErrorHandler` formats errors. `try/catch` only
  where code actually recovers or cleans up.
- **No repeated responses/validation/auth**: use `sendResponse`,
  `validateRequest` + Zod, and `checkAuth`/`auth(...roles)` middleware.
- **No hand-built list queries**: search, filter, sort, pagination all go
  through the shared `queryBuilder` with per-domain whitelists; parameterized
  SQL only, stable sort tie-breaker, max page limit.
- **Split schema, import to `schema.sql`**: tables/functions/triggers/policies
  live in `database/schema/*.sql` fragments; `database/schema.sql` is generated
  from them by `tools/scripts/build-schema.mjs` and never hand-edited.
- **One item at a time**: complete, test, verify, commit, push, and tick the
  current checklist item before reading the next. Never batch all changes.
- **Tests for every code change**: unit/integration/API/query-builder/hook/
  store/component/regression/schema checks as relevant; no skipped or missing
  tests. Pure docs still pass link/diff checks.
- **Live safety**: local staging only, no production secrets in AI/logs/tests,
  no applied-migration edits, backup + expand-contract + rollback for
  production schema changes, stop on destructive/unclear work.
- **State split**: TanStack Query for server state, Zustand for global
  client/UI state, React Context only for providers/theme/QueryClient. No
  Redux or second state library without a new approved ADR. See
  [`frontend-conventions.md`](frontend-conventions.md).
- **Meaningful code**: act as a senior full-stack engineer; read first, make
  the smallest safe change, use domain names, no `any`/`@ts-ignore`/dead code/
  placeholders/swallowed errors.
- All exact steps are in the [to-do checklist](todo-checklist.md). Read
  [`working-agreement.md`](working-agreement.md) before starting any item.

## Shared decisions to confirm before coding

Recommended defaults in this plan:

| Decision | Recommendation | Why |
| --- | --- | --- |
| Backend runtime | Standalone Node 26 + Express 5 TypeScript app in `backend/` | Mirrors reference backend, supports all routes/jobs/SSE, own Mac-mini deployment path |
| Frontend framework | Keep Vite React SPA; adopt reference folder taxonomy | Avoid mixing boundary migration with a Next.js rewrite; revisit Next separately if required |
| Frontend state | TanStack Query for server state; Zustand for global client/UI state; React Context only for providers/theme/QueryClient | Context alone is not enough for the current 47 controllers/caches; avoids overloading AuthContext or duplicating server data; no Redux without an approved ADR |
| API style | REST `/api/v1/<domain>/...` with `{success,statusCode,message,data,meta?}` envelope | Mirrors reference backend and decouples frontend from RPC names |
| Auth session | HttpOnly cookies issued by backend (`accessToken` + `refreshToken`), credentials included in API client | Reference pattern; prevents token theft via JS; frontend never sees Supabase keys |
| Database access | Keep existing PostgreSQL/SQL functions/migrations; backend-only DB module (`pg`/server Supabase client) | Avoid risky Prisma/RPC rewrite during boundary migration |
| Large uploads/downloads | Backend authorizes and returns short-lived single-use pre-signed object-storage URLs; bytes go to storage, not DB | Needed for 200 MB CLI/archive uploads; no browser bucket/DB access |
| Realtime | Backend SSE/WebSocket endpoint fed by Postgres `LISTEN/NOTIFY` or change-marker polling | Remove Supabase Realtime from browser; keep all requests via backend |
| Shared contracts | `contracts/` workspace package with API types + Zod schemas | Single source for frontend/backend/CLI validation and types |
| Database migrations path | `database/migrations/` + split `database/schema/*.sql` → generated `database/schema.sql` | Separate database layer from backend code and Supabase folder; schema fragments are reviewable and `schema.sql` is a generated import file |
| Old edge functions | Keep under `supabase/functions/` only as temporary internal legacy during migration, then port into `backend/src/app/module/*` and delete | Avoid big-bang rewrite; frontend must stop calling them immediately via backend routes |
