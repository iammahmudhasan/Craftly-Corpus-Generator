# Contributor Skill and Documentation Plan

## Goal

Whoever starts contributing to Craftly (human or AI) must be forced to:

1. Keep database, backend, frontend, and CLI in separate top-level apps.
2. Never add direct frontend/CLI access to Supabase/database/auth/storage.
3. When touching an old unmigrated domain, move that slice toward the new
   backend API instead of adding more direct DB code.
4. Keep the project moving to the target in [`layers.md`](layers.md).
5. Work on the live project safely: one checklist item at a time, tests for
   every code change, no production testing/secrets, and required AI/operator
   limits for non-maintainers.
6. Use TanStack Query for server state, Zustand for global client/UI state, and
   React Context only for providers/theme/QueryClient.

The rule exists in two places:

- **OpenCode project skill** — automatically loaded for AI contributors using
  OpenCode: [`.opencode/skills/craftly-architecture/SKILL.md`](../../.opencode/skills/craftly-architecture/SKILL.md).
- **Canonical repo agent instructions** — [`AGENTS.md`](../../AGENTS.md) plus
  mirrors (`CLAUDE.md`, `GEMINI.md`, `.github/copilot-instructions.md`,
  `.cursor/rules/project.mdc`, `.windsurfrules`) point to the ADR/architecture
  docs, the skill, and repeat the hard bans.

## Files added or updated by the instruction change

### New files

| Path | Purpose |
| --- | --- |
| `.opencode/skills/craftly-architecture/SKILL.md` | Project skill with hard rules, migration workflow, refusal conditions |
| `docs/decisions/0056-backed-by-api.md` | ADR for layered architecture and exceptions |
| `docs/architecture/README.md` | Architecture plan overview, references, decisions |
| `docs/architecture/layers.md` | Full architecture and folder conventions |
| `docs/architecture/migration-roadmap.md` | Phased migration plan + acceptance checks |
| `docs/architecture/domain-mapping.md` | Current `src/features/*` → target layers |
| `docs/architecture/working-agreement.md` | Live-project protocol: one item at a time, Mahmud/operator + AI quota rule, Claude/Gemini prompt, production safety, tests, naming, references, git sync |
| `docs/architecture/backend-conventions.md` | Backend/database coding rules: shared helpers, `catchAsync`, `queryBuilder`, schema fragments, tests |
| `docs/architecture/frontend-conventions.md` | Frontend state/test rules: TanStack Query for server state, Zustand for global client/UI state, Context only for providers, naming and tests |
| `docs/architecture/todo-checklist.md` | Detailed ordered task list to execute every phase one small change at a time |
| `docs/architecture/contributor-guide.md` | This guide |

### Updated files

- `AGENTS.md`:
  - New target layered architecture section: top-level apps `frontend/`,
    `backend/`, `database/`, `cli/`, `contracts/`, `tools/`; frontend structure
    follows reference (`api/hooks/components/modules/types/validation/
    providers/routes/utils/lib`); backend structure follows reference
    (`route/controller/service/interface/validation` + middleware/utils/config/
    lib); hard bans on frontend Supabase/database imports; migration rule:
    touching an unmigrated domain requires a backend endpoint and baseline
    reduction; links to skill, ADR, architecture docs.
  - Shared-small-change rules added: `catchAsync`/`AppError`/`sendResponse`/
    `validateRequest`/`pickFields`/`withTransaction` and shared helpers,
    `queryBuilder` for all list search/filter/sort/pagination, split schema
    fragments under `database/schema/*.sql` with generated `database/schema.sql`,
    one migration per logical change, config-only `process.env`, and pointer to
    `backend-conventions.md` + `todo-checklist.md`.
  - Added `0.6 LIVE-PROJECT AND ONE-ITEM GATE`: one item at a time, Mahmud-only
    production authority, non-Mahmud AI quota/context requirement, live safety,
    tests for every code change, senior-engineer naming/quality, reference
    adopt-vs-never-copy, and TanStack Query + Zustand + Context-only-provider
    state rules.
  - Existing vertical module section kept only as "current pre-migration
    layout" (temporary, to be removed in Phase 7).
  - Existing compliance gate, git sync gate, file-size gate, verification
    commands, and safety rules strengthened; push gate now explicitly requires
    latest `origin/main`, no dirty unrelated files, conflict stop rule, and no
    force-push on shared branches.
- All five mirrors (`CLAUDE.md`, `GEMINI.md`,
  `.github/copilot-instructions.md`, `.cursor/rules/project.mdc`,
  `.windsurfrules`): repeat the hard bans and live-project/one-item gate, point
  to skill and docs, and remind Claude/Gemini to read repository docs rather
  than rely on previous-session memory.
- `README.md`: architecture overview and pointer to the plan; current setup
  remains accurate until migration is implemented.

### Still to add during implementation (code/tooling work)

| Path | Purpose |
| --- | --- |
| `tools/checks/architecture.checks.mjs` | Automated boundary scanner |
| `tools/checks/architecture-baseline.json` | Ratchet allowlist for legacy direct access |
| `tools/scripts/build-schema.mjs` | Build/verify generated `database/schema.sql` from `database/schema/*.sql` fragments |
| `database/schema/*.sql` | Split schema fragments by domain (each <=400 lines) |
| `contracts/` package | Shared API types + Zod schemas |
| `frontend/`, `backend/`, `database/`, `cli/` | Target top-level apps |

## AGENTS.md target architecture section

The canonical rules now include:

```markdown
## 2. Architecture — strict layers: user → frontend/cli → backend → database

This repository is moving to a layered monorepo. Target top-level layout:

- `frontend/` — React UI only. Mirrors the PH-Healthcare-Nextjs folder taxonomy:
  `src/api`, `src/app`, `src/assets`, `src/components/{auth,dashboard,form,layout,modules,ui}`,
  `src/hooks`, `src/lib`, `src/providers`, `src/routes`, `src/types`, `src/utils`, `src/validation`.
- `backend/` — Express 5 + TypeScript API application. Mirrors the
  L2B7-Project-PH-Healthcare-Backend module layout:
  `src/server.ts`, `src/app.ts`, `src/app/config`, `lib`, `middleware`,
  `utils`, `module/<domain>/{route,controller,service,interface,validation}`.
- `database/` — SQL migrations, schema, local staging. No JS/TS app code.
- `cli/` — Craftly CLI, talks only to backend API.
- `contracts/` — shared API types + Zod schemas.
- `tools/` — Python static-suite and repo verification/maintenance scripts.

### Non-negotiable rules

- **Every request goes through the backend API.** Frontend and CLI never talk
  to PostgreSQL/Supabase/PostgREST/Storage/Auth/Realtime directly.
- Frontend MUST NOT import `@supabase/supabase-js` or read `VITE_SUPABASE_*`.
- Frontend MUST NOT contain `.from(`, `.rpc(`, `.auth`, `.storage`, `.channel(`
  or `functions/v1/` calls.
- Backend is the only layer allowed to read DB/storage/auth secrets, and only
  through `backend/src/app/config` + `backend/src/app/lib`.
- Controllers/routes contain no SQL/business logic; services own business rules;
  validation uses Zod middleware; responses use the standard envelope.
- Write backend boilerplate once: `catchAsync` (no repeated `try/catch`),
  `AppError` + one global handler, `sendResponse`, `validateRequest` + Zod,
  `pickFields`, `withTransaction`, and shared authz/storage/audit/retry/logger
  helpers; only backend config reads `process.env`.
- Every list/search/filter/sort/pagination endpoint uses the shared
  `queryBuilder` with per-domain whitelists (parameterized SQL, escaped
  wildcards, stable `id` tie-breaker, max page limit, count/meta tests).
- Schema is split under `database/schema/*.sql`; `database/schema.sql` is
  generated by `tools/scripts/build-schema.mjs` and never hand-edited. One
  logical DB change = owning fragment + one migration + regenerated schema.
- Other apps import only `@craftly/contracts` or call `/api/v1/*`; never import
  another app's internal source.
- Browser-only E2E crypto and WebRTC media may stay in frontend; signaling,
  metadata, and storage authorization go through backend.
- Migration rule: do not add new direct DB code. When touching an unmigrated
  domain, add/use the backend endpoint and reduce
  `tools/checks/architecture-baseline.json`. Verify with
  `npm run check:architecture` once the check exists.
- Follow the project skill
  `.opencode/skills/craftly-architecture/SKILL.md`,
  `docs/architecture/backend-conventions.md`, and the ordered
  `docs/architecture/todo-checklist.md`.
```

## Shared small-change conventions (do not miss these)

- **No repeated catch blocks:** every async controller uses `catchAsync`; throw
  `AppError`; one `globalErrorHandler` formats all errors. `try/catch` only at
  provider-fallback or cleanup boundaries.
- **No repeated responses/validation:** use `sendResponse`, `validateRequest`
  with Zod from `contracts/`, and `pickFields` for writes.
- **No hand-written list queries:** every search/filter/sort/pagination endpoint
  uses `queryBuilder` + per-domain whitelist, parameterized placeholders,
  escaped wildcards, stable `id` tie-breaker, max limit, count/meta helper, and
  tests.
- **No one-file schema:** split schema by domain into `database/schema/*.sql`
  fragments (<=400 lines each); `database/schema.sql` is generated by
  `tools/scripts/build-schema.mjs` and never edited by hand. One logical change
  = fragment edit + one migration + regenerated `schema.sql` + all schema
  checks.
- **No duplicated adapters/helpers:** transactions, authz, storage signing,
  audit, retry, logger, config, job runner, and pagination helpers are shared;
  add/extend the helper instead of copying.
- **One item at a time:** finish, test, verify, commit, push, and tick the
  current checklist item before starting the next; never batch all changes.
- **Tests are required:** every code change (routes, services, helpers,
  query-builder, hooks, stores, components, bug fixes, schema) needs tests.
- **Live safety:** never test against production or put production secrets in
  prompts/logs/tests; no applied-migration edits; backup + expand-contract +
  rollback for production schema changes.
- **State split:** TanStack Query for server state, Zustand for global
  client/UI state, React Context only for providers/theme/QueryClient; no
  Redux or second state library without a new approved ADR.
- **Reference projects:** style only; never copy Next.js/Prisma/auth/env/
  domain assumptions; Craftly SQL, cookie sessions, Vite, and docs win.
- The exact one-by-one order and every micro-checkbox is in
  [`todo-checklist.md`](todo-checklist.md). Code examples and anti-patterns are
  in [`backend-conventions.md`](backend-conventions.md) and
  [`frontend-conventions.md`](frontend-conventions.md). Live-project rules and
  the Claude/Gemini start prompt are in
  [`working-agreement.md`](working-agreement.md).

## Skill maintenance rule

If a new top-level layer/folder or shared convention is introduced, update:

1. `docs/decisions/0056-backed-by-api.md` or a superseding ADR;
2. `docs/architecture/layers.md`, `working-agreement.md`,
   `backend-conventions.md`, and `frontend-conventions.md`;
3. `docs/architecture/todo-checklist.md`;
4. `.opencode/skills/craftly-architecture/SKILL.md`;
5. `AGENTS.md` + all five mirrors;
6. `tools/checks/architecture.checks.mjs` (once added).
