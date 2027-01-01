# 0062 — An upload waits only for what it needs

Date: 1 January 2027. Status: in force.

Members said an upload takes long. The request log of one day showed where the time went: storing a ZIP
took 0.4 s, the database commit of 20 files 4.6 to 6.1 s (one took 48 s), and after that the page waited
1.5 s more for the final file names. The server is in Sydney, so every extra request costs a round trip.

- **The templated-work check** (`private.case_shape_repeats`, ADR 0019) joined the stored archives to the
  whole `corpus_uploads` table and ran twice per file: up to 10 s when the pages were not in memory. It
  now looks up only the archives that share a key, by primary key. Same rule, same answer: compared on 25
  stored archives, also the most repetitive ones. Migration `fast_shape_check`.
- **Commits start at once.** The browser commits what is staged; files that arrive during a commit form
  the next batch (at most 20). It used to wait for 20 files.
- **One question about room** serves the files of a batch for 15 seconds and is asked when files are
  added. The storage policy still checks every file, and "busy" is never remembered.
- **Final names and the removal of refused copies** run in the background. If the tab closes, the server
  finishes them (ADR 0058).

No check was removed. What is left is the member's own connection: 400 KB at 1 Mbit/s take three seconds.

Checks: `scripts/lib/upload-speed.checks.mjs`, `scripts/local-staging/case-shapes.sql`.
