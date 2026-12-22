# 0033: Two ways to remove somebody

Status: accepted, 22 December 2026. Changes [0025](0025-company-structure.md) and the one-account-per-mailbox rule of [0022](0022-signup-without-email.md).

## What was wrong

A removed member kept their email address on the closed account, so the same person could never apply
again. The sign-up page told them to wait for an approval that nobody could give.

## What it is now

- Removing somebody asks for one of two ways. **They can apply again**: the same email may open a new
  account, which waits for approval like any other. **Remove for good**: that mailbox can never apply again.
  A CEO or the Chairman can change the choice later, in People, Removed.
- Both keep the work. Deleting the row in `auth.users` would delete the uploads of that person with it
  (`ON DELETE CASCADE`), so a removed account is closed, never deleted.
- The old account keeps its address until the same mailbox really applies. Then `claim_signup_email` moves
  the address to `org_members.former_email` and gives the old account one no mail server can have. Until that
  moment the old account can be brought back as it was; afterwards only if no newer account has the address.
- `account-signup` asks `claim_signup_email` after the captcha: `free`, `used`, or `closed` (removed for good,
  or a request that was turned down). `hold_new_signup` refuses the same cases in the database.
- The new account starts empty. Nobody proves they own an email address at sign-up, so the old work is not
  handed over automatically. Whoever approves sees "Was here before".
- `signup_email_taken` is no longer called.

Checks: `scripts/lib/company-structure.checks.mjs`.
