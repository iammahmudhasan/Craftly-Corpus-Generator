#!/usr/bin/env python3
"""Upload burst against the local staging database (up.sh): N people commit at the same moment.

    python3 scripts/local-staging/load-test.py --dir DIR [--users 1000] [--archives 5] [--pool 10]

Each person does what the website does: checks duplicates, stores the archives (RLS insert into
storage.objects), and commits them with submit_corpus_uploads_batch, waiting and retrying with
the website's own backoff when the server says busy. Open tabs poll corpus_change_marker
meanwhile. All requests share one connection pool, as they do behind PostgREST. The database is
first filled to production size. Needs asyncpg. Never point it at production: it only accepts a
local socket directory.
"""
import argparse, asyncio, collections, hashlib, json, os, random, statistics, time, uuid

import asyncpg

ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
ap.add_argument("--dir", required=True)
ap.add_argument("--port", type=int, default=5499)
ap.add_argument("--users", type=int, default=1000)
ap.add_argument("--archives", type=int, default=5)
ap.add_argument("--cases", type=int, default=60)
ap.add_argument("--pool", type=int, default=10)
ap.add_argument("--existing", type=int, default=12000)
a = ap.parse_args()
assert os.path.isdir(a.dir), "--dir must be the local staging directory"
sha = lambda *p: hashlib.sha256("|".join(map(str, p)).encode()).hexdigest()
RUN = uuid.uuid4().hex[:8]
STATS, LAT = collections.Counter(), collections.defaultdict(list)
SESSIONS = {}  # person -> their signed-in session, past the second step


async def request(pool, uid, sql, *args):
    """One API request: a pooled connection (ten-second wait, as PostgREST), role and JWT claims set per transaction,
    and the question PostgREST asks before every request (docs/decisions/0072)."""
    t = time.monotonic()
    async with pool.acquire(timeout=10) as c:
        LAT["pool wait"].append(time.monotonic() - t)
        async with c.transaction():
            await c.execute("SELECT set_config('request.jwt.claims',$1,true), set_config('role','authenticated',true), set_config('statement_timeout','8s',true)",
                            json.dumps({"sub": str(uid), "role": "authenticated", "aal": "aal2", "session_id": str(SESSIONS[uid])}))
            await c.execute("SELECT public.check_session()")
            return await c.fetch(sql, *args)


async def patient(label, pool, uid, sql, *args):
    busy = tries = 0
    while True:
        t = time.monotonic()
        try:
            rows = await request(pool, uid, sql, *args)
            LAT[label].append(time.monotonic() - t)
            return rows
        except asyncpg.PostgresError as e:
            if e.sqlstate == "55P03" and busy < 24:
                STATS[f"{label}: busy, retried"] += 1
                await asyncio.sleep(min(30, 2 * 2 ** busy) * (1 + 0.4 * random.random())); busy += 1; continue
            STATS[f"{label}: {e.sqlstate} {str(e)[:80]}"] += 1
        except (asyncio.TimeoutError, TimeoutError):
            STATS[f"{label}: no free connection for 10 s"] += 1
        tries += 1
        if tries >= 3: return None
        await asyncio.sleep(2 * tries * (1 + random.random()))


async def person(pool, uid, n, start):
    items = []
    for k in range(a.archives):
        key = f"{RUN}-{n}-{k}"; i = str(uuid.uuid4())
        items.append(dict(id=i, batch_id=str(uuid.uuid4()), original_filename="corpus.zip", storage_path=f"{uid}/{i}.zip", file_size_bytes=500000,
                          sha256=sha(key), content_sha256=sha(key, "c"), v21_batch_id=f"b-{key}", case_raw_hashes=[sha(key, c) for c in range(a.cases)],
                          case_ids=[], mime_type="application/zip", dataset_name="default-corpus", model_version="v1.0", format_version="r12.1-zip/1",
                          r12_summary={"format_version": "r12.1-zip/1", "case_count": a.cases}))
    check = [dict(id=x["id"], sha256=x["sha256"], content_sha256=x["content_sha256"], batch_id=x["v21_batch_id"], case_raw_hashes=x["case_raw_hashes"], case_ids=[]) for x in items]
    if await patient("duplicate check", pool, uid, "SELECT * FROM public.check_corpus_duplicates_batch($1::jsonb)", json.dumps(check)) is None: STATS["people failed"] += 1; return
    for x in items:
        if await patient("store", pool, uid, "INSERT INTO storage.objects(bucket_id,name,owner,owner_id,metadata) VALUES('corpus-archives',$1,$2,$2::uuid::text,'{\"size\":500000,\"mimetype\":\"application/zip\"}')", x["storage_path"], uid) is None: STATS["people failed"] += 1; return
    rows = await patient("commit", pool, uid, "SELECT status, reason FROM public.submit_corpus_uploads_batch($1::jsonb)", json.dumps(items))
    for r in rows or []: STATS[f"archive {r['status']}" + (f": {r['reason']}" if r["status"] != "uploaded" else "")] += 1
    if rows is None: STATS["people failed"] += 1
    LAT["whole upload"].append(time.monotonic() - start)


async def tabs(pool, uids, stop):
    while not stop.is_set():  # one poll per tab every 30-45 s
        await asyncio.sleep(37.5 / max(1, a.users))
        asyncio.ensure_future(patient("tab poll", pool, random.choice(uids), "SELECT public.corpus_change_marker('mine')"))


async def seed(c):
    have = await c.fetchval("SELECT count(*) FROM public.corpus_uploads")
    if have >= a.existing: return
    print(f"filling to {a.existing} archives ...", flush=True)
    owners = [r["id"] for r in await c.fetch("INSERT INTO auth.users(email) SELECT 'seed'||g||'@example.org' FROM generate_series(1,20) g RETURNING id")]
    await c.execute("INSERT INTO public.profiles(id,email) SELECT id,email FROM auth.users ON CONFLICT DO NOTHING")
    rows = []
    for i in range(have, a.existing):
        rows.append((uuid.uuid4(), owners[i % 20], f"{owners[i % 20]}/seed-{i}.zip", sha("seed", i), sha("seedc", i), f"seed-{i}", [sha("seed", i, k) for k in range(16)]))
    await c.executemany("INSERT INTO public.corpus_r2_objects(name,size_bytes,sha256) VALUES($1,124000,$2) ON CONFLICT DO NOTHING", [(r[2], r[3]) for r in rows])
    for j in range(0, len(rows), 500):
        await c.executemany("INSERT INTO public.corpus_uploads(batch_id,uploaded_by,original_filename,storage_path,file_size_bytes,sha256,content_sha256,v21_batch_id,v21_case_raw_hashes,format_version,storage_provider) VALUES($1,$2,'corpus.zip',$3,124000,$4,$5,$6,$7,'r12.1-zip/1','r2')", rows[j:j + 500])
    await c.execute("ANALYZE")


async def main():
    pool = await asyncpg.create_pool(host=a.dir, port=a.port, user="postgres", database="postgres", min_size=a.pool, max_size=a.pool, statement_cache_size=0)
    async with pool.acquire() as c:
        await seed(c)
        uids = [r["id"] for r in await c.fetch("INSERT INTO auth.users(email) SELECT $1||g||'@example.org' FROM generate_series(1,$2::int) g RETURNING id", RUN, a.users)]
        await c.execute("INSERT INTO public.profiles(id,email) SELECT id,email FROM auth.users ON CONFLICT DO NOTHING")
        SESSIONS.update(await c.fetch("INSERT INTO auth.sessions(user_id, aal) SELECT unnest($1::uuid[]), 'aal2' RETURNING user_id, id", uids))
        before = await c.fetchval("SELECT count(*) FROM public.corpus_uploads")
    print(f"{a.users} people x {a.archives} archives x {a.cases} cases, {a.pool} connections", flush=True)
    stop = asyncio.Event(); poll = asyncio.create_task(tabs(pool, uids, stop)); t0 = time.monotonic()
    await asyncio.gather(*(person(pool, u, n, t0) for n, u in enumerate(uids)))
    total = time.monotonic() - t0; stop.set(); await poll; await asyncio.sleep(1)
    async with pool.acquire() as c:
        now = await c.fetchval("SELECT count(*) FROM public.corpus_uploads")
        seqs = await c.fetchrow("SELECT count(*) n, count(DISTINCT corpus_seq) d FROM public.corpus_uploads")
        hashes = await c.fetchval("SELECT count(*) FROM public.corpus_case_hashes h JOIN public.corpus_uploads u ON u.id=h.upload_id WHERE u.v21_batch_id LIKE 'b-'||$1||'%'", RUN)
    print(f"finished in {total:.0f} s; rows added {now - before} of {a.users * a.archives}; serials unique: {seqs['n'] == seqs['d']}; case hashes {hashes}")
    for k, v in sorted(LAT.items()):
        v.sort(); print(f"  {k:<16} n={len(v):<6} median {statistics.median(v):6.2f}s  p95 {v[int(len(v) * .95)]:6.2f}s  max {v[-1]:6.2f}s")
    for k, v in STATS.most_common(): print(f"  {v:>6}  {k}")
    if now - before != a.users * a.archives or seqs["n"] != seqs["d"]:
        raise SystemExit("FAILED: an archive was lost or a serial repeated")


asyncio.run(main())
