# 0082 — The authenticator itself changes only after a fresh code

Status: accepted, January 2027.

Big actions ask for the code again (`0074`). Supabase Auth itself did not: every open session could add an authenticator
and remove the member's own, however long ago the code was entered. Whoever found a screen open could take the account
over and lock its owner out, without knowing a single code.

- **The database decides.** Supabase Auth writes `auth.mfa_factors`, and a trigger on it (`private.guard_authenticators`)
  refuses to remove a working authenticator, or to make a second one work, unless the member passed a second step in the
  last 15 minutes. It does not matter which page, script or key asks.
- The first authenticator of an account needs nothing, and a set-up that was never finished can always be thrown away.
- Supabase Auth does not say for which session it writes, so a code on any device of the member counts for the trigger.
  The page is stricter and asks about its own session (`before_new_authenticator`).
- Account recovery (`0021`) and `private.reset_member_verification` still remove everything. They say so in a setting of
  their own transaction, which Supabase Auth cannot set.
- **The page asks before the QR code** and once more with the first code of the new app. Any code that is entered ends a
  set-up that was waiting, so after a long break the page shows a new QR code and says why.
- Supabase Auth answers a refusal of the database with "unexpected failure". The page asks beforehand, so a member does
  not meet it.

Found while testing and repaired here: after an app was replaced, "Confirm that it is you" kept asking for the code of the
old one and failed, because the page read the authenticators it had kept. It asks the server now.

Tested with Supabase Auth itself on a local machine: an open screen, a replaced app, a long break in between, giving up,
and a recovery code followed by a new app.

Checks: `scripts/local-staging/authenticators.sql`, `scripts/lib/fresh-code.checks.mjs`.
