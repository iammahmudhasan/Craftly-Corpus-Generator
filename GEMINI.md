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
`docs/architecture/migration-roadmap.md`, `docs/architecture/backend-conventions.md`,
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

## 3. Git sync (mandatory)

Before changes:

```bash
git checkout main
git pull --ff-only origin main
```

Before push:

```bash
git fetch origin
git rebase origin/main
```

Resolve conflicts locally, re-run checks, then push directly to `origin main`
(`git push origin main`). Always push directly to `main`; do not create feature
branches or PRs; never force-push `main`.

## 3. Exception

`typescript-eslint` does not support TypeScript 7 yet. Do not downgrade
TypeScript or add ESLint.

## 4. Before every push to `main`

`npm run typecheck`, `npm run build`, `npm run test:gate`, `npm run test:sync`,
and Python tests. Small, single-purpose commits directly on `main`.

---

# Project Git Workflow

Whenever code or project files are modified in this repository:

1. Verify the changes (run relevant build, typecheck, or tests when applicable).
2. Inspect `git status` and `git diff` to ensure no unintended files, build
   artifacts, or secrets (such as `.env`) are staged.
3. Verify the `origin` remote points to
   `https://github.com/iammahmudhasan/Craftly-Corpus-Generator.git`.
4. Before pushing, run `git fetch origin` and `git rebase origin/main`, resolve
   any conflicts, and re-run the checks.
5. Stage the relevant changes, create a clear commit message, and push directly
   to `origin main` (`git push origin main`). Do not create feature branches or
   open PRs.
