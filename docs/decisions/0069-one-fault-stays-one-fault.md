# 0069 — One fault stays one fault

Date: 1 January 2027. Status: in force.

An audit of the whole workspace: the code, 24 hours of server logs, the database and the live site.

| Found | Done |
| --- | --- |
| Security steps, sign-up, chat files, calls and meetings answered in 1.4 to 6.4 seconds from Bangladesh. The function ran in Mumbai or Singapore and asked the database in Sydney several times. | `account-verify`, `account-signup`, `chat-files`, `chat-calls` and `meetings` work near the database, as `corpus-upload` does (ADR 0068). `prompt-push` answers the website in 0.14 seconds and stays where it is. |
| One error while drawing left the whole workspace white. | `src/components/ErrorBoundary.tsx` around the open page, around calls and around everything. The menu still works, another page opens afresh, and the error goes along with the next bug report. |
| The server check of uploads went over its processor time with two archives of 0.9 MB together. The archive it died on had no result, so it stayed first in line; one that always dies would have stopped the check for everybody. | The second archive waits when the two are over 700 KB (`SCREEN_RUN_BYTES`). A start is written down as `error` before the work, so an archive that stops a run is tried again after an hour, stays out of training until then, and the others go on. |
| A repeated question whose answer never came (a phone that changed networks) was never asked again. | `startPoll` gives up on an answer after 45 seconds and asks again. |
| The check for a new prompt also ran in pages nobody looks at. | It uses `startPoll`. |
| The sign-in form had no labels for its fields and did not tell password managers what they are. | Labels, `autocomplete`, and messages that screen readers announce. |
| Four indexes on uploads were never used, and were written for every upload. | Removed (`unused_upload_indexes` migration). |

Nothing wrong was found in: row rules on every public table, functions open to signed-out callers (none),
search paths, security headers, dependencies (`npm audit`, `npm outdated`), and the size of source files.

Still open, because it is not in the code:

- **Room in the database.** 407 MB on this day, about 30 KB more for each upload. The free plan ends at 500 MB.
- **Shared processor.** The same search took 0.12 seconds once and 2 seconds a moment later.
- **Distance.** A question from Bangladesh to Sydney takes about 0.25 seconds before anything is done.

Checks: `scripts/lib/reliability.checks.mjs`, `near-database.checks.mjs`, `quick-pages.checks.mjs`.
