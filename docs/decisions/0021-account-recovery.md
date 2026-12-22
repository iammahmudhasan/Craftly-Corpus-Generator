# 0021: Account recovery without an admin

Date: 2026-12-22. Status: accepted.

## Problem

A member who has lost the phone, every passkey and every recovery code needed the project owner to run a reset by hand ([0020](0020-passkeys-and-recovery-codes.md)).

## Decision

"Start account recovery" on the verification screen (`account-verify/account_recovery.ts`):

1. The member signs in with the password and types a code sent to the account's email.
2. The recovery waits: 24 hours for contributors, 72 hours for admins.
3. The member comes back, signs in, types a second emailed code, and every second step is removed. All other sessions end, and the normal setup screen follows. This can be done for seven days after the wait.

Why a wait: whoever controls the email can also reset the password, so password and emailed code together prove only the email. During the wait the owner gets an inbox and push notice, sees a warning in the workspace and can stop the recovery. A recovery of an admin account also notifies the other admins. A sign-in with an app code, passkey or recovery code after the start means the owner is not locked out; the recovery is then refused at the end.

Limits: one code a minute, five a day, five tries per code (counted before the check, so parallel guesses do not help). The tables can be changed only by the service role; a member can read their own recovery.

## Consequences

- It needs working email: `docs/runbooks/auth-email.md`, custom SMTP. Without it the screen says the email could not be sent, and the attempt is recorded as a server error.
- Supabase Auth sends and checks the codes with its "magic link" email, which now carries a code and no link. Nothing else in Craftly uses that email.
- Someone who controls a member's email and is not noticed for the whole wait can take over the account. The email account's own two-step verification is the protection against that.
- `private.reset_member_verification` stays for cases the owner has checked in person.
