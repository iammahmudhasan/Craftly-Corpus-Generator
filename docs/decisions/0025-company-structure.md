# 0025: Company structure, positions and the Code of Conduct

Date: 22 December 2026

## Need

The workspace becomes the company's own system, not a corpus tool with admins and contributors.
People join in numbers, wait without a position, and the CEO places them. Reporting lines and chat
follow from the position. Everyone signs a Code of Conduct and says who they are.

## Decision

- **Plain Member.** For someone whose place is not known yet: a side, no department, led by that
  side's CEO (room `org:members:<side>`). Each department also has a member position without a
  specific job (`marketing_member`), led by its chief. A new account is still in none of these until
  the CEO chooses.
- **Positions are data.** `org_positions` holds 83 (board, CEO, and per department a chief, a head
  and the specific positions, no junior or senior). A CEO adds more on the People page.
- **Two sides.** CEO, chiefs, heads and staff belong to the male or the female side. Seats for the
  Chairman, Vice Chairman, a CEO and an interim CEO per side, and a chief and head per department
  and side are single; a unique index enforces it.
- **Interim CEO** is a seat of its own beside the CEO's, per side, so both can be held at once. The
  structure page and the position list show it separately; the female row appears once it is held.
- **Who acts on positions.** The Chairman and the CEOs (interim included), with the second sign-in step; since 24 December 2026 also the
  chief and the head for working positions of their department ([0044](0044-leads-give-positions.md)). Nobody
  changes their own position, so one of them always remains. The Chairman's seat is not changed
  from the website.
- **Powers follow the seat.** Chairman and CEO get `role = 'admin'` and `is_ceo`; losing the seat
  ends both. The chief and the head of a department lead it together (`heads_lead`,
  23 December 2026): both see its numbers and either approves the work and leave of the staff (same
  department and side). A head's own requests go to the chief; a chief's own, and a plain Member's, go to the CEO. Other positions give no extra powers. `role` stays an internal word and is not shown.
- **Chat units:** `org:board` (Chairman, Vice Chairman, directors, CEOs), `org:ceo:<side>` (CEOs and
  chiefs), `org:dept:<department>:<side>` (chief, head, staff). Only members read a unit; a CEO does
  not read departments' rooms. Members from before this change share the old room until placed.
- **Dismissal** ends sessions, bans sign-in and stops API keys. Work, history and signatures stay.
  An access token already issued can still read the member's own rows until it expires (an hour at most).
- **Code of Conduct** is versioned; a published version is never edited. A member signs
  once: a later version is not signed again, and the record keeps the version they signed. Until the first version is published nobody is asked.
  The editor opens with a draft (`conduct.draft.ts`) that follows the public Terms and Privacy pages.
  "See it as members will" there opens the real signing page (`ConductPreview`) without sending anything.
- **Signatures** (`conduct_people`, tab on the People page, Chairman and CEOs only): who has
  signed, who came in without signing and who has not signed in.
- **No identity document.** A name and a drawn signature are enough (22 December 2026). The document step was removed so that
  no NID copies are held; one member had already given a document. The columns `id_kind` and
  `id_paths` are no longer filled. Signatures sit in the private bucket `member-identity` (PNG only) and are
  readable only by a CEO within five minutes of a logged opening.

## Not decided here

Sign-ups stay approved by hand before the first sign-in (decision 0022); confirmed on 22 December 2026.
