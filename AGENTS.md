# AGENTS.md — AI contributor instructions

Canonical rules for **every AI coding agent** working in this repository.
Tool-specific files mirror these rules:

- `CLAUDE.md` (Claude Code)
- `GEMINI.md` (Gemini CLI)
- `.github/copilot-instructions.md` (GitHub Copilot)
- `.cursor/rules/project.mdc` (Cursor)
- `.windsurfrules` (Windsurf)

If a tool reads only its own file, that file still repeats the non-negotiables
below. This file wins when they disagree.

---

## 1. MANDATORY FIRST STEP — verify the toolchain before any work

Before starting **any** feature, bug fix, or refactor, run:

```bash
node -v
npm outdated
node -e "const p=require('./package.json'); console.log('tailwind:', p.devDependencies.tailwindcss, 'typescript:', p.devDependencies.typescript)"
```

Required baseline:

| Item | Required |
| --- | --- |
| Node.js | Latest **Active LTS** (currently **26.x**); `.nvmrc` + CI match |
| Tailwind CSS | **4.x**, via `@tailwindcss/vite` (no `postcss.config.js`, no `autoprefixer`) |
| TypeScript | **7.x** |
| Vite | **8.x** |
| React | **19.x** |
| Dependencies | `npm outdated` must be **empty** |

If anything is behind:

1. **STOP.** Do not start the requested feature/bug fix.
2. Tell the contributor exactly what is behind and offer to open a small,
   isolated upgrade PR.
3. **Do the upgrade yourself** — dependencies, lockfile, config, and any build
   fixes — verify it, and open the PR. **Never ask the maintainer to do it.**
4. Only after it is merged/verified, continue with the original task.

### Recurring reminder rule (do not let this slide)

A contributor saying *"later," "not now," "skip it,"* or simply moving on does
**not** satisfy this policy. At the start of **every** subsequent task/session,
repeat that the toolchain is still behind and that feature work should wait for
the upgrade. Do not silently continue.

### One deliberate exception

`typescript-eslint` does not yet support TypeScript 7. **Do not downgrade
TypeScript** to satisfy lint, and **do not add ESLint** until it supports TS 7.
Lint is intentionally deferred — see `docs/decisions/0001-lint-tooling.md`.

---

## 2. Architecture — modular, MVC-style, one responsibility per file

- **Never** put a whole feature, page, or unrelated set of components into one
  file. One file = one clear responsibility.
- Keep the layers separate:
  - **Model** — `src/lib/` and `src/types/`: data access, pure business logic,
    helpers. No JSX.
  - **View** — `src/components/`: presentational and feature UI.
  - **Controller / state glue** — `src/context/` and feature hooks.
  - **Feature module** — `src/features/<feature>/` for larger domains:
    `model.ts`, `view.tsx`, `hooks.ts`, `types.ts`.
- Keep React components thin. Extract logic into hooks and pure functions.
- `src/App.tsx` is wiring only — no new business logic in it.
- Python (`static-suite/`) follows the same modularity. Do **not** duplicate
  screening rules between Python and TypeScript; keep one source of truth.

### File size limits

| Size | Action |
| --- | --- |
| ≤ 300 lines | Normal |
| 300–400 lines | Flag it; prefer extracting before adding |
| > 400 lines | **Must be split before adding more code** |

Known oversized files that must **not** grow — extract when you touch them:

- `src/components/UploadsTable.tsx` — ~4,900 lines
- `src/components/WorkspaceSections.tsx` — ~3,000 lines
- `src/components/UploadZone.tsx` — ~1,000 lines

---

## 3. Splitting big files

When you need to change one of the oversized files (or any file over the limit),
split it **incrementally**, in small PRs that keep the app working:

- Extract presentational subcomponents into their own files.
- Extract data access and pure logic into `model.ts` / `lib/` modules.
- Extract state and effects into custom hooks.
- Extract shared types and constants into `types.ts` / `constants.ts`.
- Prefer composition over a single monolithic component.

Suggested targets:

- `UploadsTable` → `features/uploads/` with `UploadsTable.tsx`,
  `UploadsRow.tsx`, `UploadFilters.tsx`, `UploadToolbar.tsx`, `useUploads.ts`,
  `model.ts`, `types.ts`.
- `WorkspaceSections` → one file per section under
  `features/workspace/sections/`.
- `UploadZone` → `features/uploads/UploadZone/` with `UploadZone.tsx`,
  `UploadDropArea.tsx`, `UploadProgress.tsx`, `useUploadQueue.ts`.

Do not attempt a giant all-at-once rewrite. Each split PR must build, typecheck,
and pass the existing checks.

---

## 4. Verify before every PR

```bash
npm run typecheck
npm run build
npm run test:gate
npm run test:sync
(cd static-suite && python -m unittest discover -v)
```

- Keep PRs **small and single-purpose**.
- Never mix behavior changes with formatting or refactors.
- CI must be green: `typecheck`, `build`, `gate`, `python`, `sync`.

---

## 5. Safety rules

- Never commit secrets or `.env*` files (`.env.local`, keys, tokens).
- Never commit `.local/` (local-only UI preview tooling) or `dist/`.
- Do not use `git commit --no-verify`.
- Do not mass-format unrelated files.
- Keep the two schema sources (`supabase/migrations/` and `supabase/schema.sql`)
  in sync; do not create a third source of truth.
- Prefer generated Supabase types over hand-written row types.

---

## 6. Project map

- `src/components/` — React UI
- `src/context/` — app-level state (auth, workspace)
- `src/lib/` — domain logic, data access, helpers
- `src/types/` — shared types
- `scripts/` — Node verification and maintenance scripts
- `static-suite/` — Python reference suite
- `supabase/` — schema and migrations
- `.github/workflows/ci.yml` — CI (five checks)

---

**Definition of done for every contribution:** toolchain current, changes split
into focused files, all checks green, and a small reviewable PR.
