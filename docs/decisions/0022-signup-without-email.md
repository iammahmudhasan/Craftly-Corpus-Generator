# 0022: Sign-up does not wait for an email

Date: 2026-12-22. Status: accepted.

## Problem

Supabase's sign-up sends a confirmation email and fails when it cannot: with the built-in mailer after two an hour, with a free mail provider after its daily limit. On launch day most people would not have got an account, and no request would have reached the admins. Admins approve every account anyway.

Turning "Confirm email" off in Supabase is not an option: tried on staging, a new account then gets a session at once, although it is still held for approval.

## Decision

- The edge function `account-signup` creates the account with the service role: no email, unconfirmed, held by the existing `on_auth_user_hold_signup` trigger. It checks the Turnstile captcha itself (`TURNSTILE_SECRET_KEY`), because Supabase skips that check for the service role, and applies the same password rule.
- **One application per mailbox** (22 December 2026, `one_signup_per_email`). A second try is refused in words, after the captcha. Gmail spellings of one mailbox (dots, `+tag`, googlemail.com) count as one, and the database enforces it. Before this an address already in use got the same answer as a new one, to hide who is a member; people then did not know their first request stood. Addresses no mail server can have (`.internal`, `.local`) are refused; the form's example is a Gmail address.
- Admins can approve or reject many waiting requests at once (`decide_signup_requests`; only requests still waiting are touched).
- Whether an address is really the member's is a separate fact, `member_verified_emails`. A member proves it with a code from Account Profile; finishing a mail step of account recovery proves it too. It never blocks anyone. People → New shows it.

## Consequences

- Before approval nobody has proven their address, so the list says "email not verified". Admins approve by who the person is.
- A mistyped address is noticed only later: the member can sign in, but password resets go nowhere until it is corrected.
- Members who joined before the approval step and confirmed through the emailed link count as verified.
