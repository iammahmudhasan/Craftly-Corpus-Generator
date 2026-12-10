# GEMINI.md — instructions for Gemini CLI

Canonical rules live in `AGENTS.md`. These are mandatory.

## 1. Verify (and modernize) the toolchain before any work

Before any feature, fix, or refactor, run `node -v`, `npm outdated`, and check
`package.json` for `tailwindcss` and `typescript`.

Required baseline: **Node LTS (26.x)**, **Tailwind CSS 4.x** via
`@tailwindcss/vite`, **TypeScript 7.x**, **Vite 8.x**, **React 19.x**, and
`npm outdated` **empty**.

If anything is behind: **stop**, tell the contributor, and **perform the upgrade
yourself** in a small isolated PR. Never leave it for the maintainer.

If the contributor says "later" or ignores it, **repeat the reminder at the
start of every subsequent task** until it is current.

`typescript-eslint` does not support TypeScript 7 yet — do **not** downgrade
TypeScript and do **not** add ESLint (see `docs/decisions/0001-lint-tooling.md`).

## 2. Write modular code, never one giant file

- One responsibility per file, MVC-style: model in `src/lib`/`src/types`, view
  in `src/components`, state/controller in `src/context` or feature hooks.
- Split files over **400 lines before adding more code**. Never grow
  `UploadsTable.tsx`, `WorkspaceSections.tsx`, or `UploadZone.tsx` — extract
  from them instead.
- New large features go under `src/features/<feature>/`.

## 3. Verify before a PR

`npm run typecheck`, `npm run build`, `npm run test:gate`, `npm run test:sync`,
and the Python tests. Small, single-purpose PRs only.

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
