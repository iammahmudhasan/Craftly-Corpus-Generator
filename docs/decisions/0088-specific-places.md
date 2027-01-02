# 0088 — Forty-two positions, a hundred specific places

Status: accepted, January 2027. Changes [0087](0087-engineering-and-research.md); builds on
[0025](0025-company-structure.md), [0034](0034-interns.md), [0044](0044-leads-give-positions.md) and
[0049](0049-position-handbooks.md).

The company plans for about a hundred people, with AI doing much of the routine work. A list of job names did not say
what each of those people does: five people called "AI Engineer" could all do the same thing, or nothing in particular.
Positions also overlapped: training and evaluating models, AI products and software sat in Operations next to the
data, while Engineering & Research built the workspace and the machines.

## Decision

- **42 open positions.** Chiefs and heads, and the working positions of the six departments
  (`20270104090000_specific_places.sql`). Training, evaluating and serving models, AI products and all software move to
  Engineering & Research in three teams: **Models**, **Software and machines**, **Product and quality**. Operations
  keeps the **Data** team (making, checking, storing and measuring the data), the Operations Coordinators and the
  Security Team. The waiting place of each department (`<department>_member`), the Security Team, the Intelligence unit
  and the board stay as they were.
- **Areas of work.** A position keeps its name; under a position with more than one place each place has its own area
  (`public.org_areas`, key `<position>__<part>`): "AI Engineer · Craftly Alphabet assistant". A member holds one area
  (`org_members.area_key`) and, as an intern elsewhere, one area there (`side_area_key`). 82 areas and 18 places of their
  own make 100. The title everybody sees carries the area (`private.write_position_title`). The CEO adds an area with
  `add_org_area`; a trigger (`private.check_org_place`) refuses an area of another position and drops the area when the
  position changes.
- **Closed, never deleted.** 34 positions whose work moved are closed (`org_positions.closed_at`) and left out of the
  structure, the picker and the handbooks; nobody can be placed in them. `add_org_position` with the same title opens one
  again. Whoever held one moves once, in the migration, to the position that took over the work, on the same side,
  intern or permanent as before, in the area where the old position was exactly that work; each gets a notification and
  an `org_events` row. Requests to move are not answered by this.
- **Older pages keep working.** Every function that places somebody takes `p_area_key TEXT DEFAULT NULL` last, and the
  website sends it only when an area was chosen (`areaArg`). Where a position has areas the page asks for one
  ("Choose the area of work."); a member placed earlier keeps a place with the area not chosen yet.
- **Handbooks.** One book per open position (66 books with the waiting places, the Security Team and the board). Every
  book says, right after why the position exists, the areas and their weekly hand-in (`## The areas of this position`,
  one `###` per area under its English name, in the Bangla book followed by " · " and the Bangla name), or the work of
  its single place, and what AI does and what the person decides. `my_position` says whether the position has areas
  (`has_areas`, `side_has_areas`) and which is the reader's; the Handbook tab shows "Your area of work" above the book.
  The books of the closed positions are removed; `handbook_versions` kept none of them.

## Consequences

- The Structure tab of the People page counts places, both sides together, and shows every area with its holder or as open.
- Chief and head titles stay the way `canReviewWork` reads them; a title with an area reads as the same position.
- Checks: `scripts/local-staging/specific-places.sql` (moves, titles, areas, refusals, a second run of the migration),
  `scripts/lib/specific-places.checks.mjs` and the areas in `scripts/lib/handbooks.checks.mjs`.
