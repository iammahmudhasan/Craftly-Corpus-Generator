# GitHub Copilot instructions

Canonical rules: `AGENTS.md`. These are **mandatory**, not suggestions.

## Compliance gate — before any work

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

Do not write feature code while any check fails. Fix it yourself in a small
isolated commit on `main` — upgrade deps, correct stale docs, or split the
oversized file. Never ask the maintainer to do it.

If the contributor says "later" or ignores it, the gate is still FAIL: repeat the
failing check at the start of every subsequent task until it passes.

## Oversized file debt — gate is PASS today

- **0 files** exceed 400 lines (the gate command is authoritative).
  Keep every new and modified `src` file at or below 400 lines (`<= 300` target).

## Architecture — vertical modules with internal MVC layers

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

## Git sync (mandatory)

Before changes: `git checkout main`, `git pull --ff-only origin main` (work
directly on `main`; do not create branches or PRs).

Before push: `git fetch origin`, `git rebase origin/main`, resolve conflicts,
re-run checks, then run `git push origin main`. Never force-push `main`.

## Exception

`typescript-eslint` does not support TypeScript 7 yet. Do not downgrade
TypeScript or add ESLint.

## Before pushing to `main`

`npm run typecheck`, `npm run build`, `npm run test:gate`, `npm run test:sync`,
and Python tests. Small, single-purpose commits on `main`; no secrets, no
`.local/`, no `--no-verify`.
