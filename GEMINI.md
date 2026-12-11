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
  `UploadZone.tsx` (1,809), `r12Validator.ts` (1,344), `CliAccessCard.tsx` (956).
  The next refactor PR must reduce at least one; "don't grow it" is not
  compliance.

## 2. Architecture

- One responsibility per file; MVC-style: model in `src/lib`/`src/types`, view
  in `src/components`, state/controller in `src/context` or feature hooks.
- New large features → `src/features/<feature>/`.
- Never append new code to a file already over 400 lines.
- `src/App.tsx` is wiring only.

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
4. Stage the relevant changes, create a clear commit message, and push to
   `origin` on the active branch (default: `main`).
