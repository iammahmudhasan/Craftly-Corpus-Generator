# 0077 — A browser writes only what its page writes

Date: 2 January 2027. Status: in force after the next deploy. Found by a second audit that did not trust the first one.

The database has two locks: the right to write a table at all, and the row rule that says which rows. Several tables
still had the right, and a row rule for admins, though no page writes them any more; the server does that now. So an
admin's open session could do more than any button offers. Proven on a local copy before the change:

| What | Before | Now |
| --- | --- | --- |
| An admin session with an old code changes the hash of an old API key, switches it on and moves its end to 2032. It is then a new admin key, without the code of [0074](0074-code-before-big-actions.md) | worked | no right to write `cli_api_keys` |
| The same session changes the owner, the checksum or the path of an upload | worked | only the two states the page changes (`status`, `training_*`) |
| It writes `audit_reference_archives` and `corpus_coverage_targets` directly | worked | no right |
| A member registers an address of their own as a "notification service", and our server calls it | worked | only the push services of the browsers, checked in the database and before the call; no redirect is followed |
| A downloaded file name from the server runs as a command in `craftly-corpus`, or leaves the folder | worked with a name written past the server's own check | no shell, and a name is one plain file name |
| An open screen sets a new password at Supabase Auth, without the old one | worked | 400 `current_password_required`; a reset link still works |

How it is kept:

- `scripts/local-staging/page-writes.sql` holds the whole list of what a browser may write. A table or column that is
  opened later fails CI until it is added there. `scripts/lib/page-writes.checks.mjs` reads every direct write of the
  website and compares the two, in both languages of the rule.
- `scripts/local-staging/outsider.sql` is a stranger, somebody taken out of a group, and a CEO with an admin account, who
  try 52 functions of chats, calls and meetings with the numbers of other people's rooms. Nothing may answer or change.
- The key trigger of 0074 asks on every change that would make a key new (hash, scope, owner, dates), also for a later
  function that writes as the person. Switching a key off still needs no code.
- Two settings of Supabase Auth are in `scripts/lib/auth-email-templates.mjs` and reach the live project only with
  `node scripts/auth-emails.mjs --apply --settings-only`: the old password for a new one, and the addresses a link in an
  email may lead to. The live list still had two `vercel.app` entries, one with a `*` in the name.

Smaller repairs of the same audit: the server takes the title "Chairman" for an admin as the database does; a broken `%`
in an address of corpus-api is a 400, not a fault; an archive whose bytes are replaced is checked again; the task check of
the CLI unpacks into a folder of its own; the upload burst of CI signs its people in with the second step, without which
it failed since 0072.

Known and left as it is:

- **Python programs inside archives** run on the computer of whoever runs `r12_batch_gate.py` or the validator. For other
  people's archives use `--no-programs`, or a computer with nothing on it. The server never runs them.
- GitHub Actions are pinned by version, not by commit.
- Typing signs and passing lines in a meeting have no limit of their own; only people inside can send them.

Checks: `scripts/lib/page-writes.checks.mjs`, `cli-build.checks.mjs`, `auth-email.checks.mjs`, `fresh-code.checks.mjs`,
`scripts/local-staging/page-writes.sql`, `outsider.sql`, `fresh-code.sql`.
