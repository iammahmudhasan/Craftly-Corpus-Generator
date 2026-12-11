# AGENTS.md — AI contributor instructions

Canonical rules for **every AI coding agent** in this repository.
Mirrored in `CLAUDE.md`, `GEMINI.md`, `.github/copilot-instructions.md`,
`.cursor/rules/project.mdc`, and `.windsurfrules`. This file wins on conflict.

> These rules are **not suggestions**. An agent that cannot pass the compliance
> gate below may not write feature code. It must fix the gate first, or keep
> telling the contributor it is blocked.

---

## 0. COMPLIANCE GATE — run before EVERY task, in EVERY session

Your **first action** on any request is to run this audit and print the result.
Do not write feature code before it passes.

```bash
node -v
npm outdated
node -e "const p=require('./package.json'); console.log('tailwind:', p.devDependencies.tailwindcss, 'typescript:', p.devDependencies.typescript)"
grep -n "5\.9\.3\|~5\.9\.3\|7\.0\.2" docs/decisions/0001-lint-tooling.md
find src -type f \( -name '*.ts' -o -name '*.tsx' \) -print0 | xargs -0 wc -l | awk '$1 > 400 && $2 != "total" {print}'
```

Print exactly this block before doing anything else:

```text
COMPLIANCE CHECK
- Toolchain:     PASS / FAIL
- Documentation: PASS / FAIL
- File size:     PASS / FAIL (N files over 400 lines)
- Required actions: <list, or "none">
```

### Pass criteria

| Check | PASS when |
| --- | --- |
| **Toolchain** | Node **LTS 26.x**, Tailwind **4.x** via `@tailwindcss/vite`, TypeScript **7.x**, Vite **8.x**, React **19.x**, and `npm outdated` is **empty** |
| **Documentation** | Every factual claim in `docs/decisions/*.md`, `README`, and `AGENTS.md` matches the repo (versions, paths, commands, file sizes) |
| **File size** | **No** source file exceeds **400 lines** |

### If ANY check fails

1. **STOP.** Do not start the requested feature or bug fix.
2. Show the failing check to the contributor in plain language.
3. **Fix it yourself**, in a small isolated PR:
   - toolchain → upgrade deps, lockfile, config, build fixes;
   - documentation → correct the stale claim;
   - file size → split the oversized file.
4. Verify everything (section 4), then continue with the original task.
5. **Never ask the maintainer to do the fix.** You do it.

### Recurring reminder rule — mandatory

If the contributor says *"later," "not now," "skip it," "we don't do that,"* or
simply moves on, the gate is **still FAIL**. At the start of **every** subsequent
task/session you must:

- print the COMPLIANCE CHECK block again,
- state which check is still failing,
- state that feature work is blocked until it is fixed,
- offer the fix PR again.

A previous refusal is **not** permission to stop mentioning it. Do not silently
continue. Do not bury it in a footnote.

### When the requested work *is* the fix

If the contributor explicitly asks for a feature while the gate is red, the
compliance fix is not optional and must be part of the same effort (its own
commit/PR first). Do not mix it into the feature PR.

### Toolchain exception

`typescript-eslint` does not support TypeScript 7 yet. **Do not downgrade
TypeScript** and **do not add ESLint** until it does. Lint stays deferred, but
the ADR describing that decision must still be factually correct.

---

## 0.5 GIT SYNC GATE — pull before changes, sync before push

### Before making any change

```bash
git checkout main
git pull --ff-only origin main
git checkout -b <type>/<short-name>
```

- Never start work on a stale branch or a stale `main`.
- If `--ff-only` fails, stop and reconcile first; do not build on a diverged
  `main`.

### Before every push / PR

```bash
git fetch origin
git rebase origin/main
```

- Resolve conflicts locally, then re-run the full verification in section 4.
- If your own feature branch was rebased after being pushed, update it with
  `git push --force-with-lease origin <branch>`.
- **Never force-push `main`.**
- **Never push directly to `main`.** All work goes through a PR.
- Before `git push`, run `git status` and `git diff` and confirm only intended
  files are included.
- If a rebase conflict is unclear, stop and ask; never guess-merge.

---

## 1. Known debt that MUST be cleared (not grandfathered forever)

The gate is currently **FAILING**. These are not acceptable steady states:

### 1.1 Stale documentation (documentation gate = FAIL)

`docs/decisions/0001-lint-tooling.md` still says the project uses TypeScript
`5.9.3` / `~5.9.3`. The repo is on `^7.0.2`. **Fix this ADR** so it states the
current version and that lint remains deferred because `typescript-eslint` does
not support TS 7.

### 1.2 Oversized files (file-size gate = FAIL)

The gate command is authoritative. Current failures (**17 files**):

| File | Lines |
| --- | ---: |
| `src/components/UploadsTable.tsx` | 4,994 |
| `src/components/WorkspaceSections.tsx` | 3,544 |
| `src/components/UploadZone.tsx` | 1,809 |
| `src/lib/r12Validator.ts` | 1,344 |
| `src/components/CliAccessCard.tsx` | 956 |
| `src/lib/workspaceDepartments.ts` | 917 |
| `src/context/AuthContext.tsx` | 863 |
| `src/lib/bulkDelete.ts` | 840 |
| `src/components/AccountProfileSection.tsx` | 631 |
| `src/components/CorpusLeaderboardCard.tsx` | 586 |
| `src/components/AvatarCropEditor.tsx` | 517 |
| `src/lib/uploadDedupe.ts` | 495 |
| `src/lib/workspaceWork.ts` | 472 |
| `src/components/AuthScreen.tsx` | 435 |
| `src/App.tsx` | 435 |
| `src/components/ProfileModal.tsx` | 433 |
| `src/lib/profileHelpers.ts` | 406 |

"Don't make it bigger" is **not** compliance. As long as any file above is over
400 lines, the gate is FAIL and the next refactor PR must **reduce** at least
one of them. Split incrementally; never attempt a full rewrite in a single PR.

Order suggestion: smallest first for momentum (`profileHelpers` →
`ProfileModal` → `AuthScreen` …), then the giants (`UploadZone` →
`WorkspaceSections` → `UploadsTable`). The contributor may choose any order;
doing nothing is not an option.

Once a file is under 400 lines, remove it from this list and from the mirrors.
Re-run the gate command after every split.

---

## 2. Architecture — vertical modules, each with its own MVC layers

This is a **modular MVC** codebase. Organise by **domain module**, not by
horizontal file type. A module is a vertical slice that owns everything it
needs.

### Module anatomy

Create/reuse modules under `src/features/<module>/` — this is the canonical
module root. Do not invent a second module directory.

```text
src/features/<module>/
  <module>.service.ts      # data access / API / Supabase; no React
  <module>.controller.ts   # state, actions, orchestration (hooks)
  <module>.model.ts        # domain entities + pure business rules
  <module>.constants.ts    # module constants / config
  <module>.types.ts        # module types
  components/              # module-specific view components
  <module>.view.tsx        # module entry view (optional)
  index.ts                 # public API — the only thing other modules import
```

- Every module owns its **service, controller, model, constants, types, and
  views**. Do not scatter a module's pieces across the repo.
- **Service** is the only layer that talks to Supabase / HTTP / storage / files.
- **Controller** exposes hooks and actions to the view; no direct data access.
- **Model** holds pure logic and is unit-testable without React.
- **No JSX** in service/model; **no data fetching** in view components.
- Other modules may import only from `<module>/index.ts`. Never reach into
  another module's internals.
- No circular dependencies between modules.

### Shared code is the exception

- `src/lib/` — only truly cross-module utilities (formatting, retry, generic
  helpers). No feature-specific logic.
- `src/components/` — only shared UI primitives used by 2+ modules.
- `src/context/` — app-wide providers only.
- `src/types/` — global shared types only; module types stay in the module.

If code is used by one module, it lives in that module.

### Rules

- **One file = one responsibility.** Never put a whole module or a set of
  unrelated components in one file.
- `src/App.tsx` is wiring only — no business logic.
- New code goes to the owning module; never append to an oversized file.
- Migrate existing horizontal code into its module as you touch it; do not leave
  a parallel structure behind.
- Python (`static-suite/`) mirrors the same module boundaries. Do not duplicate
  screening rules between Python and TypeScript; one source of truth.

### Hard limits (enforced by the gate)

| Size | Rule |
| --- | --- |
| ≤ 300 lines | target |
| 300–400 lines | allowed, but prefer extracting |
| **> 400 lines** | **gate FAIL — split before adding any code** |

---

## 3. How to split — move code into its module

Split by **domain**, then separate the module's internal MVC layers:

1. Create or reuse `src/features/<module>/`.
2. Move data access → `<module>.service.ts`.
3. Move state/effects/actions → `<module>.controller.ts` (hooks).
4. Move pure rules/entities → `<module>.model.ts`.
5. Move constants/types → `<module>.constants.ts` / `<module>.types.ts`.
6. Move JSX → `components/` or `<module>.view.tsx`.
7. Expose only what other modules need via `index.ts`.
8. Keep tests next to the module (`<module>.test.ts` or `__tests__/`).

- One PR = one meaningful extraction. It must build, typecheck, and pass all
  checks before the next extraction.
- Never leave a parallel copy behind after moving code.
- Update the known-debt list in this file and the mirrors when a file drops
  under 400 lines.

### Suggested module targets

| Current file | Module |
| --- | --- |
| `UploadsTable.tsx` | `src/features/uploads/` — `uploads.service.ts`, `uploads.controller.ts`, `uploads.model.ts`, `uploads.constants.ts`, `uploads.types.ts`, `components/UploadsTable.tsx`, `components/UploadsRow.tsx`, `components/UploadsFilters.tsx`, `components/UploadsToolbar.tsx` |
| `UploadZone.tsx` | `src/features/uploads/` — `components/UploadZone/` with `UploadZone.tsx`, `UploadDropArea.tsx`, `UploadProgress.tsx`, controller `useUploadQueue.ts` |
| `WorkspaceSections.tsx` | `src/features/workspace/` — `workspace.service.ts`, `workspace.controller.ts`, `workspace.model.ts`, `workspace.constants.ts`, `workspace.types.ts`, `sections/<Section>.tsx` |
| `AuthContext.tsx`, `AuthScreen.tsx` | `src/features/auth/` — `auth.service.ts`, `auth.controller.ts`, `auth.model.ts`, `auth.constants.ts`, `auth.types.ts`, `components/` |
| `r12Validator.ts`, R12 logic | `src/features/r12/` — `r12.service.ts`, `r12.controller.ts`, `r12.model.ts`, `r12.constants.ts`, `r12.types.ts` |

---

## 4. Verify before every PR

```bash
npm run typecheck
npm run build
npm run test:gate
npm run test:sync
(cd static-suite && python -m unittest discover -v)
```

- Small, single-purpose PRs only.
- Never mix behavior changes with refactors or formatting.
- CI must be green: `typecheck`, `build`, `gate`, `python`, `sync`.

---

## 5. Documentation is part of the change

- When you change a dependency, command, path, or structure, update the docs in
  the **same PR**: `README`, `docs/decisions/*`, and this file if affected.
- Stale docs are a gate failure, not a follow-up.
- If you discover drift, fix it immediately (small PR) and note it.

---

## 6. Safety rules

- Never commit secrets or `.env*` files (`.env.local`, keys, tokens).
- Never commit `.local/` (local-only UI preview tooling) or `dist/`.
- Do not use `git commit --no-verify`.
- Do not mass-format unrelated files.
- Keep `supabase/migrations/` and `supabase/schema.sql` in sync; no third
  source of truth.
- Prefer generated Supabase types over hand-written row types.

---

## 7. Project map

- `src/features/<module>/` — vertical modules; each owns `service`, `controller`,
  `model`, `constants`, `types`, `components`, and `index.ts`
- `src/features/<module>/index.ts` — the module's public API
- `src/components/` — shared UI primitives only
- `src/lib/` — cross-module utilities only
- `src/context/` — app-wide providers only
- `src/types/` — global shared types only
- `scripts/` — Node verification/maintenance scripts
- `static-suite/` — Python reference suite
- `supabase/` — schema, migrations, edge functions
- `.github/workflows/ci.yml` — CI (five checks)

---

**Definition of done:** compliance gate PASS, files split and under 400 lines,
docs current, all checks green, small reviewable PR.
