# 0072 — Nothing with the password alone

Date: 1 January 2027. Status: in force.

Every member has a second sign-in step, and the website and the upload function refuse a session without it. The
database did not: whoever had a stolen password could ask it directly for that member's own rows and for the locked
messages of their rooms (left open in ADR 0071).

- **One check in front of every request.** PostgREST calls `public.check_session()` before it runs anything
  (`pgrst.db_pre_request`, `second_step_everywhere` migration). A signed-in person gets on only when the token says
  `aal2` **and** the session still exists. It reads the signed token and one row by its key: 0.1 to 0.25 ms, measured
  with a local PostgREST. Signed-out callers and the server itself are not asked; their rights are as before.
- **Files and the live line** do not go through PostgREST. `storage.objects` and `realtime.messages` have the same
  check as a restrictive policy, on top of their own.
- **The functions** `chat-files`, `chat-calls` and `meetings` ask the database as the member, so they are covered.
  `corpus-upload` refuses every website session without the second step, also of somebody who has no authenticator yet.
- **A session that was ended elsewhere ends at once.** Before, its token went on for up to an hour. The answer is
  401 `PT401`; the page then leaves that session (`src/lib/sessionEnd.ts`) and the sign-in page says why.
- The website asks for the profile and the lists only after the second step (`verified` in `AuthContext`).

Not one rule per table: there are about 60 tables, and the next one would be forgotten.

**If it ever stands in the way**, this takes it off at once, without a deploy:

```sql
ALTER ROLE authenticator RESET pgrst.db_pre_request;
NOTIFY pgrst, 'reload config';
```

**A restored or moved database forgets the setting**, because it belongs to a role and a dump of a database has no
roles. The hourly watchdog asks `second_step_enforced()` and alerts the admins (check `second_step`);
`fingerprint.sql` and both runbooks name it.

Checks: `scripts/lib/second-step.checks.mjs`, `scripts/local-staging/second-step.sql`.
