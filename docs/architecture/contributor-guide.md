# Contributor Skill and Documentation Plan

## Goal

Whoever starts contributing to Craftly (human or AI) must be forced to:

1. Keep database, backend, frontend, and CLI in separate top-level apps.
2. Never add direct frontend/CLI access to Supabase/database/auth/storage.
3. When touching an old unmigrated domain, move that slice toward the new
   backend API instead of adding more direct DB code.
4. Keep the project moving to the target in [`layers.md`](layers.md).

The rule exists in two places:

- **OpenCode project skill** — automatically loaded for AI contributors using
  OpenCode: [`.opencode/skills/craftly-architecture/SKILL.md`](../../.opencode/skills/craftly-architecture/SKILL.md).
- **Canonical repo agent instructions** — [`AGENTS.md`](../../AGENTS.md) plus
  mirrors (`CLAUDE.md`, `GEMINI.md`, `.github/copilot-instructions.md`,
  `.cursor/rules/project.mdc`, `.windsurfrules`) point to the ADR/architecture
  docs, the skill, and repeat the hard bans.

## Files added or updated by the instruction change

### New files

| Path | Purpose |
| --- | --- |
| `.opencode/skills/craftly-architecture/SKILL.md` | Project skill with hard rules, migration workflow, refusal conditions |
| `docs/decisions/0056-backed-by-api.md` | ADR for layered architecture and exceptions |
| `docs/architecture/README.md` | Architecture plan overview, references, decisions |
| `docs/architecture/layers.md` | Full architecture and folder conventions |
| `docs/architecture/migration-roadmap.md` | Phased migration plan + acceptance checks |
| `docs/architecture/domain-mapping.md` | Current `src/features/*` → target layers |
| `docs/architecture/contributor-guide.md` | This guide |

### Updated files

- `AGENTS.md`:
  - New target layered architecture section: top-level apps `frontend/`,
    `backend/`, `database/`, `cli/`, `contracts/`, `tools/`; frontend structure
    follows reference (`api/hooks/components/modules/types/validation/
    providers/routes/utils/lib`); backend structure follows reference
    (`route/controller/service/interface/validation` + middleware/utils/config/
    lib); hard bans on frontend Supabase/database imports; migration rule:
    touching an unmigrated domain requires a backend endpoint and baseline
    reduction; links to skill, ADR, architecture docs.
  - Existing vertical module section kept only as "current pre-migration
    layout" (temporary, to be removed in Phase 7).
  - Existing compliance gate, git sync gate, file-size gate, verification
    commands, and safety rules kept unchanged.
- All five mirrors (`CLAUDE.md`, `GEMINI.md`,
  `.github/copilot-instructions.md`, `.cursor/rules/project.mdc`,
  `.windsurfrules`): repeat the hard bans and point to the skill and docs.
- `README.md`: architecture overview and pointer to the plan; current setup
  remains accurate until migration is implemented.

### Still to add during implementation (code/tooling work)

| Path | Purpose |
| --- | --- |
| `tools/checks/architecture.checks.mjs` | Automated boundary scanner |
| `tools/checks/architecture-baseline.json` | Ratchet allowlist for legacy direct access |
| `contracts/` package | Shared API types + Zod schemas |
| `frontend/`, `backend/`, `database/`, `cli/` | Target top-level apps |

## AGENTS.md target architecture section

The canonical rules now include:

```markdown
## 2. Architecture — strict layers: user → frontend/cli → backend → database

This repository is moving to a layered monorepo. Target top-level layout:

- `frontend/` — React UI only. Mirrors the PH-Healthcare-Nextjs folder taxonomy:
  `src/api`, `src/app`, `src/assets`, `src/components/{auth,dashboard,form,layout,modules,ui}`,
  `src/hooks`, `src/lib`, `src/providers`, `src/routes`, `src/types`, `src/utils`, `src/validation`.
- `backend/` — Express 5 + TypeScript API application. Mirrors the
  L2B7-Project-PH-Healthcare-Backend module layout:
  `src/server.ts`, `src/app.ts`, `src/app/config`, `lib`, `middleware`,
  `utils`, `module/<domain>/{route,controller,service,interface,validation}`.
- `database/` — SQL migrations, schema, local staging. No JS/TS app code.
- `cli/` — Craftly CLI, talks only to backend API.
- `contracts/` — shared API types + Zod schemas.
- `tools/` — Python static-suite and repo verification/maintenance scripts.

### Non-negotiable rules

- **Every request goes through the backend API.** Frontend and CLI never talk
  to PostgreSQL/Supabase/PostgREST/Storage/Auth/Realtime directly.
- Frontend MUST NOT import `@supabase/supabase-js` or read `VITE_SUPABASE_*`.
- Frontend MUST NOT contain `.from(`, `.rpc(`, `.auth`, `.storage`, `.channel(`
  or `functions/v1/` calls.
- Backend is the only layer allowed to read DB/storage/auth secrets, and only
  through `backend/src/app/config` + `backend/src/app/lib`.
- Controllers/routes contain no SQL/business logic; services own business rules;
  validation uses Zod middleware; responses use the standard envelope.
- Other apps import only `@craftly/contracts` or call `/api/v1/*`; never import
  another app's internal source.
- Browser-only E2E crypto and WebRTC media may stay in frontend; signaling,
  metadata, and storage authorization go through backend.
- Migration rule: do not add new direct DB code. When touching an unmigrated
  domain, add/use the backend endpoint and reduce
  `tools/checks/architecture-baseline.json`. Verify with
  `npm run check:architecture` once the check exists.
- Follow the project skill
  `.opencode/skills/craftly-architecture/SKILL.md` and
  `docs/architecture/layers.md`.
```

## Skill maintenance rule

If a new top-level layer/folder is introduced, update:

1. `docs/decisions/0056-backed-by-api.md` or a superseding ADR;
2. `docs/architecture/layers.md`;
3. `.opencode/skills/craftly-architecture/SKILL.md`;
4. `AGENTS.md` + mirrors;
5. `tools/checks/architecture.checks.mjs` (once added).
