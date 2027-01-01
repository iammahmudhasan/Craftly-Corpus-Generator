# 0064: One account per person, and the true reason when a sign-in is refused

Date: 1 January 2027. Status: in force. Extends [0022](0022-signup-without-email.md) and [0033](0033-two-ways-to-remove.md).

## What was wrong

- One mailbox could open one account, but the same person opened a second one with another email. Seven
  names had two or three accounts.
- Members said they were approved and the page still told them they were waiting. No approved account was
  held. Supabase Auth gives the same answer, "user is banned", for an account that waits and for one that
  was removed, and the page always said "waiting to be approved". People whose second account had been
  closed tried that one. On 1 January this happened while no request was waiting at all.
- A sign-in page left open kept the old message after the approval.

## What it is now

- **A name that has an account cannot open another.** Capitals, spaces, dots and hyphens do not count
  (`private.name_key`). A waiting request, a request turned down and a person removed for good count; a
  removed account that may apply again does not. `claim_signup` answers, `hold_new_signup` enforces it.
- Two different people can have the same name. The message tells them to write their full name with a middle
  or family name, and that is accepted.
- **The page says the real reason**: waiting, approved, turned down, closed, or may apply again
  (`signup_state`, asked through `account-signup` after the captcha). While an account waits, the open page
  asks once a minute and says so when it is approved.

Accounts made before this rule stay as they are. A name written differently ("Md" left out, another
spelling) is not recognised; whoever approves still looks at who the person is.

Checks: `scripts/lib/signup-approval.checks.mjs`, `scripts/local-staging/one-account.sql`.
