# 0001 — Defer lint tooling until TypeScript 7 support

- **Status:** Accepted
- **Date:** 2026-12-09

## Context

We evaluated adding ESLint + Prettier to CI. The project currently uses
TypeScript `5.9.3` (range `~5.9.3`).

The latest published versions at evaluation time were:

| Package | Version | TypeScript support |
| --- | --- | --- |
| `typescript` | 7.0.2 | — |
| `typescript-eslint` | 8.75.0 | `>=4.8.4 <6.1.0` |
| `eslint` | 10.16.0 | parser provided by `typescript-eslint` |
| `eslint-plugin-react-hooks` | 7.1.1 | ESLint `^3`–`^10` |
| `prettier` | 3.10.2 | no TS peer constraint |

`typescript-eslint` has no released version that supports TypeScript 6.1+ or 7.
Forcing it with `--legacy-peer-deps` is unsupported and unstable.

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
- TypeScript is pinned to `~5.9.3` so an accidental major upgrade cannot silently
  break future lint adoption.
- Revisit when a `typescript-eslint` release declares TypeScript 7 support.
  Alternatives if that is delayed: Biome or oxlint (independent parsers).
