# 0044: The chief and the head give positions in their department

Date: 24 December 2026. Changes [0025](0025-company-structure.md), [0028](0028-special-units.md), [0030](0030-department-page.md) and [0034](0034-interns.md).

Every request to join a department waited for a CEO, and in practice for one person. The chiefs and heads who will work with these people saw nothing of it.

## Whose request it is

- **The chief and the head of that department and side.** Both are told, both see it on their Department page and on Home, and the first answer counts.
  Somebody without a position says their side (male or female) when asking. Requests from before have no side: both sides see them, and whoever answers chooses it.
- **Women's requests while there is no female chief** go to the male chief and head of the department (and to the female head, if there is one), decided on
  23 December 2026. A female chief who has signed the conduct and has the second step takes them over by herself. The person still gets a position on the female side.
- **The CEOs see all of them and can answer any**, as before. They are told when the department has no chief on that side. Their Home counts only what nobody
  else can answer, and what has waited for three days.
- A chief or head without the second sign-in step or without a signature on the Code of Conduct cannot answer, so they do not count as being there.
- One function says whose it is, `private.join_request_leads`: for the notice, the page, the answer and the name shown to the one who asked.

## What a chief or head can do

- Answer a request with a working position of their own department, as an intern or permanent, or decline it.
- Give their own staff another working position there, and make an intern permanent.
- Nothing more. Chiefs, heads and CEOs are placed by the CEOs, who also decide when a chief, a head, the Head of Security Team or somebody of the
  unit outside the departments wants to move. Taking a position off, dismissing and the people database stay with them too.
- When somebody moves, the chief and the head they leave are told. The history of the member names who gave the position.

## Security Team

It can be asked for by name. It is part of Operations, so the Chief Operating Officer and the Head of Operations decide.
The Head of Security Team is told and sees who asks, without buttons.

Checks: `scripts/lib/leads-place.checks.mjs`.
