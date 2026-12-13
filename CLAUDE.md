# CLAUDE.md — instructions for Claude Code

@AGENTS.md

`AGENTS.md` is authoritative. These rules are **not optional**.

## 0. Compliance gate — first action of every task

Run `node -v`, `npm outdated`, check `tailwindcss`/`typescript` in
`package.json`, check `docs/decisions/*.md` for stale version claims, and list
any `src` file over 400 lines. Print:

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

## 2. Architecture — vertical modules with internal MVC layers

Each domain is a self-contained module under `src/features/<module>/`:

```text
src/features/<module>/
  <module>.service.ts      # data/API only, no React
  <module>.controller.ts   # hooks/state/actions
  <module>.model.ts        # pure domain rules
  <module>.constants.ts
  <module>.types.ts
  components/              # module view components
  index.ts                 # public API
```

- Each module owns its service, controller, model, constants, types, and views.
- Other modules import only from `<module>/index.ts`.
- `src/lib`, `src/components`, `src/context`, `src/types` are for shared code only.
- Never append to a file over 400 lines; move code into its module.
- `src/App.tsx` is wiring only.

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
