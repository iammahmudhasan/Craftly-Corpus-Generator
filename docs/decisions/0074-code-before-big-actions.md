# 0074 — A code again before big actions

Date: 1 January 2027. Status: in force.

A sign-in lasts for weeks. Whoever found an open screen could give themselves a position, take an API key that works for
months without a code, or delete the corpus. These need the second step again, unless it was entered in this session in
the last 15 minutes:

- **positions**: giving, changing or taking one, internships, removing and bringing back a member;
- **API keys**: making one, and copying one (the whole key is shown);
- **deleting for good**: uploads, coding tasks, the audit reference, staged files;
- **new ways into the account**: adding or removing a passkey, new recovery codes. Otherwise an open screen could add its
  own passkey and confirm itself with it.

How it works:

- Supabase Auth keeps when the second step was last entered in a session (`auth.mfa_amr_claims`).
  `fresh_code_refusal` reads it; nothing new is stored and the browser is not believed.
- **The tables ask, not the functions**: statement triggers on `org_members`, `cli_api_keys`, `corpus_uploads` and
  `audit_reference_archives` refuse a signed-in person without a fresh code. Every later function that writes there is
  covered without anybody thinking of it. Since [0077](0077-only-what-the-page-writes.md) a browser may not write the last
  three at all, and the key trigger also asks when an old key is changed into a new one. Scheduled jobs and API keys are not asked; the edge functions write with the
  service role, so they ask for themselves (`_shared/fresh_code.ts`).
- **The answer is 428.** `repeatWhenConfirmed` sits around every request of the website: it shows "Confirm that it is
  you", and sends the same request again. Pages do not know about it.
- **An authenticator set up today does not confirm.** Supabase lets an open session add another authenticator, so a
  stranger at an open screen could set up their own. It counts after a day, or when it was already there as the session
  passed its second step; otherwise the person signs out and in again.

Not asked for: revoking a key, signing out devices, approving a sign-up. They close a door, or can be taken back.

Checks: `scripts/lib/fresh-code.checks.mjs`, `scripts/local-staging/fresh-code.sql`.
