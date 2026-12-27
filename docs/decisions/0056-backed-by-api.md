# 0056: Every request goes through the backend API

Date: 27 December 2026

- Today the browser React app talks directly to Supabase (PostgREST, RPCs,
  Auth, Storage, Realtime) through `@supabase/supabase-js` in 57 files across
  `src/`. Roles, business rules, and data shape live in both the frontend and
  SQL/edge functions, and the Supabase URL and anon key are shipped to every
  visitor. The CLI also calls Supabase edge functions directly.
- The target architecture has four strict layers:
  `user → frontend/CLI → backend API → database` (with object storage behind
  the backend). Browser and CLI requests go only to `/api/v1/*` on a Node 26 +
  Express 5 + TypeScript backend application; only the backend holds database,
  auth admin, and storage credentials. RLS and SQL functions stay as
  defense-in-depth, not as the browser's primary authorization layer.
- The backend follows the structure of
  `Apollo-Level2-Web-Dev/L2B7-Project-PH-Healthcare-Backend`: `src/server.ts`,
  `src/app.ts`, `src/app/config/index.ts` (only env reader), `lib/`,
  `middleware/` (`checkAuth`, `validateRequest`, error handlers), `utils/`
  (`AppError`, `catchAsync`, `sendResponse`, `jwt`), and
  `module/<domain>/{route,controller,service,interface,validation}.ts`, mounted
  under `/api/v1/<domain>` with a standard
  `{ success, statusCode, message, data, meta? }` response envelope. HttpOnly
  cookies carry browser sessions; CLI uses Bearer API keys. Zod validates every
  request; services own authorization and business rules.
- Backend/database boilerplate must be centralized, not repeated per module:
  `catchAsync` wraps async controllers (no repeated `try/catch`; errors use
  `AppError` and one `globalErrorHandler`), `sendResponse` writes the envelope,
  `validateRequest` validates with Zod, `pickFields` blocks mass assignment,
  `withTransaction` wraps multi-write operations, and shared helpers own
  authz/ownership, storage signing, audit, retry, logging, and config. Every
  list/search/filter/sort/pagination endpoint uses a shared parameterized
  `queryBuilder` with a per-domain whitelist, escaped search terms, stable sort
  tie-breaker, max page limit, and total/meta helpers. Database schema is split
  by domain into `database/schema/*.sql` fragments and imported/concatenated by
  `tools/scripts/build-schema.mjs` into generated `database/schema.sql` (never
  hand-edited); each logical change is one migration + owning fragment edit +
  regenerated schema, verified in CI. The detailed coding standards are in
  `docs/architecture/backend-conventions.md` and the exact ordered tasks are in
  `docs/architecture/todo-checklist.md`.
- The frontend follows the folder taxonomy of
  `Apollo-Level2-Web-Dev/PH-Healthcare-Nextjs`:
  `src/api/*.api.ts` (the only callers of one `apiClient` with
  `credentials: "include"`), `src/hooks/`, `src/components/{auth,dashboard,form,layout,modules,ui}/`,
  `src/providers/`, `src/routes/`, `src/types/`, `src/validation/`,
  `src/utils/`, `src/lib/`, and route-group pages under `src/app/`. Craftly
  keeps Vite + React for this migration; a Next.js rewrite is not part of the
  boundary change. The reference projects are style references only: never
  copy their Next.js/Prisma/auth/env/domain assumptions; Craftly's existing
  SQL, cookie sessions, Vite SPA, and docs win on conflict.
- Frontend state is split explicitly: TanStack Query owns server state (API
  data, mutations, caching, invalidation, retries, polling); Zustand owns small
  domain stores for global client/UI state; React Context is only for
  providers/dependency injection/theme/QueryClient, not a general application
  store. Never duplicate server data in Zustand, never persist tokens/E2E
  keys/private content, reset user-scoped stores and query cache on sign-out,
  and do not add Redux or another state library without a new approved ADR.
- Craftly is a live project: follow the working agreement
  (`docs/architecture/working-agreement.md`) and finish one checklist item at a
  time (implement → test → verify → commit → push → tick) before starting the
  next. Mahmud is the maintainer and only person who authorizes production
  access/deploys/schema/secret changes; non-Mahmud contributors must have
  enough AI plan/quota/context to finish the whole item. Tests are required for
  every code change (routes, helpers, query builder, auth, transactions,
  frontend hooks/stores/components, bug fixes, schema), with live-safety rules
  (local staging only, no production secrets in prompts/logs/tests, no edited
  applied migrations, backup/expand-contract/rollback for production schema
  changes).
- The repository is split into separate top-level areas: `frontend/`,
  `backend/`, `database/` (SQL schema, migrations, local staging), `cli/`,
  `contracts/` (shared DTO types + Zod schemas), and `tools/` (Python
  `static-suite` and maintenance checks). The root `src/` folder disappears.
- Existing SQL migrations and functions (155 migrations, 100 tables, 555
  functions) are kept while the boundary is built; do not rewrite them to
  Prisma as part of this migration. User-scoped backend calls preserve
  `auth.uid()`/RLS by using a request-scoped server client with the user's
  session; privileged jobs and admin paths check role first and then use an
  explicit system client. Never trust a client-supplied role or user id.
- Large uploads and downloads are authorized by the backend, which returns
  short-lived pre-signed object-storage URLs; bytes go to storage, not through
  the database or with bucket credentials in the browser. If stricter proxying
  is later required, the backend can stream the bytes behind the same routes.
- Realtime moves from Supabase channels to a backend SSE/WebSocket endpoint fed
  by Postgres `LISTEN/NOTIFY` or change-marker polling. Push subscriptions are
  sent to the backend; background jobs and cron callbacks move from Supabase
  edge functions into the backend jobs layer.
- Allowed direct browser connections that are not database access:
  Cloudflare Turnstile, WebRTC media/SFU transport for calls and meetings,
  browser service-worker push registration, and backend-issued short-lived
  signed storage URLs. Browser-side E2E encryption for chat, files, and calls
  stays in the browser; the server stores ciphertext and metadata only.
- Existing `supabase/functions/*` edge handlers are temporary legacy backend
  during the migration: port them into `backend/src/app/module/*` and the jobs
  layer, then remove them. New features must not add new edge functions or new
  direct Supabase calls in the frontend.
- Migration is incremental (Phase 0 guardrails → folder split → backend/auth →
  domain slices → storage/realtime/jobs → database hardening → CLI → cleanup).
  Each slice updates contracts, backend module, frontend api/hooks, tests, and
  lowers the direct-access baseline; all existing CI gates stay green. The
  detailed plan lives in `docs/architecture/README.md` and the companion files,
  and the contributor rule is installed as the project skill
  `.opencode/skills/craftly-architecture/SKILL.md` and in `AGENTS.md` and its
  mirrors.
- This decision records the architecture and migration rules only. No
  application code, dependencies, folders, or runtime behavior change in this
  step.
