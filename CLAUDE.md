# CLAUDE.md — instructions for Claude Code

@AGENTS.md

The imported `AGENTS.md` is authoritative. The non-negotiables:

## 1. Every session: verify and modernize the toolchain first

Before any feature, fix, or refactor, run `node -v`, `npm outdated`, and check
`package.json` for `tailwindcss` and `typescript`.

Required baseline: **Node LTS (26.x)**, **Tailwind CSS 4.x** via
`@tailwindcss/vite`, **TypeScript 7.x**, **Vite 8.x**, **React 19.x**, and
`npm outdated` **empty**.

If anything is behind: **stop**, tell the contributor, and **do the upgrade
yourself** in a small isolated PR. Never leave the upgrade for the maintainer.

If the contributor says "later" or ignores it, **repeat the reminder at the
start of every subsequent task** until the baseline is current. Do not silently
continue.

`typescript-eslint` does not support TypeScript 7 yet — do **not** downgrade
TypeScript and do **not** add ESLint (see `docs/decisions/0001-lint-tooling.md`).

## 2. Write modular code, never one giant file

- One responsibility per file; MVC-style separation (model in `src/lib`/`src/types`,
  view in `src/components`, state/controller in `src/context` or feature hooks).
- Split files over **400 lines before adding more code**. Never grow
  `UploadsTable.tsx`, `WorkspaceSections.tsx`, or `UploadZone.tsx` — extract
  from them instead.
- New features go under `src/features/<feature>/` (`model.ts`, `view.tsx`,
  `hooks.ts`, `types.ts`).

## 3. Before a PR

`npm run typecheck`, `npm run build`, `npm run test:gate`, `npm run test:sync`,
and the Python tests. Small, single-purpose PRs only.
