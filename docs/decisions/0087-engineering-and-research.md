# 0087 — A department for Engineering & Research

Status: accepted, January 2027; the positions changed by [0088](0088-specific-places.md), which moved model
training, AI products and software here. Builds on [0025](0025-company-structure.md), [0030](0030-department-page.md) and
[0049](0049-position-handbooks.md).

The company now owns technology of its own beside the corpus: the workspace, the machines it will move to
([0046](0046-our-own-machines.md)) and the peer-to-peer network. Operations looked after all of it next to training
models and preparing data. The work gets a department with a chief who answers for it.

## Decision

- **Engineering & Research** (`engineering_research`) is the sixth department, built like the others: a chief
  (**Chief Technology Officer**) and a **Head of Engineering & Research**, one of each per side, an
  **Engineering & Research Member**, and four working positions: **Platform Engineer** (our machines, the database,
  backups, the move), **Peer-to-Peer Network Engineer** (the network of contributed computers), **Applied AI Researcher**
  (does an idea work for our people and in Bangla) and **Full-Stack Engineer** (the workspace from table to button).
- Training models, preparing data and the Security Team stay in Operations, and so do the positions and people there.
  Where two positions touch, the handbooks name each other. A CEO moves people on the People page.
- Nobody holds a position by the migration. Each position has a handbook in Bangla and English, published, which the
  Chairman and the CEOs can change on the page ([0050](0050-edit-handbooks-on-the-website.md)).
- Nothing else knows the department by name: rooms, requests, approvals, Home and the structure follow from
  `org_positions`. Nine CHECK rules and seven lists in the code name all departments;
  `scripts/local-staging/engineering-research.sql` fails when a rule is forgotten, and TypeScript or a check when a list is.

## Adding another department

One migration (the nine rules, a row in `departments`, the positions), `DepartmentId`, `CANONICAL_DEPARTMENTS`,
`normalizeDepartmentId`, `UNIT_ABOUT` and `DEPARTMENT_IDS`, the icon in `unitUi.tsx`, `VALID_DEPARTMENTS` in
`cli_bug_reports.ts`, the type of a handbook, the handbooks, and the number of departments in the book of the plain Member.
