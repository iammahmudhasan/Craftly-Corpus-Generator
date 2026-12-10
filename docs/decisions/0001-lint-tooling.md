# 0001 — Defer lint tooling until TypeScript 7 support

- **Status:** Accepted
- **Date:** 2026-12-09
- **Updated:** 2026-12-10 (project moved to TypeScript 7; decision unchanged)

## Context

We evaluated adding ESLint + Prettier to CI. The project is now on
TypeScript `7.0.2` (range `^7.0.2`), upgraded together with Tailwind CSS 4.

The latest published versions at the time of the update:

| Package | Version | TypeScript support |
| --- | --- | --- |
| `typescript` | 7.0.2 | — |
| `typescript-eslint` | 8.75.0 | `>=4.8.4 <6.1.0` |
| `eslint` | 10.16.0 | parser provided by `typescript-eslint` |
| `eslint-plugin-react-hooks` | 7.1.1 | ESLint `^3`–`^10` |
| `prettier` | 3.10.2 | no TS peer constraint |

`typescript-eslint` still has no released version that supports TypeScript 6.1+
or 7. Forcing it with `--legacy-peer-deps` is unsupported and unstable.

## Decision

Defer ESLint (and the related Prettier enforcement) until `typescript-eslint`
supports TypeScript 7.

The CI baseline is the five checks currently on `main`:

- `typecheck`
- `build`
- `gate`
- `python`
- `sync`

## Consequences

- No lint gate yet; rely on `tsc` strictness and code review.
- The project now tracks the latest TypeScript (`^7.0.2`); the earlier
  `~5.9.3` pin was removed when the repo upgraded.
- Revisit when a `typescript-eslint` release declares TypeScript 7 support.
  Alternatives if that is delayed: Biome or oxlint (independent parsers).
