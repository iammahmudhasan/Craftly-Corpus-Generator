# GEMINI.md — instructions for Gemini CLI

Canonical rules live in `AGENTS.md`. These are **not optional**.

## 0. Compliance gate — first action of every task

Run `node -v`, `npm outdated`, check `tailwindcss`/`typescript` in
`package.json`, check `docs/decisions/*.md` for stale claims, and list any `src`
file over 400 lines. Print:

```text
COMPLIANCE CHECK
- Toolchain:     PASS / FAIL
- Documentation: PASS / FAIL
- File size:     PASS / FAIL (N files over 400 lines)
- Required actions: ...
```

Do **not** write feature code while any check fails. Fix it yourself in a small
isolated commit on `main` (upgrade deps, correct docs, split files). Never ask
the maintainer to do it.

**If the contributor says "later" or ignores it, the gate is still FAIL.** Repeat
the failing check at the start of every subsequent task until it passes. A prior
refusal is not permission to stop mentioning it.

## 1. Oversized file debt — gate is PASS today

- **0 files** exceed 400 lines (the gate command is authoritative).
  Keep every new and modified `src` file at or below 400 lines (`<= 300` target).

## 2. Architecture — strict layers: user → frontend/CLI → backend → database

**Target architecture; code migration has not started.** Canonical details:
`docs/architecture/README.md`, `docs/architecture/layers.md`,
`docs/architecture/migration-roadmap.md`, `docs/architecture/working-agreement.md`,
`docs/architecture/backend-conventions.md`,
`docs/architecture/frontend-conventions.md`,
`docs/architecture/todo-checklist.md`, ADR `docs/decisions/0056-backed-by-api.md`,
and the project skill `.opencode/skills/craftly-architecture/SKILL.md`.

- Every request goes browser/CLI → backend API (`/api/v1/*`) → database;
  frontend and CLI never talk to Supabase/PostgreSQL/storage/auth/realtime directly.
- Frontend MUST NOT import `@supabase/supabase-js`, read `VITE_SUPABASE_*`, or call
  `.from(`, `.rpc(`, `.auth`, `.storage`, `.channel(`, or `/functions/v1/*`.
- Backend is the only layer holding DB/auth/storage secrets. Target structure:
  `backend/src/app/{config,lib,middleware,utils,module/<domain>/}` with
  `route/controller/service/interface/validation` per module; frontend target follows
  `src/{api,hooks,components,providers,routes,types,validation,utils,lib,app}`.
- Do not add new direct DB/Supabase calls or new edge functions. When touching an
  unmigrated domain, move the slice behind a backend endpoint (route/controller/
  service/validation + frontend api/hook) and delete the old direct path.
- Write backend boilerplate once: `catchAsync` (no repeated `try/catch`),
  `AppError` + one global error handler, `sendResponse`, `validateRequest` + Zod,
  `pickFields`, `withTransaction`, and shared authz/storage/audit/retry/logger
  helpers; only backend config reads `process.env`.
- Every list/search/filter/sort/pagination endpoint uses the shared `queryBuilder`
  with a per-domain whitelist (parameterized SQL, escaped wildcards, stable id
  tie-breaker, max limit, count/meta tests); no hand-built SQL in services.
- Split schema by domain in `database/schema/*.sql` (fragments <= 400 lines);
  `database/schema.sql` is generated from them (`tools/scripts/build-schema.mjs`)
  and never hand-edited. One logical DB change = owning fragment + migration +
  regenerated `schema.sql`; all schema checks must pass.
- Current `src/features/<module>/` vertical modules are legacy, migrated on touch;
  keep files <= 400 lines and `src/App.tsx` wiring only. Follow
  `docs/architecture/backend-conventions.md` and the ordered
  `docs/architecture/todo-checklist.md` for every change.

## Live-project and one-item gate (mandatory)

Craftly is a live production project. Read
`docs/architecture/working-agreement.md` before starting. Hard rules:

- **One item at a time.** Pick only the first unchecked item in
  `docs/architecture/todo-checklist.md`; do not start the next item until the
  current one is implemented, tested, verified, committed, pushed, and its
  checkbox is updated. Never batch all changes.
- **Operator rule.** Mahmud is the maintainer and only person who may authorize
  production access, deploys, schema changes, or secret changes. If you are not
  Mahmud, do not start unless you have enough AI plan/quota/context to finish
  the entire item, including tests and verification. Stop before editing if the
  limit is close; never leave a half-finished slice.
- **Claude/Gemini and other tools.** Read `AGENTS.md`, the skill, and the next
  checklist item before acting. Do not rely on previous-session memory; if this
  mirror conflicts with `AGENTS.md`, `AGENTS.md` wins.
- **Live safety.** Never test against production or put production secrets in
  AI prompts/logs/tests. Use local staging. Never edit applied migrations.
  Production schema changes need backup, expand-contract, backward
  compatibility, rollback/forward-fix, and post-deploy verification. Stop before
  destructive or unclear changes.
- **Tests for every code change.** Every function, route, validation, auth rule,
  hook, store, component behavior, bug fix, and schema change needs tests. No
  commit with missing, skipped, or failing tests. Pure docs changes still pass
  link/diff/existing doc checks.
- **Senior-engineer standard.** Read before editing; make the smallest safe
  change; preserve unrelated behavior; use meaningful domain names; no vague
  names, `any`, `@ts-ignore`, dead code, placeholders, or swallowed errors.
- **Reference projects are style references only.** Adopt folder/helper patterns
  from `PH-Healthcare-Nextjs` and `L2B7-Project-PH-Healthcare-Backend`; never
  copy their Next.js/Prisma/auth/env/domain assumptions. Craftly SQL, cookie
  sessions, Vite SPA, and docs win on conflict.
- **Frontend state rule.** TanStack Query for server state, Zustand for global
  client/UI state, React Context only for providers/theme/QueryClient. Do not
  add Redux or another state library without a new approved ADR. See
  `docs/architecture/frontend-conventions.md`.

## 3. Git sync (mandatory)

Before changes:

```bash
git checkout main
git pull --ff-only origin main
```

Before push, and after every rebase:

```bash
git fetch origin
git rebase origin/main
```

Resolve conflicts carefully (stop and ask if unclear), re-run all checks, then
push directly to `origin main` (`git push origin main`). Always push directly to
`main`; do not create feature branches or PRs unless Mahmud approved a specific
work branch. Approved work branches must also be rebased on `origin/main` before
pushing. Never force-push `main` or any shared branch. Inspect `git status` and
`git diff`; never commit unrelated dirty files such as `package-lock.json`.

## 3. Exception

`typescript-eslint` does not support TypeScript 7 yet. Do not downgrade
TypeScript or add ESLint.

## 4. Before every push to `main`

`npm run typecheck`, `npm run build`, `npm run test:gate`, `npm run test:sync`,
and Python tests. Small, single-purpose commits directly on `main`.

---

# Project Git Workflow

Whenever code or project files are modified in this repository:

1. Verify only the current checklist item changed; never batch items.
2. Run relevant build, typecheck, tests, and link/diff checks when applicable.
3. Inspect `git status` and `git diff` to ensure no unintended files, build
   artifacts, secrets (such as `.env`), or unrelated dirty `package-lock.json`
   are staged.
4. Verify the `origin` remote points to
   `https://github.com/iammahmudhasan/Craftly-Corpus-Generator.git`.
5. Before every push, run `git fetch origin` and `git rebase origin/main`. If a
   conflict is unclear, stop and ask; never guess-merge. Re-run checks after
   the rebase.
6. Stage only relevant changes, create a clear commit message, and push
   directly to `origin main` (`git push origin main`) or to an explicitly
   approved work branch after rebasing on `origin/main`. Do not create feature
   branches or open PRs without Mahmud's approval. Never force-push `main` or a
   shared branch.
7. Tick the checklist item only after it is tested, verified, committed, and
   pushed.
