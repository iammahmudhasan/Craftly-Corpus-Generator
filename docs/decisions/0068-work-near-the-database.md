# 0068 — Work near the database

Date: 1 January 2027. Status: in force.

An upload through the CLI or the API took 11 to 14 seconds, some 28 to 54. Supabase runs a function close
to whoever calls it; the database is in Sydney. From the United States every step of the function took 0.7
to 1 second, nearly all of it travel, and an API upload takes more than a dozen steps one after the other.
The same small request measured from one place: 2.5 to 4.1 seconds with the function in the United States,
0.5 to 1.2 seconds with the function in Sydney.

- **`corpus-upload` works in Sydney.** A request that arrives in another region is passed on once to the same
  function there (`_shared/near_database.ts`), so old CLIs, scripts and open pages gain without a change.
  It is marked, so it is never passed on twice. Bodies over 10 MB are handled where they arrived.
- **If Sydney does not answer**, the caller gets a 503 and may send again. It is not done a second time
  here, because the first may have gone through; the same file is never stored twice.
- **An accepted API upload no longer carries `coverage`.** Each commit empties its cache, so every upload
  counted the whole corpus again, up to ten seconds. `GET` still answers with it, and the check before an
  upload reads only the one value it needs (`index_status`).

No check of an upload was removed. Our own servers do not set `SB_REGION`, so there nothing is passed on
(ADR 0046). The secret `CRAFTLY_DATABASE_REGION` names another region; an empty value turns this off.

Checks: `scripts/lib/near-database.checks.mjs`.
