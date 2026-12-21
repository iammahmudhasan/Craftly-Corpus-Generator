# 0001 — Defer lint tooling until TypeScript 7 support

- **Status:** Accepted
- **Date:** 2026-12-09

## Context

We evaluated adding ESLint + Prettier to CI. The project currently uses
TypeScript `7.1.2` (range `^7.1.2`).

The latest published versions at evaluation time (2026-12-09) were:

| Package | Version | TypeScript support |
| --- | --- | --- |
| `typescript` | 7.0.2 | — |
| `typescript-eslint` | 8.75.0 | `>=4.8.4 <6.1.0` |
| `eslint` | 10.16.0 | parser provided by `typescript-eslint` |
| `eslint-plugin-react-hooks` | 7.1.1 | ESLint `^3`–`^10` |
| `prettier` | 3.10.2 | no TS peer constraint |

`typescript-eslint` has no released version that supports TypeScript 6.1+ or 7.
Forcing it with `--legacy-peer-deps` is unsupported and unstable.

Re-checked 2026-12-18 with TypeScript `7.1.2`: the latest `typescript-eslint`
(`8.76.0`) still declares `typescript >=4.8.4 <6.1.0`.

## Decision

Defer ESLint (and the related Prettier enforcement) until `typescript-eslint`
supports TypeScript 7.

The CI baseline is the six checks currently on `main`:

- `typecheck`
- `build`
- `gate`
- `python`
- `sync`
- `schema`

## Consequences

- No lint gate yet; rely on `tsc` strictness (`tsc --noEmit` and `tsc -b`) and
  code review while on TypeScript `^7.1.2`.
- Revisit when a `typescript-eslint` release declares TypeScript 7 support.
  Alternatives if that is delayed: Biome or oxlint (independent parsers).
