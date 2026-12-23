# 0030: The Department page

Status: accepted, 22 December 2026. Builds on [0025](0025-company-structure.md) and [0029](0029-work-section.md).

## What was wrong

- Performance, rank, attendance, projects, applicants, blockers and the handbook PDF were invented in
  the code. The tables behind them were empty.
- Operations showed everybody without a position, because `profiles.department` says `operations` for them.
- Approving a department shift moved nobody and told nobody. A person without a place could not ask for
  Operations at all.
- Chiefs could write nothing for their own department.

## What it is now

- Who is in a department comes from `org_members` and `org_positions`, never from `profiles.department`.
- A CEO opens on all departments and the unit outside them, with who wants to join and who has no place.
  Tapping a person opens the same record as in People: place, move, dismiss, history.
- A member opens on their own department. A member without one chooses, and a placed member can ask to move
  (`request_department`, one waiting request each).
- There is no separate approval. The chief, the head or a CEO gives a position ([0044](0044-leads-give-positions.md)), and the trigger on `org_members` closes the
  request: approved when it is the department they asked for, declined when it is another. A plain Member
  position without a department leaves it waiting.
- Numbers about people (`department_overview`, `department_people`) go to the CEOs, and to a chief about the
  people they lead. Everyone else sees names and positions.
- Projects, blockers and the handbook are real rows. The chief and the CEOs change them, with an
  authenticator. Anyone in the department can report a blocker, which goes to `private.org_approvers`.
- The Department Shift form in the account page is gone; its row opens this page.

Checks: `scripts/lib/department.checks.mjs`; both reads are part of `workspace-load.sh`.
