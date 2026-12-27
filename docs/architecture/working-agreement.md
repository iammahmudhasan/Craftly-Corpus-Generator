# Working on Craftly — live-project contributor and AI protocol

Craftly is a **live production project**. It is not a throwaway demo or a
practice repository. A careless refactor can lose corpus archives, expose
private chat/meeting data, lock out members, or break uploads for active
contributors. Read this file fully before changing code, migrations, CI, or
configuration.

This file is mandatory for every contributor and every AI tool (Claude,
Gemini, Codex, Cursor, Copilot, Windsurf, or a local agent). `AGENTS.md` is
canonical; this file explains the working protocol in detail. If this file and
a mirror disagree, `AGENTS.md` wins.

## 1. Who may change what

- **Mahmud is the repository maintainer.** Only Mahmud may authorize production
  access, production deploys, production database/storage changes, or secret
  rotation. Everyone else works locally or on an approved work branch and
  hands off changes for review.
- **If you are not Mahmud, do not start a code or migration task unless you
  have enough AI plan/quota and context to finish the entire item**, including
  implementation, tests, verification, and a clean handoff. The work must not
  run out mid-item and leave a broken repository.
- If your AI quota, context window, or session time is close to running out,
  **stop before editing**. Commit nothing half-finished; report a clean
  checkpoint instead.
- Never put production credentials, service-role keys, database URLs, API
  keys, or real member data into an AI prompt, issue, commit, log, or test
  fixture.
- Contributors without production access must use local staging and read-only
  checks. Production access is not a shortcut for testing.

## 2. One item at a time — hard gate

The checklist in [`todo-checklist.md`](todo-checklist.md) is ordered. Execute
it like this:

1. Read the first unchecked item and every file it references.
2. Confirm that only that item is in scope. Do not batch multiple items.
3. Implement the smallest complete change for that item.
4. Add/update every required test for that item.
5. Run the checks required by that item and the per-commit micro checklist.
6. Inspect `git status` and `git diff`; confirm only intended files changed.
7. Commit with one clear message and update the checkbox in the same commit.
8. Push following the git sync rule in section 8.
9. Only after the item is verified, clean, and pushed may you read the next
   unchecked item.

**Never do all changes at once.** No big-bang rewrite, no “while I am here”
edits, no combining refactoring + behavior change + dependency upgrade +
database migration + formatting in one commit. If an item is blocked, stop
and report the blocker instead of quietly moving to a different item.

## 3. Start of every Claude / Gemini / AI session

These tools may load different instruction files:

- Claude reads `CLAUDE.md`;
- Gemini reads `GEMINI.md`;
- other tools may read `AGENTS.md`, the project skill, or their own mirror.

All mirrors repeat the critical rules. Never rely only on what your tool
auto-loads, and never rely on memory from an earlier session.

Run the compliance gate from `AGENTS.md` first. Then read:

- `AGENTS.md`
- `.opencode/skills/craftly-architecture/SKILL.md`
- `docs/architecture/working-agreement.md` (this file)
- `docs/architecture/backend-conventions.md`
- `docs/architecture/frontend-conventions.md`
- `docs/architecture/todo-checklist.md` (next unchecked item only)
- `docs/decisions/0056-backed-by-api.md`

Paste this prompt into Claude or Gemini at the start of a session:

```text
You are working on Craftly, a live production repository. Follow AGENTS.md,
the craftly-architecture skill, working-agreement.md, backend-conventions.md,
and frontend-conventions.md. Read todo-checklist.md and identify ONLY the next
unchecked item. Do not edit code yet.

Print:
1. COMPLIANCE CHECK block from AGENTS.md
2. current branch and git status
3. exact next checklist item ID and title
4. files you will read/change and the tests you will add
5. any live-project risk or missing information

Then wait for confirmation. After confirmation, complete only that one item,
run its tests and checks, show the end-of-item report, update its checkbox,
commit, and push according to the git sync rule.
```

At the end of each item, report in this format:

```text
Completed item: <checklist ID and title>
Files changed: <paths>
Tests/checks run: <commands and results>
Risks/open notes: <none or details>
Next unchecked item: <ID and title>
```

## 4. Live-production safety rules

- **Never test against production.** Use local staging, fixtures, and mocks.
  Read-only production checks are allowed only when explicitly authorized.
- **Never edit an already-applied migration.** Add a new migration. One
  logical database change = owning `database/schema/*.sql` fragment edit +
  one timestamped migration + regenerated `database/schema.sql`.
- Before a production schema change, confirm a fresh backup exists and the
  change has no dangerous table locks. Use expand-contract:
  add new structures first, deploy compatible code, backfill in small batches,
  verify, switch reads/writes, and remove old structures in a later release.
- Never drop/rename columns, tables, functions, storage objects, users, or
  audit records in the same release that introduces the replacement. Removing
  old paths is a separate verified step after a safe observation period.
- Keep old clients working during a migration. Do not break the current
  endpoints or UI until the replacement is live and verified. Prefer shadow
  reads/writes, feature flags, or a canary where practical.
- Every migration/deploy needs a rollback or forward-fix plan, a verification
  step, and a post-deploy health check. If rollback is unclear, stop.
- Never log or return secrets, tokens, cookies, API keys, database URLs,
  plaintext chat/meeting content, E2E keys, or private file content.
- Never commit `.env*`, `.local/`, `dist/`, credentials, or generated secrets.
- Never run mass delete/update scripts on production without explicit owner
  approval, a dry run, and a backup.
- Do not install or upgrade a dependency unless the current item requires it.
  Check the lockfile and docs in the same change; never commit unrelated
  lockfile noise.

## 5. Tests are required for every code change

No implementation is complete without tests. Pure documentation-only changes
may skip code tests but must pass link checks, `git diff --check`, and the
existing documentation-safe checks.

Recommended test stack (add it in the frontend/backend foundation phase):

- **Vitest** — unit and integration tests for backend, frontend, contracts,
  and shared helpers.
- **Supertest** — backend Express route tests.
- **React Testing Library** — frontend component and hook behavior tests.
- **MSW** — mock `/api/v1/*` in frontend tests; never mock away the backend
  module under test.
- Existing local staging PostgreSQL — DB, RLS, SQL function, migration, and
  transaction tests.

Minimum test matrix:

- Every backend route: success, 400 validation, 401 unauthenticated, 403 wrong
  role/owner, 404 where relevant, 409 conflict where relevant.
- Every list/search/filter/sort/pagination endpoint: valid filters, every
  operator, invalid fields/operators, escaped wildcards, pagination bounds,
  max limit, stable `id` tie-breaker, count/meta, injection-shaped strings.
- Every service rule: ownership and role checks, forbidden client-supplied
  role/user ids, transaction rollback, retry/error mapping.
- Every bug fix: a regression test that would fail before the fix and pass
  after it.
- Every frontend hook/store/component: loading, success, empty, error,
  unauthorized/forbidden, and user interaction behavior. Snapshot-only tests
  are not enough.
- Every schema change: generated schema matches fragments, empty-DB apply,
  migration replay equivalence, newest migration applies twice, and role/RLS
  behavior where relevant.
- Tests must be deterministic and isolated. Never depend on production data,
  live network calls, current time without freezing, or test order.

No commit/PR is complete with skipped, missing, or failing tests. If a test
cannot be written for a real reason, stop and explain why instead of silently
omitting it.

## 6. Senior full-stack engineer standard

Act as a senior full-stack architect/developer, not a code generator:

- Read the existing implementation, tests, SQL, and docs before editing. Do
  not guess file contents, column names, RPC signatures, or API shapes.
- Preserve behavior outside the current item. Make the smallest safe change.
- Use meaningful domain names. Say `archiveAccessLog`, `uploadQueue`,
  `memberIdentityFile`, `canApproveCase`; do not use vague names such as
  `data`, `item`, `temp`, `utils2`, `stuff`, or `handleData`.
- Functions are verb phrases (`loadUploadQueue`, `assertCaseOwner`); boolean
  variables start with `is/has/can/should`; event handlers use `handle*` or
  `on*` consistently; selectors use `select*`.
- Prefer clear, boring code over clever abstractions. Extract a helper when
  the same rule is needed twice; do not create a generic framework for one
  use.
- Do not use `any`, `as unknown as`, `@ts-ignore`, non-null `!` as a
  shortcut, dead code, commented-out code, placeholder `TODO` implementations,
  or swallowed errors. If a type is unclear, model it properly or stop.
- Comments explain **why** (constraint, security reason, business rule), not
  what the next line obviously does.
- Error messages must be specific and actionable; never include secrets or
  private content. Use shared error/response/validation/query/auth helpers
  rather than duplicating boilerplate.
- Keep files target ≤300 lines and hard limit ≤400 lines. Split by domain
  responsibility, not by arbitrary chunks.
- Review your own diff before committing as if you were the maintainer: look
  for broken imports, stale docs, missing tests, unrelated edits, secret leaks,
  and migration/schema drift.

## 7. Reference projects — adopt vs never copy

The architecture plan uses two reference GitHub projects for style only:

- Frontend: `Apollo-Level2-Web-Dev/PH-Healthcare-Nextjs`
- Backend: `Apollo-Level2-Web-Dev/L2B7-Project-PH-Healthcare-Backend`

| Reference | Adopt | Never copy blindly |
| --- | --- | --- |
| Frontend reference | folder taxonomy (`api/hooks/providers/validation/components/modules`), single `apiClient`, React Query-style hooks, provider organization | Next.js App Router, server components, `next/*` imports, its auth/session flow, its UI library, its env names, its backend assumptions; Craftly stays Vite React SPA |
| Backend reference | Express 5 module structure, route/controller/service/interface/validation split, config-only env reads, shared error/response/validation helpers | Prisma replacement of Craftly SQL, its auth/JWT scheme, its database/schema, its domain modules, its Redis/job assumptions, its env names; keep Craftly SQL/functions/RLS/cookie sessions |

Rules for both references:

- Do not copy code, prompts, credentials, package versions, or configuration
  without adapting to Craftly's docs and existing behavior.
- The reference repos are **separate applications**. Never import their source,
  add them as dependencies, or mix their table/API names into Craftly.
- If a reference pattern conflicts with Craftly docs, existing SQL, security
  rules, or this repository's tests, Craftly wins.

## 8. Git sync before every push

Before starting changes, follow the canonical git sync gate in `AGENTS.md`.
Before every push, and after every rebase:

```bash
git fetch origin
git rebase origin/main
```

- Resolve conflicts carefully; if a conflict is unclear, stop and ask. Never
  guess-merge.
- Re-run all required checks after the rebase.
- Check `git status` and `git diff`; stage only intended files. Never commit an
  unrelated dirty `package-lock.json` or other pre-existing changes.
- Never force-push `main`, use `--no-verify`, or push a branch with failing
  checks.
- Follow the branch policy in `AGENTS.md`. Approved work branches must be
  rebased on latest `origin/main` before pushing.

## 9. Frontend state rule

Do not use React Context as a general application store. Use:

- **TanStack Query** for server state (API data, mutations, caching,
  invalidation, retries, polling);
- **Zustand** for global client/UI state (small domain stores);
- **React Context** only for providers/dependency injection/theme/QueryClient.

Do not add Redux or another state library without a new approved ADR. Never
duplicate server data in Zustand, and never persist tokens, encryption keys,
plaintext chat/meeting content, or private data. See
[`frontend-conventions.md`](frontend-conventions.md) for exact rules and tests.

## 10. Stop conditions

Stop and ask before editing when:

- the next checklist item is unclear or conflicts with another doc;
- you are not Mahmud and do not have enough AI quota/context for the item;
- a migration could lock, delete, or expose production data;
- secret handling, auth, encryption, or permissions are involved and unclear;
- a test cannot be made deterministic;
- you would need to mix multiple items or change unrelated files;
- checks fail for reasons outside the current item.

The safe answer is a clean stop with a clear explanation, not a broken
repository.
