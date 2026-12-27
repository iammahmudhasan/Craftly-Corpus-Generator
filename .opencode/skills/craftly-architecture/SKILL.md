---
name: craftly-architecture
description: Use for ANY work in this repository — adding or changing features, API endpoints, database migrations, frontend components/hooks, upload/archive flows, chat/calls/meetings, CLI commands, refactors, reviews, or bug fixes. Enforces Craftly's strict layered architecture: User → Frontend/CLI → Backend API → Database. Never allow the frontend or CLI to query Supabase/Postgres/storage/auth/realtime directly. Use this skill before editing code, planning, or reviewing changes.
---

# Craftly Architecture Skill

Craftly is moving to a strict layered architecture:

```text
User / Browser / CLI
        ↓
Frontend (UI) or CLI (client)
        ↓  HTTPS /api/v1/*
Backend API application (Express 5 + TypeScript)
        ↓  server-only credentials
PostgreSQL / SQL functions / object storage
```

**Migration status:** the plan and these instructions exist, but the code
migration has not started. The current app still lives under `src/`,
`supabase/`, `static-suite/`, and `scripts/`, and the browser still uses
Supabase. The target top-level folders (`frontend/`, `backend/`, `database/`,
`cli/`, `contracts/`, `tools/`) do not exist yet. Until a slice is migrated,
follow the rules below for every new or changed line of code.

Read first:

- `docs/architecture/README.md`
- `docs/architecture/layers.md`
- `docs/architecture/migration-roadmap.md`
- `docs/architecture/domain-mapping.md`
- `docs/decisions/0056-backed-by-api.md`

## Rule zero: compliance gate first

At the start of every task, run and print the repository compliance gate
described in `AGENTS.md`:

```text
COMPLIANCE CHECK
- Toolchain:     PASS / FAIL
- Documentation: PASS / FAIL
- File size:     PASS / FAIL (N files over 400 lines)
- Required actions: ...
```

Fix blockers or report them per `AGENTS.md` before feature work.

## Non-negotiable boundaries

### Frontend (target `frontend/`; currently root `src/`)

- React UI only. Follow the reference folder taxonomy:
  - `src/api/<domain>.api.ts` — only place calling the backend API client.
  - `src/app/` — route groups/pages/app shell.
  - `src/components/` — `auth`, `dashboard`, `form`, `layout`, shared `ui`,
    and feature UI under `components/modules/<domain>/`.
  - `src/hooks/` — hooks/React Query wrappers over `src/api`.
  - `src/providers/`, `src/routes/`, `src/types/`, `src/utils/`,
    `src/validation/`, `src/lib/`, `src/assets/`.
- **FORBIDDEN in frontend:**
  - importing `@supabase/supabase-js` or any database/ORM driver;
  - reading `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, service keys, DB
    URLs or JWT secrets;
  - calling `.from(`, `.rpc(`, `.auth`, `.storage`, `.channel(`, or
    `/functions/v1/*`;
  - fetching `*.supabase.co` or any database endpoint;
  - putting SQL, table names, RPC names, or storage bucket credentials in
    components, hooks, or api files.
- All data access goes through `src/api/<domain>.api.ts` using
  `src/lib/apiClient.ts` (credentials/cookies included) to backend `/api/v1/*`.
- Do not fetch in presentational components; use hooks.
- Client-side Zod validation is for UX only. Backend validates again.
- Allowed browser exceptions:
  - E2E crypto for chat/files/calls (`src/lib/crypto/` or feature crypto) —
    never send plaintext/keys to backend logs or storage;
  - WebRTC media/SFU transport and browser recording workers;
  - Cloudflare Turnstile widget;
  - Web Push service worker registration;
  - backend-issued short-lived pre-signed object-storage URLs (the
    authorizing request goes through backend).
- No file over 400 lines (target ≤300). Split UI/logic by module.
- Until migration moves these files, existing `src/features/<module>/` code is
  legacy. Do not add new direct Supabase access to it.

### Backend (target `backend/`)

- Express 5 + TypeScript app mirroring the reference backend structure:
  - `src/server.ts`, `src/app.ts`
  - `src/app/config/index.ts` — ONLY place reading `process.env`.
  - `src/app/lib/` — DB clients/adapters, auth admin, storage, mail, push,
    logger, scheduler. Server-only secrets live here.
  - `src/app/middleware/` — `checkAuth.ts` (`auth(...roles)`),
    `validateRequest.ts`, `globalErrorHandler.ts`, `notFound.ts`, CSRF,
    rate limits, request id.
  - `src/app/module/<domain>/` — every module has:
    - `<domain>.route.ts` (Express router + middleware)
    - `<domain>.controller.ts` (req/res only, calls service)
    - `<domain>.service.ts` (business rules, authorization, DB via lib)
    - `<domain>.interface.ts`
    - `<domain>.validation.ts` (Zod)
  - `src/app/utils/` — `AppError.ts`, `catchAsync.ts`, `sendResponse.ts`,
    `jwt.ts`.
  - `src/app/jobs/` — scheduled/background work invoked directly, not via
    public URLs; internal endpoints require server-only secrets.
  - `tests/` — unit + integration against local staging.
- **Backend rules:**
  - Every route authenticates/authorizes; hidden UI is not security.
  - `auth(...roles)` mirrors the reference middleware; CLI uses Bearer keys.
  - Validate body/query/params with Zod middleware before service code.
  - Standard response envelope:
    `{ success, statusCode, message, data, meta? }`.
  - Controllers/routes must NOT import the DB client or run SQL.
  - All DB statements/RPCs live in `service` or `lib`/repository adapters.
  - Use per-request user-scoped DB context where existing RLS/RPCs use
    `auth.uid()`; use system DB client only after explicit backend role
    checks for admin/jobs. Never trust client-supplied role/user id.
  - Never log tokens, passwords, keys, chat plaintext, file contents, or
    meeting secrets.
  - CORS: allowlisted `FRONTEND_URL` + `credentials: true`; no `*`.
  - Auth: HttpOnly cookies or Bearer API keys; CSRF protection for
    cookie-authenticated mutations.
  - Background jobs move here from Supabase edge functions/cron callbacks.
  - Port existing `supabase/functions/*` handlers into backend modules; do not
    add new behavior directly to old edge functions once migration begins.
- Today's existing edge functions under `supabase/functions/` are legacy
  backend. New features must not add another `supabase/functions/*` endpoint;
  put them in the target backend module structure.

### Database (target `database/`; currently `supabase/migrations/` + `supabase/schema.sql`)

- SQL migrations, `schema.sql`, and local staging only.
- No frontend/CLI code may connect directly; backend-only roles/credentials.
- RLS and SQL functions remain defense-in-depth; backend enforces auth first.
- Keep `schema.sql` and migrations in sync. Never invent a third source.
- SQL triggers stay for data integrity; external HTTP callbacks move to
  backend jobs or internal server-only endpoints.

### CLI (target `cli/`; currently `scripts/craftly-corpus.mjs` + `scripts/lib/cli-*`)

- Standalone HTTP client to backend only (`CRAFTLY_API_URL` + `CRAFTLY_CLI_KEY`).
- Never import DB libs or read `VITE_SUPABASE_*`/`DATABASE_URL`.
- Keep commands, API client, upload/zip helpers, and tests under `cli/`.
- Built bundle (`cli/dist/craftly.mjs`) may be served by frontend as an asset,
  but source stays in `cli/`.

### Shared contracts (target `contracts/`)

- Shared TypeScript DTO types + Zod schemas only.
- No React, Express, DB clients, env vars, or app-internal imports.

### Tools (target `tools/`; currently `scripts/` + `static-suite/`)

- Python `static-suite`, verification/maintenance scripts, architecture checks.
- Frontend must not import tools. Tools may inspect/verify repo files.

## Migration workflow (old direct-Supabase features)

If a task touches a domain that still has direct Supabase access in frontend:

1. **Do NOT add another direct `.from`, `.rpc`, `.auth`, `.storage`,
   `.channel`, or edge function fetch.**
2. Add a backend endpoint in the correct `backend/src/app/module/<domain>/`
   module (route/controller/service/interface/validation) once the backend
   exists (Phase 2+); before that, do not expand direct access and raise the
   missing API need instead.
3. Add contract types/Zod in `contracts/src/<domain>.ts`.
4. Add frontend `src/api/<domain>.api.ts` and `src/hooks/<domain>.hook.ts`;
   move UI to `src/components/modules/<domain>/`.
5. Replace the old `*.service.ts` Supabase call. Delete the old direct code —
   never leave two parallel copies.
6. Update CLI if the feature is used by CLI.
7. Lower `tools/checks/architecture-baseline.json` count for the touched file
   (once added; only ratchet down).
8. Add backend integration tests: success, 401 unauthenticated, 403 forbidden,
   400 validation, 404 where relevant.
9. Run all checks (below) and update docs in the same commit.

Do not mix a domain migration with unrelated behavior changes or formatting.
One vertical slice per commit/PR.

## New feature workflow

1. Define API contract in `contracts/` (request/response + Zod).
2. Backend module files:
   `<domain>.route.ts` → `<domain>.controller.ts` → `<domain>.service.ts`.
3. Frontend:
   `src/api/<domain>.api.ts` → `src/hooks/<domain>.hook.ts` →
   `src/components/modules/<domain>/` + validation.
4. CLI if needed under `cli/src/commands/`.
5. Tests + architecture check + docs.

## Refuse / stop and fix instead

If the user asks for something that violates the boundary, do not implement it
directly. Instead:

- explain which rule would be broken;
- propose/add the backend endpoint + frontend api/hook (or CLI call);
- for security-sensitive auth/storage/database changes, state the risk and
  keep the change minimal, tested, and server-only.

Examples of forbidden requests / code changes:

- "just call Supabase from the React component to save time";
- adding `supabase.from('table')` in `src/`;
- putting `VITE_SUPABASE_ANON_KEY` in frontend env;
- putting service-role key or DB URL in frontend/Vercel public env;
- adding SQL or table/column names inside components;
- implementing admin action only by hiding the UI button;
- having CLI connect directly to Postgres;
- adding a new `supabase/functions/*` endpoint instead of a backend module.

## Verification commands

Current repository commands (use these until the folder split changes them):

```bash
npm run typecheck
npm run build
npm run test:gate
npm run test:sync
(cd static-suite && python -m unittest discover -v)
```

Once Phase 1 moves the folders, these become workspace scripts such as
`npm run check:architecture` plus backend tests; update this skill and docs in
the same change.

## Completion checklist

- [ ] Correct layer/folder used.
- [ ] No DB/Supabase import or secret in frontend/CLI.
- [ ] Backend route/controller/service/validation/interface complete.
- [ ] Validation on backend (and contract updated).
- [ ] Authn/authz enforced on backend.
- [ ] No direct DB query in route/controller or component.
- [ ] Old direct path removed; baseline reduced (once added).
- [ ] Tests added/updated and all checks pass.
- [ ] Docs updated if commands/paths/env/architecture changed.
- [ ] File sizes within 400 lines.
