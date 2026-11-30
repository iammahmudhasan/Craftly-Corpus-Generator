# Verified scope

Tested on the MacBook Air on 30 November 2026 using Python 3.12. The ZIP contains source, synthetic unit-test fixtures and this handoff. It includes no real corpus records, trained weights, private database or credentials.

| Check | Observed result |
| --- | --- |
| Real TRAIN inventory replay | Both delivery folders contained 268 file paths and 238 unique ZIPs. Four known evaluation archive digests were excluded from the integration replay. The disk-backed planning endpoint indexed all 234 remaining unique ZIPs. |
| Coverage returned by GET | 2,106 case records, including 702 distinct normalized primary cases and 1,404 linked variants. There were 668 distinct author-supplied family labels and 12 detected keyword tags. Family labels and lexical tags are descriptive. |
| Historical index versus current validation | 166 of those 234 passed the mechanical repair and structural gates. The mirror indexed 68 with historical structural holds. They count as work already present for duplicate detection. They are ineligible for automatic publication via the current upload gate while unresolved. |
| First delivery repair replay | All 52 original archives, 3,790 role rows. Reproduced 51 request-only DEMAND evidence corrections in 49 archives. Verified manifest pins and idempotent second repair for all 52. |
| Original custody | The nested package repair identified six member ZIPs with verified byte-equal top-level originals. Unknown nested ZIPs require review. |
| Scope at 1,000+ | A separate diversity-index test admitted 1,001 independent synthetic requests and read back 1,001. The mirror separately handled 1,000 filenames sharing one ZIP and one new distinct ZIP. These exercise different scaling properties. |
| Integration behavior | GET → POST → updated GET, repeated upload, candidate/coverage transaction rollback, concurrent duplicate submissions, file replacement/removal, partial scan and recovery were tested locally. |

The 68 holds are archive-level outcomes from the stricter structural pass. The remaining 166 still require the corpus-wide diversity decision, editorial evidence, rights and downstream training qualification. Lexical checks can miss conceptual repeats and occasionally flag distinct work for review. Hosted backend deployment and its database/object-store integration are the team lead's release step.
