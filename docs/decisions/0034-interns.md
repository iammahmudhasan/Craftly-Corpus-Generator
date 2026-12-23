# 0034: Interns

Status: accepted, 22 December 2026. Builds on [0025](0025-company-structure.md) and [0030](0030-department-page.md).

## Why

Somebody nobody knows yet should show how they work before they get a full position. And people with a
position want to learn another job next to it.

## What it is

- **A position held as an intern.** `org_members.intern`. The title becomes "Intern ML Engineer". Same
  chief and department as the permanent position, but not the same chat room. Whoever gives the position always chooses intern or permanent;
  nothing is chosen beforehand. "Make permanent" turns the one into the other.
- **An internship next to a permanent position.** `org_members.side_position_key`, one per person, for chiefs,
  heads and staff, on the side (male or female) of the own position. The title shows both:
  "Accountant + Intern HR Generalist".
- Only working positions (`level = 'staff'`, no single seat) can be held as an intern: not the board, CEOs,
  chiefs, heads, team leads or the unit outside the departments. A chief is no intern in the department they lead.
- `private.org_seats` lists both seats. Rooms, departments, the structure and the counts read it. A person with
  two departments counts in both, and once in the company.
- **Chat.** Each department and side with an intern has a room `org:interns:<department>:<side>`: the interns,
  the chief and the head, and the CEO of that side while there is no chief. Somebody who is only an intern reads
  neither the department's room nor the Security room. Somebody permanent with an internship is in both rooms.
- Work names the position it was done for (`work_tasks.as_intern`, checked by the database). Internship work
  goes to the chief of that department, everything else and all leave to the own chief. The CEOs see all.
- Taking off or changing the own position ends the internship when it no longer fits. Work that still
  waits then goes to the own chief.
- A member can ask for an internship on the Department page, as they can ask to move
  (`department_shift_requests.as_intern`). The chief or head of that department, or a CEO, decides by giving it.

Checks: `scripts/lib/interns.checks.mjs`.
