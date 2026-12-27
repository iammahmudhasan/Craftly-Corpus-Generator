# Backend Coding Conventions — Do Not Repeat Boilerplate

> Target standards for `backend/` and `database/` once the layer migration
> starts. They also apply to any new backend code written today. See
> [`layers.md`](layers.md) for the folder layout,
> [`working-agreement.md`](working-agreement.md) for the live-project
> one-item-at-a-time protocol, [`frontend-conventions.md`](frontend-conventions.md)
> for frontend state/tests, and [`todo-checklist.md`](todo-checklist.md) for the
> exact order of work.

The point of these rules is simple: **write each cross-cutting concern once,
in a shared helper, and use that helper everywhere else.** A new module should
contain only its own domain rules and route/controller/service/validation files
— not copies of error handling, response sending, validation, pagination,
query building, auth checks, schema SQL, or logging.

## 1. Core rule — one helper per repeated concern

| Repeated concern | The one place it lives | What every module does instead |
| --- | --- | --- |
| Async error forwarding | `backend/src/app/utils/catchAsync.ts` | Wrap async controllers/handlers; just `throw` errors. No repeated `try/catch` boilerplate. |
| HTTP errors | `backend/src/app/utils/AppError.ts` | `throw new AppError(statusCode, message, details?)`; never build ad-hoc error JSON in a service. |
| Error responses | `backend/src/app/middleware/globalErrorHandler.ts` | Throw/forward; the global handler formats every error once. |
| Success responses | `backend/src/app/utils/sendResponse.ts` | `sendResponse(res, { statusCode, message, data, meta })`; never call `res.json` directly in controllers. |
| 404 handling | `backend/src/app/middleware/notFound.ts` | Register once at the end of `app.ts`; routes do not repeat fallback responses. |
| Request validation | `backend/src/app/middleware/validateRequest.ts` + `contracts/` | Declare Zod schemas in the contract; put `validateRequest(schema)` on the route. Controllers receive parsed input. |
| Authentication | `backend/src/app/middleware/checkAuth.ts` | Put `checkAuth` / `auth(...roles)` on routes; never parse tokens, cookies, or API keys again in controllers/services. |
| Authorization / ownership | `backend/src/app/lib/authz.ts` (`assertRole`, `assertOwner`, `assertCanAccess`) | Call the policy helper; never copy `if (row.user_id !== user.id)` logic into every module. |
| Database client | `backend/src/app/lib/db.ts` and `requestDb.ts` | Services/repositories import the DB adapter only; controllers/routes never import a DB client. |
| Transactions | `backend/src/app/lib/transaction.ts` (`withTransaction`) | Wrap multi-step writes once; no ad-hoc `BEGIN`/`COMMIT`/`ROLLBACK` strings in services. |
| Filter/search/sort/pagination query building | `backend/src/app/lib/queryBuilder.ts` (`buildListQuery`) | Pass raw validated query + a per-domain whitelist config; never hand-assemble `WHERE`/`ORDER BY`/`LIMIT` in a service or controller. |
| Pagination parsing/meta | `backend/src/app/utils/pagination.ts` | Call `parsePagination` and `buildPaginationMeta`; never duplicate `page/limit/totalPages` math. |
| Field whitelisting / mass-assignment guard | `backend/src/app/utils/pickFields.ts` (`pickAllowed`) | Pick only allowed input fields; never spread `req.body` into a DB update. |
| Zod parsing helpers | `contracts/src/common.ts` (`zUuid`, `zIsoDate`, `zPaginationQuery`, `zIdParam`) | Reuse shared schemas; do not copy regexes and primitives between modules. |
| Storage paths / signed URLs | `backend/src/app/lib/storage.ts` | One helper creates keys, validates bucket/size/type, and signs URLs; no module builds storage paths itself. |
| Environment config | `backend/src/app/config/index.ts` | Import typed `config`; never read `process.env` anywhere else. |
| Logger / request ID | `backend/src/app/lib/logger.ts` + `middleware/requestId.ts` | Log with the request-scoped logger; no `console.log` in application code. |
| External call retries/backoff | `backend/src/app/lib/retry.ts` (`withRetry`) | Wrap transient provider calls in the shared retry helper; no per-module retry loops. |
| Audit logging | `backend/src/app/lib/audit.ts` (`recordAudit`) | Call one helper for admin/download/security events; no duplicated audit-row inserts. |
| Scheduled/background job wrapper | `backend/src/app/jobs/jobRunner.ts` (`runJob`) | Register jobs through the runner (timing, timeout, error log, context); no standalone cron boilerplate. |
| Test setup / fixtures | `backend/tests/helpers/` | Reuse auth fixtures, test DB reset, fake storage/push/mail clients. |

If a second copy of any of these patterns is needed, add/extend the shared
helper first and use it from the module. A PR that copy-pastes a shared concern
is incomplete.

## 2. Controllers, routes, services, validation

- **Route** (`<domain>.route.ts`): Express `Router`, HTTP methods, paths,
  middleware (`checkAuth`, `auth(...roles)`, `validateRequest(...)`), and
  controller reference. No SQL, no business logic, no inline handlers with
  logic.
- **Controller** (`<domain>.controller.ts`): parse already-validated input,
  call the service exactly once, call `sendResponse`. No DB access, no
  queries, no transactions, no business rules.
- **Service** (`<domain>.service.ts`): authorization decisions (using policy
  helpers), business rules, transaction orchestration, calling DB/repository
  and external adapters. Throws `AppError` for expected failures. Does not
  know about `req`/`res`.
- **Validation** (`<domain>.validation.ts`): Zod schemas imported from
  `contracts/` or module-specific schemas; wraps `body`, `query`, and `params`.
- **Interface** (`<domain>.interface.ts`): module-local TypeScript types not
  shared with clients; shared DTOs live in `contracts/`.

Controller shape (the only accepted pattern):

```ts
// uploads.controller.ts
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { uploadsService } from "./uploads.service";

export const listUploads = catchAsync(async (req, res) => {
  const result = await uploadsService.listUploads(req.query, req.user!);
  sendResponse(res, {
    statusCode: 200,
    message: "Uploads fetched successfully",
    data: result.items,
    meta: result.meta,
  });
});
```

Route shape:

```ts
// uploads.route.ts
router.get(
  "/",
  checkAuth,
  validateRequest({ query: listUploadsQuerySchema }),
  uploadsController.listUploads,
);
```

Do not wrap controller bodies in `try { ... } catch (err) { next(err) }`.
`catchAsync` forwards rejected promises to the global error handler.

### When `try/catch` is allowed

Only when the code actually recovers or must clean up:

- a boundary adapter in `lib/` that tries a primary provider and falls back to
  a secondary provider (log the failure and either return the fallback or
  rethrow `AppError`);
- a `finally` cleanup block (use `try/finally`);
- startup/shutdown and `jobRunner` process boundaries that log and rethrow or
  exit non-zero.

Never use a bare `catch {}` that swallows errors. Never duplicate the same
catch block in controllers or services. All errors that are not handled
locally are forwarded to `globalErrorHandler`.

## 3. Errors and responses

- **Error class**: `AppError extends Error` with `statusCode`, optional
  `code` (stable machine string), optional `details`, and `isOperational`.
- **HTTP statuses**: use `http-status` (or one shared `httpStatus.ts` map);
  no magic numbers scattered across files.
- **Error handler** handles in one place:
  - `AppError`;
  - Zod validation errors → `400` with field issues;
  - unknown route → `404`;
  - DB unique/FK/check violation errors (e.g. SQLSTATE `23505`, `23503`,
    `23514`) → `409`/`400` mapped to safe messages;
  - malformed JSON / payload too large → `400`/`413`;
  - auth/session errors → `401`/`403`;
  - rate limit → `429` with retry metadata;
  - unexpected errors → `500` with request ID; stack only in development.
- **Never leak** SQL text, stack traces, tokens, cookies, chat plaintext, file
  contents, or provider secrets in responses or logs.
- **Response envelope** (all endpoints):

  ```json
  {
    "success": true,
    "statusCode": 200,
    "message": "Uploads fetched successfully",
    "data": {},
    "meta": { "page": 1, "limit": 20, "total": 0, "totalPages": 0 }
  }
  ```

  Errors:

  ```json
  {
    "success": false,
    "statusCode": 400,
    "message": "Validation failed",
    "error": { "code": "VALIDATION_ERROR", "details": [] }
  }
  ```

- List endpoints include `meta`; single-item endpoints use `data`; `204`
  responses have no body (document it as the one envelope exception).
- Services return domain results, never Express responses. Controllers call
  `sendResponse` only.

## 4. Query builder for search, filter, sort, and pagination

Every list endpoint must use the shared query builder (or an explicit
repository equivalent built on it). Do not hand-write `WHERE`, `ORDER BY`, or
`LIMIT` strings in modules.

### Accepted query contract

```text
page=1&limit=20
search=term
sortBy=created_at&sortOrder=desc
filter[status]=queued
filter[uploaded_by]=<uuid>
filter[created_at][gte]=2026-01-01
```

Define per-domain whitelists:

```ts
const uploadListConfig = {
  queryable: {
    filterable: {
      id: "eq",
      status: "eq",
      uploaded_by: "eq",
      created_at: "gte,lte",
      dataset_name: "ilike",
    },
    searchable: ["original_filename", "batch_id"],
    sortable: ["created_at", "original_filename", "status"],
    selectable: ["id", "original_filename", "status", "created_at", "uploaded_by"],
    relations: { profiles: "uploaded_by" }, // only explicit joins
  },
  defaultSort: { field: "created_at", order: "desc" },
  maxLimit: 100,
};
```

### Query builder requirements

- **Parameterized only**: generate `$1`, `$2`, … parameter placeholders; never
  interpolate values, identifiers, or filters into SQL text. Column names and
  operators come from the whitelist map, never from user input.
- **Whitelist everything**: filterable fields, operators, sortable fields,
  searchable fields, selectable fields, and allowed joins. Unknown field →
  `400` validation error (or ignored only if the contract explicitly says so).
- **Safe search**: escape `%` and `_` in `ILIKE` terms, or use full-text search
  with an index where the dataset is large. Never use raw `LIKE` with
  unescaped user input.
- **Sort**: map API names to SQL columns with a lookup table; allow only
  `asc`/`desc`; always append a stable tie-breaker (`id`) to avoid duplicate
  rows between pages.
- **Pagination**: `parsePagination(query, { defaultLimit: 20, maxLimit: 100 })`;
  return `{ page, limit, offset }`. Return
  `{ page, limit, total, totalPages }` in `meta`. Use cursors for very large
  or streaming endpoints; never return an unbounded list.
- **Count**: use one count query or `COUNT(*) OVER()` with the same filters;
  avoid loading every row to count.
- **Select/JOIN**: select only needed columns on list endpoints; use
  explicit allowlisted joins only (no arbitrary table/column names from the
  client). Avoid N+1 queries; batch related data.
- **Transactions**: if a list query needs multiple statements to stay
  consistent, run them through `withTransaction`.
- **Complex RPCs**: keep existing SQL functions/RPCs behind a thin repository
  wrapper in the service layer. Do not send RPC names from the client and do
  not force complex business queries through the generic query builder.
- **Tests**: unit-test every operator, default sort, tie-breaker, page
  boundary, max limit, invalid field, invalid sort, wildcard escaping, and
  SQL-injection-shaped input. Query builder must be pure/testable where
  possible and covered before modules depend on it.

No SQL in controllers or routes. Services call repositories/query builder; raw
SQL, if needed, lives in a small repository helper in the owning module or
`lib/` and must use parameters.

## 5. Database schema — split files, import into schema.sql

The current `supabase/schema.sql` is one ~31k-line file. That is hard to
review and makes conflicts likely. Target layout:

```text
database/
├── schema/                      # canonical schema source, split by domain
│   ├── 00_extensions.sql
│   ├── 01_enums_and_helpers.sql
│   ├── 10_profiles.sql
│   ├── 20_people_departments.sql
│   ├── 30_work_workspace.sql
│   ├── 40_uploads.sql           # split further if >400 lines
│   ├── 50_review.sql
│   ├── 60_training_tasks.sql
│   ├── 70_chat_calls_meetings.sql
│   ├── 80_push_notifications_feedback.sql
│   └── 90_cli_keys_audit.sql
├── schema.sql                   # GENERATED import file, never edited by hand
├── migrations/                  # chronological migrations (one change each)
└── local-staging/               # throwaway DB setup/tests
```

Rules for schema changes:

1. **Edit the owning fragment** in `database/schema/<file>.sql`; never edit
   `database/schema.sql` directly. If a fragment grows past 400 lines, split
   it by concern with the next numeric prefix (for example
   `40_uploads_tables.sql`, `41_uploads_functions.sql`,
   `42_uploads_rls.sql`).
2. **One logical change = one migration** in `database/migrations/`, with a
   timestamped descriptive name. Never edit an applied migration; add a new
   one.
3. **Regenerate `database/schema.sql`** with the build/import script
   (`node tools/scripts/build-schema.mjs` after the folder split; before that
   use the current script path defined in the checklist). The generated file
   starts with:

   ```sql
   -- GENERATED FILE — do not edit by hand.
   -- Source: database/schema/*.sql
   -- Regenerate: node tools/scripts/build-schema.mjs
   ```

   The script concatenates fragments in filename order (equivalent to
   importing/including them) into one standalone SQL file for Supabase's SQL
   Editor and local bootstrap. `psql` users can also use the fragments with
   `\ir` in the same order, but the generated file is the deployable artifact.
4. **Keep migrations and fragments in sync**. The source of truth for the
   current schema is `database/schema/*.sql`; `database/schema.sql` is a
   generated artifact; `database/migrations/` is the history of changes. CI
   must:
   - regenerate `schema.sql` into a temp location and fail if it differs from
     the committed generated file;
   - apply `schema.sql` to an empty local PostgreSQL and verify it succeeds;
   - apply all migrations in order to an empty database and verify the
     resulting table/function/policy object set matches the schema built from
     fragments;
   - run the newest migration twice on local staging (idempotency check).
5. **Schema conventions**:
   - tables, columns, constraints, indexes, functions, triggers, RLS policies,
     and grants for a domain live in that domain's fragment(s);
   - primary keys are UUIDs with defaults where already used; foreign keys
     and `ON DELETE` rules are explicit; `NOT NULL`/`CHECK` constraints are in
     the table definition;
   - indexes exist for every filter/sort/search field used by list endpoints;
     verify with `EXPLAIN` on representative local data;
   - RLS is enabled on user-facing tables with explicit policies; default deny;
   - `SECURITY DEFINER` functions pin `search_path` and revoke public execute
     unless deliberately exposed through backend routes;
   - triggers are for integrity/side effects that must stay transactional;
     external HTTP callbacks move to backend jobs;
   - no duplicate table/function definitions across fragments; names are
     domain-prefixed where needed;
   - no destructive migration without a backup/expand-contract plan; prefer
     additive changes and backfills.

## 6. Config, middleware, and app conventions

- `src/app/config/index.ts` is the only file reading `process.env`. Validate
  with Zod at startup and fail fast if required values are missing. Never give
  secrets a default value. `frontend/` never reads server secrets.
- Middleware order in `app.ts`: request ID → logger → security headers →
  CORS (allowlisted origin + `credentials: true`) → cookie parser → JSON/body
  limits → rate limiter → `/api/v1` routers → `notFound` →
  `globalErrorHandler`. CSRF protection applies to cookie-authenticated
  state-changing requests.
- Cookie sessions: `HttpOnly`, `Secure` in production, `SameSite`, rotation of
  refresh tokens, short access token lifetime. CLI keys use
  `Authorization: Bearer`; never put tokens in query strings.
- `checkAuth.ts` exposes `checkAuth` and `auth(...roles)`, loads the current
  user/role, rejects held/blocked users, and attaches typed `req.user`.
  Admin/CEO checks happen in backend middleware/services, never only by hiding
  UI buttons. Never trust a role or user ID supplied by the client.
- Rate limits: auth endpoints, upload endpoints, download-link endpoints, and
  CLI/API key endpoints have explicit limits with `Retry-After` metadata.
- Request limits: JSON body limit and multipart/streaming limits match actual
  feature limits; oversized uploads rejected before buffering everything.
- Health: `GET /api/v1/health` liveness (no secrets) and a readiness check
  (`GET /api/v1/health/ready` or documented equivalent) that pings DB/storage
  without leaking config.
- `server.ts` starts HTTP only after config/config validation; handles
  `SIGTERM`/`SIGINT` graceful shutdown (stop accepting, finish in-flight,
  close DB/jobs); background jobs start through `jobRunner`.
- `app.ts` only wires middleware and `/api/v1/<domain>` routers. No business
  logic in `app.ts` or `server.ts`.
- Request logs include request ID, method, route, status, duration, user ID
  (if authenticated). Never log bodies containing passwords/tokens, chat
  plaintext, file contents, or meeting/call secrets.

## 7. Background jobs and external calls

- All scheduled/background work lives in `backend/src/app/jobs/` and runs
  through `runJob(name, handler)`, which records start/end, duration, outcome,
  and catches/logs unexpected errors without crashing the process.
- Jobs must be **idempotent** (safe to retry) and use locks/lease rows for
  queues; never assume a job runs exactly once.
- Use `withRetry` with bounded attempts/backoff for transient network/storage
  errors; do not retry validation/auth errors.
- Hard timeout/budget per job and per external call; stop within budget.
- Job callbacks stay internal (direct function call or server-only internal
  token); no public unauthenticated cron URLs. Move pg_cron HTTP callbacks to
  the backend scheduler/jobs.
- GitHub OIDC, Turnstile, Supabase Auth Admin, storage/R2, mail, and push are
  wrapped in one adapter under `lib/` each. Modules do not call providers
  directly.

## 8. Tests and security — mandatory for every backend code change

Tests are **not optional**. Every module/PR and every bug fix includes:

- [ ] Route integration tests against local staging: success, `400`
      validation, `401` unauthenticated, `403` wrong role/ownership, `404`
      where relevant, `409` where conflicts exist.
- [ ] Unit tests for pure service rules, shared helpers, authz policies, and
      any custom query builder config.
- [ ] Query builder tests: every supported operator, invalid field/operator,
      escaped `%`/`_`, pagination bounds/max limit, default sort, stable `id`
      tie-breaker, injection-shaped strings, empty filters, count/meta.
- [ ] Transaction tests: multi-write success and rollback on failure.
- [ ] Response envelope shape and pagination `meta` asserted.
- [ ] Authorization checked in backend, not only UI; admin routes test
      non-admin access; client-supplied role/user id never trusted.
- [ ] Input validated with Zod; mass assignment blocked with allowed-field
      pick list; upload size/type checked server-side.
- [ ] No secrets/tokens/plaintext in logs or error responses.
- [ ] Query list uses query builder/whitelist/parameterization; no SQL text in
      controllers/routes.
- [ ] Schema change has fragment + one new migration + regenerated `schema.sql`
      + all schema checks passing; never edit an applied migration.
- [ ] Production safety: no testing against production, backup/expand-contract/
      rollback plan for schema changes, no destructive action without owner
      approval.
- [ ] New shared pattern was added to the helper catalogue first, not copied
      between modules.
- [ ] Files <=400 lines (target <=300), one responsibility, standard module
      file names, meaningful domain names.
- [ ] Architecture baseline reduced for every direct Supabase path removed.
- [ ] Only one checklist item completed in this change; checkbox updated and
      item verified/committed/pushed before starting the next item.

## 9. Code style and naming

- File names: `<domain>.route.ts`, `<domain>.controller.ts`,
  `<domain>.service.ts`, `<domain>.validation.ts`, `<domain>.interface.ts`;
  shared utilities camelCase `.ts` as listed in section 1.
- Exports: named exports; default export only for the app/server entry if
  needed. No barrel files that hide circular imports; `index.ts` only where a
  module exposes a public API.
- Functions: verbs (`listUploads`, `getUploadById`, `createSignup`,
  `decideSignup`); booleans start with `is`/`has`/`can`; constants
  `UPPER_SNAKE_CASE`; types/interfaces `PascalCase`.
- Use meaningful domain names (`archiveAccessLog`, `uploadQueue`,
  `memberIdentityFile`, `assertCaseOwner`); never vague names such as `data`,
  `item`, `temp`, `utils2`, `stuff`, or `handleData`. Act as a senior
  full-stack engineer: read before editing, make the smallest safe change, and
  keep unrelated behavior unchanged.
- Prefer small pure functions; avoid deep nesting; early returns; no magic
  numbers/strings — put constants in `<domain>.constants.ts` or config.
- No unused code, no commented-out blocks, no `console.log`, no `any` unless
  isolated and documented; strict TypeScript. Never use `@ts-ignore`, dead
  code, placeholder `TODO` implementations, or swallowed errors.
- Comments explain why, not what; public helper functions have clear JSDoc
  when behavior is non-obvious (especially query builder operators).
- Keep files <=400 lines (target <=300); split routes/services/helpers before
  crossing the limit.
- Before committing, review your own diff as the maintainer: look for missing
  tests, broken imports, stale docs, unrelated edits, secret leaks, and
  migration/schema drift.
