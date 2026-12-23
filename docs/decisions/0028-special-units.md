# 0028: Special units

Date: 22 December 2026

- **Specialized Security Team**, a unit of Operations: a Head of Security Team and twelve working roles
  (offence: offensive expert, penetration tester, AI red team; defence: defensive expert, operations
  analyst, incident response, malware, threat intelligence; protection: AI models, applications,
  cloud, privacy and compliance; `security_team_positions` migration). They are Operations staff,
  so the Chief Operating Officer of their side approves their work and leave. Besides the
  Operations room they have a room of their own with that chief.
- A second unit outside every department, for a chosen few: a lead and members. It answers to the CEO, who approves
  its work and leave, and its room holds only the team and the CEO of the side. Who sees it: [0048](0048-who-sees-a-special-unit.md).
- Both follow the male and female sides, with one lead per side. The Chairman and the CEOs place people; into the Security Team also the chief and the head of Operations
  ([0044](0044-leads-give-positions.md)).
- A unit is a position, and a member holds one position at a time.
- `org_positions.unit` marks the unit. The positions of the second unit have the level `member` (no department,
  no powers). `profiles.department` cannot be empty, so their Department page shows Operations, as it
  does for plain Members.
