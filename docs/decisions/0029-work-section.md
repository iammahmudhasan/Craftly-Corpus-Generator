# 0029: The Work section

Status: accepted, 22 December 2026. Builds on [0025](0025-company-structure.md) and [0026](0026-many-members.md).

## What was wrong

- A member's days were counted from the uploads on the page: the newest 150, and for a CEO those are
  everybody's. Twelve members had more than 150, and a CEO saw the whole company's days as their own.
- A request from a member without a position reached nobody. In a unit without a chief it reached one
  CEO, whether or not that person could sign in with an authenticator and decide.
- A failed review said nothing. Opening an attachment was blocked on phones. A sixth file was dropped
  without a word. Correcting attendance started from "Present" and an empty note.
- Work could be sent back without saying what to change.
- Attendance could be written for any past day through the API.

## What it is now

- One card marks today with one tap, and becomes one line afterwards. The tabs are Submit, My work,
  Attendance (a month and its days), Leave, and Review for people who decide for others. The number on
  Review is what waits.
- `my_upload_days(tz)` counts the caller's own uploads by day, in their time zone, under the row rules
  of `corpus_uploads`. Home and Work both count from it.
- `private.org_approvers` picks who is told: the chief of the unit, or else every CEO and the chairman.
  Only people with a verified authenticator, because the others cannot decide yet.
- `work_tasks.review_note` holds what to change. It is required in the page and goes into the notification.
- The database stamps the name, department and time of attendance, and accepts a day only while it is
  today somewhere on earth. A CEO can still correct the status of an older day.
- Screens change lists through a function on the newest list, so two decisions made quickly cannot undo
  each other on the page.
- Leave for days that already have waiting or approved leave is refused in the page.

Checks: `scripts/lib/work-section.checks.mjs`; `my_upload_days` is part of `workspace-load.sh`.
