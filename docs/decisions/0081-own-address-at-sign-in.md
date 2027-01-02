# 0081 — Supabase Auth hears whose request it is

Status: accepted, January 2027.

Supabase Auth allows each address 30 sign-in links and 15 codes in a short time. A passkey or a recovery code is checked
by our function `account-verify`, which then asks Supabase Auth for the session. For Supabase Auth all of these requests
came from the function, so everybody shared one allowance: with 45 members at the same moment, 15 were refused, and one
person with a script could have kept the passkeys of all shut.

- Every request of `account-verify` goes through `askAuth` (`auth_calls.ts`). It names the address of the member
  (`Sb-Forwarded-For`), so each has an allowance of their own. Supabase Auth believes that only from a secret API key and
  only with the setting `security_sb_forwarded_for_enabled` (`scripts/lib/auth-email-templates.mjs`).
- **It never locks anybody out.** Without the setting, the key or the address, all is as it was. A key that the gateway
  refuses is left alone for ten minutes and the request goes the old way.
- The address comes from the gateway (`cf-connecting-ip`). A request that is passed on to Sydney (`0068`) would arrive
  from our first stop, so that one writes the address down under a seal (`_shared/client_address.ts`). A header that
  somebody else sends is not believed.
- When it is too much at the moment the function waits up to 12 seconds for its turn, in all. The limit of emails an hour
  does not pass by waiting and is answered at once.
- The gateway refuses a secret key together with the name of a browser, so the name of the session for My Devices is
  written by `name_session`, for a session of that member not older than two minutes.
- An office is one address. It keeps the limit of Supabase Auth, as with a password.

Measured with Supabase Auth itself on a local machine, 45 sign-ins at the same moment: before 30 came in and 15 were
refused; now 45 came in. It also ends the error `mfa_ip_address_mismatch`, which needed a second try.

Checks: `scripts/lib/passkey-sign-in.checks.mjs`, `scripts/lib/near-database.checks.mjs`,
`scripts/local-staging/passkey-sign-in.sql`.
