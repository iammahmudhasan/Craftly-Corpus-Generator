# 0020: Passkeys and recovery codes as a second sign-in step

Date: 2026-12-22. Status: accepted.

## Problem

Members verify with an authenticator app. Someone whose phone is lost or not at hand could not sign in at all, and typing a code is slower than a fingerprint. Hosted Supabase Auth does not help: enabling WebAuthn as a second factor is refused ("Enabling of MFA with WebAuthn not currently supported"), and it has no public recovery codes. Its passkey option replaces the password sign-in, not the second step. Admin powers need an `aal2` session, which Supabase issues only for an authenticator code here.

## Decision

- The edge function `account-verify` checks passkeys (`@simplewebauthn/server`) and recovery codes itself.
- For each member it keeps one more authenticator in Supabase Auth, named "Craftly server", whose secret only the service role can read (`member_server_factors`). After a passkey or recovery code has passed, the function enters that authenticator's code with the member's own session, and Supabase Auth issues the `aal2` session. No existing `aal2` rule changed.
- Adding or removing a passkey and creating codes needs a session that is already verified. A stolen password alone cannot add a method.
- A passkey must be confirmed with a fingerprint, face or PIN. Each challenge belongs to one member, lasts five minutes and can be answered once.
- Ten recovery codes of 64 random bits, stored as SHA-256 and shown once. One statement marks a code used, so it cannot pass twice. The member gets an inbox notice.
- Setting up a new authenticator app removes the earlier one.

## Consequences

- Whoever can read `member_server_factors` with the service role can pass the second step for a member whose password they also know. The service role can already read and change everything, so this adds no new reach.
- Supabase emails "two-step method added" for the server's authenticator too, so a member can get two such mails during setup.
- A passkey belongs to the site address it was made on. After a move to a company domain, members add a new one; app codes and recovery codes keep working. New addresses go into `SITE_ORIGINS` in `passkeys.ts`.
- A member who has lost everything uses account recovery ([0021](0021-account-recovery.md)). The project owner can also reset someone by hand: `SELECT private.reset_member_verification('<user id>');`. Make sure who is asking first. It signs them out everywhere and they set everything up again.

## Tested

On the staging project with throwaway accounts: a real browser with a virtual fingerprint reader for every screen, and direct calls for refusals (password-only session, another member's code, one code used three times at once, wrong site, reading the tables as a member).
