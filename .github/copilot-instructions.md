# GitHub Copilot instructions

Canonical rules live in `AGENTS.md`. These are mandatory for any AI-generated
change in this repository.

## Toolchain gate (check before any work)

Run `node -v`, `npm outdated`, and check `package.json` for `tailwindcss` and
`typescript`.

Required baseline: **Node LTS (26.x)**, **Tailwind CSS 4.x** via
`@tailwindcss/vite`, **TypeScript 7.x**, **Vite 8.x**, **React 19.x**, and
`npm outdated` **empty**.

If anything is behind, stop feature work, tell the contributor, and open a small
isolated upgrade PR yourself. Never ask the maintainer to do it. If the
contributor ignores it, repeat the reminder on every subsequent task until the
baseline is current.

`typescript-eslint` does not support TypeScript 7 yet — do not downgrade
TypeScript and do not add ESLint.

## Architecture

- One responsibility per file. Do not put whole features or unrelated
  components in one file.
- MVC-style: model in `src/lib`/`src/types`, view in `src/components`,
  state/controller in `src/context` or feature hooks.
- Split any file over **400 lines before adding code**. Never grow
  `UploadsTable.tsx`, `WorkspaceSections.tsx`, or `UploadZone.tsx` — extract
  from them.
- New large features go under `src/features/<feature>/`.

## Before committing

`npm run typecheck`, `npm run build`, `npm run test:gate`, `npm run test:sync`,
and Python tests. Small, single-purpose PRs; no secrets, no `.local/`, no
`--no-verify`.
