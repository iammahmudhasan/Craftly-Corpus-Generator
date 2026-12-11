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
PR (upgrade deps, correct docs, split files). Never ask the maintainer to do it.

**If the contributor says "later" or ignores it, the gate is still FAIL.** Repeat
the failing check at the start of every subsequent task until it passes. A prior
refusal is not permission to stop mentioning it.

## 1. Current known debt — gate is FAILING today

- `docs/decisions/0001-lint-tooling.md` says TypeScript `5.9.3`; repo is
  `^7.0.2`. Fix the ADR.
- **17 files** currently exceed 400 lines (the gate command is authoritative).
  Largest: `UploadsTable.tsx` (4,994), `WorkspaceSections.tsx` (3,544),
  `UploadZone.tsx` (1,809), `r12Validator.ts` (1,387), `CliAccessCard.tsx` (956).
  The next refactor PR must reduce at least one; "don't grow it" is not
  compliance.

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
git checkout -b <type>/<short-name>
```

Before push:

```bash
git fetch origin
git rebase origin/main
```

Resolve conflicts, re-run checks, then push. Never push directly to `main`;
never force-push `main`.

## 3. Exception

`typescript-eslint` does not support TypeScript 7 yet. Do not downgrade
TypeScript or add ESLint.

## 4. Before a PR

`npm run typecheck`, `npm run build`, `npm run test:gate`, `npm run test:sync`,
and Python tests. Small, single-purpose PRs.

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
5. Stage the relevant changes, create a clear commit message, and push to
   `origin` on your feature branch. Never push directly to `main`; open a PR.
