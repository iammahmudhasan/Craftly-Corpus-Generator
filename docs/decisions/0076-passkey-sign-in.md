# 0076 — Signing in with a passkey

Date: 1 January 2027. Status: in force. Builds on [0020](0020-passkeys-and-recovery-codes.md).

A passkey was only the second step, after the password. Now it is the whole sign-in: one press and a fingerprint, face or
PIN. It is also the safest way in: the browser answers only the real address of the workspace, so a copied page gets
nothing, and there is no password to type, to guess or to steal.

- **It is two steps in one**: the device that holds the passkey, and the fingerprint, face or PIN it asked for. The server
  refuses an answer without the second part. So the session is verified (`aal2`) at once.
- **Nobody is signed in when it starts.** The server names no account; the browser shows the passkeys it has. Two actions
  of `account-verify` answer without a session, and only these two.
- **The question is not stored**, or anybody could fill a table with questions. It carries its time and the server's seal,
  for one site and five minutes. An answer works once: `take_passkey_signin` accepts a passkey's answer only when its
  question is newer than the last one.
- **The session is an ordinary one** of Supabase Auth: a sign-in link that is made and opened on the server and never
  sent, then the code of the server's authenticator, as in 0020. Every rule about sessions holds: seven days for admins,
  My Devices, one sign-out. An account that waits for approval or is closed gets none.
- Supabase's own passkey sign-in is not used: it is a beta, and its session has only the first step.
- **"Welcome back"**: the device keeps the name and the number of the passkey used last and offers it first. It opens
  nothing by itself. On a shared computer nothing is kept.
- A new passkey must be one the device can find without being told the account (`residentKey: 'required'`). An older one
  that cannot be found this way still works as the second step; adding it again makes it work here.

Found while testing and repaired here: the change in 0072 covered the recovery codes of a new member with the loading
screen while the profile loaded (`isGateLoading`), and asked for the Code of Conduct before the second step.

Tested against Supabase Auth itself on a local machine (built from its source), the real database rules, the real
function and a browser with a virtual fingerprint reader: a new member, a passkey alone, the same answer twice and three
copies at once, a shared computer, a closed account, no fingerprint, a removed passkey, password and code, a code again
before a big action, signing out, and a new password.

Checks: `scripts/lib/passkey-sign-in.checks.mjs`, `scripts/local-staging/passkey-sign-in.sql`.
