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

Do not write feature code while any check fails. Fix it yourself in a small PR —
upgrade deps, correct stale docs, or split the oversized file. Never ask the
maintainer to do it.

If the contributor says "later" or ignores it, the gate is still FAIL: repeat the
failing check at the start of every subsequent task until it passes.

## Known debt that must be cleared

- `docs/decisions/0001-lint-tooling.md` says TypeScript `5.9.3`; repo is
  `^7.0.2`. Fix the ADR.
- **17 files** currently exceed 400 lines (the gate command is authoritative).
  Largest: `UploadsTable.tsx` (4,994), `WorkspaceSections.tsx` (3,544),
  `UploadZone.tsx` (1,809), `r12Validator.ts` (1,344), `CliAccessCard.tsx` (956).
  The next refactor PR must reduce at least one.

"Don't grow it" is not compliance. Split incrementally in small PRs.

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

Before changes: `git checkout main`, `git pull --ff-only origin main`, then
create a branch.

Before push: `git fetch origin`, `git rebase origin/main`, resolve conflicts,
re-run checks. Never push directly to `main`; never force-push `main`.

## Exception

`typescript-eslint` does not support TypeScript 7 yet. Do not downgrade
TypeScript or add ESLint.

## Before committing

`npm run typecheck`, `npm run build`, `npm run test:gate`, `npm run test:sync`,
and Python tests. Small, single-purpose PRs; no secrets, no `.local/`, no
`--no-verify`.
