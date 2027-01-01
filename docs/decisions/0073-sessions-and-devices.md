# 0073 — How long a sign-in lasts, and where an account is signed in

Date: 1 January 2027. Status: in force.

A sign-in lasted until somebody pressed "Sign out". One admin session was 32 days old. Nobody could see where their
account was signed in, and nobody was told of a new sign-in.

- **An admin signs in again every 7 days.** Supabase has a setting for this, but only on a paid plan and only for
  everybody at once. So `private.session_refusal()` refuses a session of an admin that is older than 7 days, to the
  minute, and `old-sessions-end` (hourly) deletes it, which also ends its refresh token and its use in the edge
  functions. Admin means the same as in `private.is_current_user_admin()`. Members stay signed in: most work on their
  own phone, and asking them every week teaches them to type the password without thinking.
- **A password without the code ends after a day.** Such a session opens nothing (ADR 0072), but it is somebody's try,
  and a member who has not set up an authenticator yet signs in again and then does.
- **My Devices** (account page) lists the sessions of the member, with the browser and the days, and signs out one or
  all of the others. It works at once, because a request with an ended session is refused (ADR 0072). The notifications
  of a signed-out device stop too. No address and no place is shown: for mobile networks they are wrong so often that
  they would only frighten people.
- **A new device is told to the member**, in the bell and on their devices. The browser makes up a random name for
  itself and says it once per sign-in; the database keeps only its hash. Three cases are no news: the first device of an
  account, a device it used before, and a session with the password but without the code (that one is shown in the list).
  A session that does not say its device for 5 minutes is told as well, because a program with a stolen password
  would not say it. Clearing the browser makes a device new again; that notification is harmless.
- **"Sign out" ends this device only.** Before, it ended every session of the account, without saying so. After a new
  password every session ends, as before.

Sessions from before the migration count as known, so the change itself notifies nobody.

Checks: `scripts/lib/sessions.checks.mjs`, `scripts/local-staging/sessions.sql`.
