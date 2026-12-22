# 0031: Bug reports and ideas

Status: accepted, 22 December 2026.

## What was wrong

- The form asked for a title and a free text. Whoever fixed a bug had to ask back.
- No screenshots. Nobody was told about a new report, and the sender heard nothing.
- Everyone could read every report.

## What it is now

- The form asks a few questions, different for a bug and an idea. The browser, the screen size, the site
  version and, for a bug, the last five errors of the page go along.
- `workspace_feedback` keeps the name, the place and the state. The report (`report.json`) and up to four
  screenshots are in the main R2 bucket under `feedback/<id>/`, which the locked vault never copies.
- Sending goes through `corpus-upload` (`feedback_submit`). The row is written first, so every stored file
  belongs to a row. If a file cannot be stored, the row goes too and the sender is asked to try again.
- Marking a report as fixed deletes its content at once. A trigger clears the row and queues the files in
  `feedback_trash`, whichever way the state was changed. What R2 refuses to delete is tried again on the
  scheduled `vault_sync` run. A report that is closed without a fix keeps its content.
- The sender and the people who run the workspace can read a report. CEOs with an authenticator are told
  about a new one, the sender about each decision.
- "Copy for whoever fixes it" and `craftly-corpus --bugs` give the whole report as Markdown.
- The page no longer holds a live connection. It reloads when somebody comes back to it.
- Without R2 (staging) the text stays in the row and screenshots are refused.

Checks: `scripts/lib/feedback.checks.mjs`.
