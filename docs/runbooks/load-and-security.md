# Load and security: what keeps Craftly up when many people upload at once

Written 22 Dec 2026, after the question "what happens if 1,000 people upload at the same time,
or someone attacks the site with a strong AI model?". It records what was measured, what broke
the system before, what changed (`upload_load_safety` migration and the code around it), what
the owner still has to decide, and what to check every week so it stays true.

No system is 100% secure, and this document does not claim that. The goal is narrower and
testable: a burst of uploads slows down instead of crashing, a stolen key or a hostile client
cannot fill storage or lock the database, and no single mistake loses an archive.

## 1. The upload path and its limits (measured on production)

| Piece | Limit / measured value |
| --- | --- |
| Postgres | 60 connections (about 22 in use at rest), shared burstable CPU, 213 MB |
| Supabase Storage | 1 GB on the current plan; was 536 MB used, almost all of it `corpus-staging` |
| Archive size | average 124 KB, p99 647 KB, max 768 KB (nothing over 5 MB ever) |
| Traffic | busiest hour 200 uploads; busiest minute 283 uploads from one account (browser batch) |
| Commit cost | `commit_screened_corpus_batch` (API/CLI) about 600 ms; `submit_corpus_uploads_batch` (website batch) about 1.3 s |

Path of an archive:

1. Website: the browser stores the ZIP in `corpus-archives/<uid>/.staging_<sha>.zip`, then
   commits all files of a batch with `submit_corpus_uploads_batch`, then `finalize` renames each
   to `corpus_NNNNNN.zip`. API/CLI: `corpus-upload` screens the ZIP, stores it once, commits with
   `commit_screened_corpus_batch`. Large CLI archives use a signed URL under `pending/`.
2. Cron `r2-archive-offload` copies every finalized archive to R2 (SHA-256 checked by R2 and by a
   HEAD), switches the row to R2 in one RPC, and only then deletes the Supabase copy.

## 2. What would have crashed before (verdict: yes, it would have)

1. **Realtime fan-out.** Every open tab subscribed to every change of `corpus_uploads` and
   `corpus_leaderboard_stats`, then reloaded the upload page (three RPCs of 400–850 ms). With N
   tabs open, each upload cost N heavy reloads, so load grew with the square of the users. The
   realtime WAL query had already run 568,790 times. With 1,000 users uploading this alone would
   saturate the database CPU and the 60 connections.
2. **One global commit lock with no wait limit.** Every API commit queued on one advisory lock,
   and each waiting commit held a database connection. A burst of 100 concurrent CLI uploads
   would hold every connection; sign-in and the website would time out with them.
3. **Supabase Storage filling.** Every API upload also wrote two copies into `corpus-staging`
   (written before screening, so rejected uploads left copies too) and nothing removed them:
   1,817 objects, 536 MB of the 1 GB. A few more busy days would have filled storage and every
   upload, website included, would have failed.
4. **Slow offload.** Archives waited at least 30 minutes in Supabase before moving to R2, and the
   job ran every 3 minutes, 150 archives a run.
5. **Security hole in the signed CLI path.** For archives over 25 MB the server trusted the
   client's own `screened_metadata` without checking that the key was an admin key. An
   upload-only contributor key could commit an archive the server never screened, and the signed
   URL did not bind the object size.

## 3. What changed

### Load

| Change | Where |
| --- | --- |
| Tabs poll a change marker instead of realtime: one tiny query per tab every 30–45 s (leaderboard 60–90 s), only while visible; a tab reloads only when its own data changed (contributors: their own rows; managers: the corpus counters). `corpus_uploads` and `corpus_leaderboard_stats` left the realtime publication. | `public.corpus_change_marker`, `src/lib/changePoller.ts`, `uploadsData.service.ts`, `leaderboard.service.ts` |
| Storage backpressure: new staging uploads are refused while Supabase Storage holds more than 600 MB or one account already has 300 archives waiting. The API answers 503 with `Retry-After`; the storage insert policy applies the same check, so a client that skips the API check is refused too. The browser shows "server busy" and waits; the CLI waits and retries. | `upload_capacity`, `private.corpus_upload_room`, `upload_capacity.ts`, `uploadBackpressure.*`, `cli-busy-retry.mjs` |
| Bounded commit concurrency: at most six website batch commits run at once (others fail at once with `craftly_busy`, 55P03, and back off); an API commit waits at most four seconds for the index lock. No commit holds a connection while it waits in a queue. | `private.take_commit_slot`, patched `submit_corpus_uploads_batch` and `commit_screened_corpus_batch` |
| Busy refusals are not written to `upload_diagnostics` (that would add a write per request at the busiest moment). A client reports a failure only after all its retries fail. | `isBackpressure` in `upload_failure_net.ts` |
| Offload every minute, archives one minute old, up to 500 a run with 8 parallel copies and a 40 s budget (runs do not overlap). | `r2_offload.ts`, `list_r2_offload_candidates` |
| Self-cleaning storage: the API no longer writes `corpus-staging` copies; each scheduled run copies `corpus-staging` objects older than an hour to R2 (`staging-archive/<name>`, verified), then deletes them from Supabase. Signed CLI `pending/` objects that never committed go after a day. | `storage_sweep.ts`, `list_storage_sweep_objects` |
| Decided uploads do not wait (ADR 0058): a `.staging_` object older than 15 minutes does not count towards the 300; the sweep moves settled ones to R2. | `settled_staging` migration, `storage_sweep.ts` |
| Per-account rate limit on API/CLI uploads: 300 a minute, 6,000 an hour (429 + `Retry-After`), admins exempt. | `take_upload_token` |

### Security

| Change | Where |
| --- | --- |
| Signed CLI path: upload-only keys may send 200–800 KB (ADR 0017; the server screens all of it); only admin keys may commit an archive larger than that; the committed object is checked against the size limits and removed if it is over them. | `signed_cli_upload.ts`, tests in `verify-corpus-sync.mjs` |
| HSTS header added to the existing anti-framing, nosniff, referrer and permissions headers. | `vercel.json` |
| Reviewed: all 37 `SECURITY DEFINER` functions callable by signed-in users check the caller (admin functions call `private.is_current_user_admin()`, which needs a two-step `aal2` session; the rest act only on `auth.uid()`'s own rows). The advisor warning is expected for these. | — |
| `npm audit`: 0 vulnerabilities (production and dev). | — |

Already in place before this change and still relied on: Turnstile captcha on sign-in, sign-up
and reset; admin sign-up approval; two-step sign-in required for admin powers; RLS on every
table (23 tables have RLS on and no policy, which means no client access at all); CLI keys
expire (admin 90 days, upload-only 365) and upload-only keys can only upload; every download
link is logged and bulk downloads alert; ZIP inflation is bounded (no zip bombs); every
website upload is re-screened on the server; encrypted, restore-tested database backups every third night
in R2; the hourly health watchdog pushes alerts to admin phones.

## 4. What 1,000 people uploading at once looks like now

Assume 1,000 people each start a batch at the same moment, average archive 124 KB.

- **Storage:** 1,000 × 124 KB ≈ 124 MB, well under the 600 MB gate. Even at the largest archive
  ever seen (768 KB) the gate trips near 600 MB and the rest wait about a minute while the offload
  moves 500 archives a minute to R2.
- **Commits:** website batches drain through six slots at roughly 45 batches a minute each, about
  270 a minute, so 1,000 batches clear in about four minutes. Clients wait up to about 11
  minutes before giving up. API/CLI commits run about 100 a minute; the CLI retries for about
  11 minutes.
- **Database connections:** bounded by six commit slots plus short lock waits, not by the number
  of uploaders.
- **Tabs:** 1,000 tabs poll at about 27 marker queries a second plus about 13 a second for the
  leaderboard, each about 0.2 ms on production (one trigger-kept row; `cheap_change_marker`),
  instead of 1,000 heavy reloads per upload.

So the system slows down under that burst (some uploads take minutes instead of seconds) but
does not fall over, and nothing is lost: a refused upload stored nothing and is retried.

What was **not** done: a real 1,000-user write test against production. That would put 1,000
test archives into the live corpus and the live index. The figures above come from measured
timings and limits; the offload and sweep throughput were measured on production while clearing
the 536 MB backlog: 1,793 `corpus-staging` objects went to R2 in about ten minutes (200 a
minute, 0 failures), and Supabase Storage fell from 536 MB to 14 MB.

The database half was load-tested on a local copy (section 8), with production's PostgreSQL
settings, two CPU cores, 12,000 archives already stored and ten pooled connections:

| Burst | Time to clear | Stored | Whole upload, median / p95 |
| --- | --- | --- | --- |
| 50 people × 5 archives | 3 s | 250 of 250 | — |
| 1,000 people × 5 archives | 30 s | 5,000 of 5,000 | 13 s / 21 s |
| 3,000 people × 3 archives | 53 s | 9,000 of 9,000 | 17 s / 31 s |

No archive was lost and no serial repeated; 931 commits in the 1,000-person run were told
"busy" and got through on a retry. This proves the queueing and retry rules, not production
speed: the local CPU is faster than the shared one on the free plan, and the network, Storage
and the edge functions were not part of it. Production will be slower than this table.

## 5. Attacks, including AI-driven ones

An AI model does not get special powers against a server; it makes the usual attacks cheaper
and faster to try. What matters is that every request is checked on the server.

| Attack | What stops it |
| --- | --- |
| Flood of uploads with a stolen key | 300/min and 6,000/hour per account, storage gate, commit slots; key can be revoked on the API & CLI page; keys expire |
| Unscreened or malicious archive | the server screens every archive up to 25 MB; larger only with admin keys; website uploads are re-screened; ZIP inflation bounded; archives are never executed |
| Reading other people's data | RLS on every table; definer functions check the caller; download links are signed, short-lived and logged |
| Taking over an admin | admin powers need two-step sign-in (`aal2`); sign-up needs admin approval; captcha on auth |
| Database lockup through many slow commits | commit slots and lock timeouts (section 3) |
| Deleting or corrupting archives | the client cannot delete committed archives (admin only); R2 copies are verified by SHA-256; nightly encrypted database backups |
| Request flood against the website itself | Vercel and Supabase absorb plain traffic; stronger protection is an owner decision (section 6) |

## 6. Owner decisions (need money or an account change)

1. **Supabase Pro plan** (about $25 a month): turns on leaked-password protection (HaveIBeenPwned
   check; the API refused it on the free plan), raises storage to 100 GB, adds daily backups
   and point-in-time recovery, and allows a larger compute size. Recommended first.
2. **Larger database compute** if "server busy" becomes a daily occurrence. Add-ons need the Pro
   plan. Prices read from the project on 21 Dec 2026: Micro about $10 a month (1 GB), Small $15
   (2 GB), Medium $60 (4 GB), Large $111. Changing size restarts the database, so do it at a
   quiet hour, and go one size at a time.
3. **Firewall for the website: use Vercel's, not Cloudflare's.** Vercel advises against a proxy in
   front of it (our domain is on Cloudflare with DNS only, so nothing of the website passes through it),
   and uploads go straight to `supabase.co`, which a WAF on the website never sees. In Vercel:
   project → Firewall → new rule: request path starts with `/`, action Rate Limit, key IP,
   300 requests per 60 seconds, answer 429 (the free plan allows one such rule). Uploads are already limited
   per account on the server (section 3). Sources:
   [Cloudflare with Vercel](https://vercel.com/kb/guide/cloudflare-with-vercel),
   [Vercel rate limiting](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting),
   [limits and prices](https://vercel.com/docs/vercel-firewall/vercel-waf/usage-and-pricing).
4. **A second, locked R2 bucket: done on 21 December** (section 9).
5. **A hosted staging Supabase project** for what the local copy cannot show (section 8). It has
   to be created by the owner: the project token may not create projects.

## 7. What to check every week (keeps this true)

- Ops health on admin phones is green. A `storage` alert means the offload has stopped.
- `select supabase_bytes, checked_at from private.upload_capacity_state;` — `checked_at` within
  the last few minutes and bytes well under 600 MB.
- `select count(*) from corpus_uploads where storage_provider = 'supabase';` — small (only the last
  minute or two of uploads).
- Supabase advisors (security and performance): no new warning other than the expected
  `authenticated_security_definer_function_executable` list in section 3. Any new definer function
  must check `auth.uid()` or `private.is_current_user_admin()` at its top.
- `npm outdated` and `npm audit` empty (the compliance gate already runs the first).
- Revoke CLI keys of people who left (API & CLI page). Admin keys expire after 90 days anyway.
- Any new table added to the realtime publication must not be one that changes on every upload.

## 8. Local staging: try a migration or a burst without touching production

`scripts/local-staging/up.sh` starts an empty PostgreSQL with stand-ins for Supabase's own
schemas, loads `supabase/schema.sql`, then runs the newest migration a second time. If either
step fails, the migration is not ready for production. Run it as a normal user (PostgreSQL
refuses root) before applying any migration; CI runs it on every push to `main` and to a `claude/**` branch (job `schema`).

```bash
scripts/local-staging/up.sh                       # ./.local/staging, port 5499
pip install asyncpg
python3 scripts/local-staging/load-test.py --dir "$PWD/.local/staging" --users 1000
scripts/local-staging/up.sh --stop                # then delete ./.local/staging
```

It does not cover Supabase Auth, Storage, PostgREST, the edge functions, R2, or production's
data: a migration that is slow or invalid only on real rows still needs a dry run
(`BEGIN … ROLLBACK`) on production.

### When the database stops answering

Seen on 22 December from 01:36 to 03:15 UTC: every service `UNHEALTHY` in the project health check, cron jobs
with `job startup timeout`, uploads answered 503, the nightly backup failed. Load was light (about two
requests a second) and nothing in the log points to one query. The machine has 426 MB of memory in
all, 224 MB of it PostgreSQL's own buffer, and it was using swap minutes after the restart, so running
out of memory is the likely cause (not proven: metrics could not be read while it was down). It did
not recover by itself; the restart took about five minutes.

The phone alerts come from inside the database and stay silent when it is down. The workflow
**Uptime** checks the site and the database from GitHub every 15 minutes and GitHub emails the owner when
one does not answer.

1. Confirm: Supabase → project → Reports → Database shows the disk I/O budget, memory and swap.
2. Restart: Settings → General → Restart project. Nothing stored is lost.
3. Then check: ops health is green, the offload has caught up, and **Actions → Database
   backup → Run workflow** if a backup was due that night and failed.
4. If it happens again, raise the compute size (section 6, item 2).

What was made lighter afterwards: a clean storage and index audit stands for ten minutes and only
one runs at a time (`audit_single_flight` migration), and the every-minute offload scans storage
only every tenth minute.

## 9. The locked vault (`craftly-corpus-vault`)

Every archive is copied from the main bucket to `archives/<owner>/corpus_N.<sha256>.zip`, and each
database backup to `db-backups/daily/`. The bucket's lock rules refuse deletes and
overwrites, whoever asks: archives for good, daily backups for 35 days
([ADR 0018](../decisions/0018-locked-vault-copy.md)).

- **Is it up to date?** `select count(*) from corpus_r2_objects where vaulted_at is null;` should be
  near zero. The `vault_lag` health alert fires when a copy is more than two hours late.
- **Restore one archive:** copy the object back to the main bucket under the name in
  `corpus_r2_objects.name`, in the Cloudflare dashboard or with any S3 client. The SHA-256 in the
  vault key must equal `corpus_uploads.sha256`.
- **An archive deleted by an admin stays in the vault.** To remove it there (a privacy request, for
  example), first remove the lock rule in Cloudflare → R2 → `craftly-corpus-vault` → Settings →
  Bucket lock rules, delete the object, and put the rule back.

## 10. Templated-work gate

Who was refused, and how much of their work repeated ([ADR 0019](../decisions/0019-templated-work-gate.md)):

```sql
select p.full_name, count(*) refused, sum(r.repeated) repeated_cases, sum(r.cases) cases, max(r.refused_at) last_time
from private.case_shape_refusals r left join public.profiles p on p.id = r.uploaded_by
where r.refused_at > now() - interval '7 days' group by 1 order by 2 desc;
```

`private.corpus_case_shapes` grows by about 4 KB an archive (45 MB for the first 11,875).
