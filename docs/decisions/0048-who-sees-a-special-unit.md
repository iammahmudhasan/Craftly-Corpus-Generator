# 0048: Who sees a special unit

Date: 24 December 2026

- A unit outside every department (`org_positions.unit` set, `department` empty) is seen by the Chairman, the CEOs and
  the unit itself (`private.sees_special_unit`). For everybody else its people are plain Members and the unit is on no list.
- The server hides it, not the page: `org_chart` answers with the position `member`, `department_overview` leaves the unit
  out, and `write_position_title` writes "Member" on the profile, which chat, meetings, calls, the leaderboard and feedback
  show. The CEOs read the real position from `org_people`, `org_person` and `conduct_people`.
- What sets a plain Member apart must hold for them too: the Members room, and no place in the list of Operations.
- The notification of such a position does not name it, since a telephone shows it on a locked screen.
- The website has no name for the unit. It makes one from what the database sends (`specialAreas`, `unitLabel`).
- What Craftly watches is written in the Code of Conduct, point 13. Nobody is placed in the unit before that text is published.
- `publish_conduct` tells everybody when the text has changed, because whoever signed is not asked again.
- The CEO's editor opens on `CONDUCT_DRAFT` while version `CONDUCT_DRAFT_OF` is the published one, and lists what is new in it.

Not hidden: from people who can open the database itself, and in the history of this repository.
