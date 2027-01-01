# 0071 — The same everywhere, an end to every wait, and readable for everybody

Date: 1 January 2027. Status: in force.

A second audit, this time with a copy of the workspace running on one machine: the database from
`supabase/schema.sql` with 5,000 members, the website in front of it, and 15 pages opened as the CEO, a chief and
a member, on a computer and on a phone, in both themes.

| Found | Done |
| --- | --- |
| A database made from `schema.sql` was not the one we run. There, deleting an account would have deleted every corpus of that person (`ON DELETE CASCADE`; the hosted table refuses it), the training list and the review queue failed, and a failed upload could not be written. On the hosted one nothing refused an upload without an owner, a name, a size or a status. | `corpus_uploads_same_everywhere` migration: one shape on every server. 2,275 lines compared (columns, functions, policies, indexes, constraints, triggers); what is left is one function that belongs to Supabase. `scripts/local-staging/fingerprint.sql` makes the comparison, and the runbook for the Mac minis asks for it. |
| The database client and 25 requests of the website had no limit. When an answer never comes (a phone that changes networks), a form could say "Saving…" until the page was closed. | `src/lib/askServer.ts`: every request ends with an answer or with a sentence. The limits are longer than the server needs at worst (60 seconds for a table, 160 for a function, 300 with a file), so nothing that works is cut off. |
| "Failed to fetch" was shown as it is. | A lost connection is said in words. |
| Small grey text was too pale: 2.6 : 1 and 4.4 : 1, where 4.5 is needed. White on amber 2.1, white on the red count 3.8. | `text-zinc-500` is a little darker and is the palest grey for text; the badges use the darker amber and red. |
| A dialog did not take the keyboard: Tab went on in the page behind it, and afterwards the place was lost. | `src/components/ModalBox.tsx`, for every dialog that does not fill the screen. |
| Five buttons were announced with another name than they show, four code boxes could not be scrolled with the keyboard. | Corrected. |
| "A host muted you" was cleared right after it was shown: the microphone was turned off a moment later, and that step empties the line. | One step. The line stays. |
| Pin, mute and archive of a chat, and "End it for everybody", said nothing when they failed. | They say it. |
| The list of new sign-ups took 0.79 seconds with 1,000 waiting. | An index; 0.02 seconds. |
| Five circles of files that need each other. | Opened; a check finds new ones. |
| The edge functions were not type-checked by CI, and had four errors. The checks ran with a token that may write. | `npm run typecheck` covers both, without errors; `permissions: contents: read`. `noImplicitReturns`, `noImplicitOverride` and `allowUnreachableCode: false` are on. |

The problems found by axe-core (WCAG 2.2 AA) on those pages went from 43 to 1. The one left is meant: chat and
meetings do not zoom with two fingers, or the page would jump while somebody writes.

`scripts/local-staging/powers.sql` calls the 43 functions that hold power as a member, as somebody who still waits, as the
Chairman without the second step and signed out. All of them refuse.

Still open, and not decided here:

- **Password without the second step** (closed by ADR 0072). Somebody who has the password of a member, but not the authenticator, gets a
  session that the website and the upload function refuse. Asking the database directly, it still reads the member's own rows and
  the locked messages of their rooms. Nothing with power answers it. Refusing such a session for every table is one
  check in front of every request of everybody, so it is a change of its own.
- `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess` would show 132 and 310 places.
- The room in the database (ADR 0069).

Checks: `scripts/lib/time-limits.checks.mjs`, `readable.checks.mjs`, `structure.checks.mjs`, and
`scripts/local-staging/uploads-table.sql`, `powers.sql`.
