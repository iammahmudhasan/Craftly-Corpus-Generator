/**
 * Checks for the Cloudflare R2 archive store: the SigV4 signer against AWS's
 * published S3 examples, object-key safety, and that secret values never leave
 * r2_store.ts. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

async function bundle(tempRoot, entry, name) {
  const outfile = path.join(tempRoot, name);
  await build({ entryPoints: [path.resolve(entry)], bundle: true, format: 'esm', platform: 'neutral', outfile, logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
}

export async function runR2Checks(tempRoot) {
  const sig = await bundle(tempRoot, 'supabase/functions/_shared/r2_sigv4.ts', 'r2Sigv4.mjs');
  const creds = { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', region: 'us-east-1' };
  const now = new Date('2013-05-24T00:00:00Z');

  const get = await sig.signHeaders({ creds, method: 'GET', url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'), headers: { Range: 'bytes=0-9' }, now });
  assert.match(get.authorization, /Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/, 'AWS GET example');
  const body = 'Welcome to Amazon S3.';
  const put = await sig.signHeaders({
    creds, method: 'PUT', url: new URL('https://examplebucket.s3.amazonaws.com/test$file.text'),
    headers: { Date: 'Fri, 24 May 2013 00:00:00 GMT', 'x-amz-storage-class': 'REDUCED_REDUNDANCY' },
    payloadSha256: await sig.sha256Hex(body), now,
  });
  assert.match(put.authorization, /Signature=98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd$/, 'AWS PUT example (encoded key)');
  const presigned = await sig.presignUrl({ creds, method: 'GET', url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'), expiresSeconds: 86400, now });
  assert.match(presigned, /X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404$/, 'AWS presigned URL example');
  assert.equal(sig.hexToBase64('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'), '47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=');
  assert.equal(sig.uriEncode('a b/c~', true), 'a%20b/c~');

  globalThis.Deno = { env: { get: (n) => ({ R2_ACCOUNT_ID: 'a'.repeat(32), R2_ACCESS_KEY_ID: 'AKID', R2_SECRET_ACCESS_KEY: 'SECRET', R2_BUCKET: 'craftly-corpus-archives' })[n] } };
  const store = await bundle(tempRoot, 'supabase/functions/_shared/r2_store.ts', 'r2Store.mjs');
  assert.equal(store.r2Configured(), true);
  const url = await store.r2SignedUrl('u1/corpus_000001.zip', 60);
  assert.match(url, /^https:\/\/a{32}\.r2\.cloudflarestorage\.com\/craftly-corpus-archives\/u1\/corpus_000001\.zip\?/);
  assert.equal(url.includes('SECRET'), false, 'signed URLs never carry the secret');
  for (const bad of ['../x.zip', '/abs.zip', 'a//b.zip', 'a b.zip']) {
    await assert.rejects(store.r2SignedUrl(bad, 60), /Unsafe R2 object key/, `rejects key ${bad}`);
  }
  delete globalThis.Deno;

  await runArchiveRoutingChecks(tempRoot, sig);

  const src = fs.readFileSync(path.resolve('supabase/functions/_shared/r2_store.ts'), 'utf8');
  assert.equal(/console\.[a-z]+\([^)]*(secret|creds)/i.test(src), false, 'r2_store never logs credentials');
  assert.match(src, /'x-amz-checksum-sha256': hexToBase64\(sha256\)/, 'uploads carry a SHA-256 checksum R2 enforces');
}

/** In-memory R2 behind a fake fetch: enforces x-amz-checksum-sha256 like R2 does. */
function installFakeR2(sig) {
  const objects = new Map();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url);
    const key = decodeURIComponent(url.pathname.split('/').slice(2).join('/'));
    const method = (init.method || 'GET').toUpperCase();
    const h = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    if (method === 'PUT') {
      const body = new Uint8Array(init.body);
      if (h['x-amz-checksum-sha256'] !== sig.hexToBase64(await sig.sha256Hex(body))) return new Response('BadDigest', { status: 400 });
      objects.set(key, body);
      return new Response(null, { status: 200 });
    }
    const obj = objects.get(key);
    if (method === 'DELETE') { objects.delete(key); return new Response(null, { status: 204 }); }
    if (!obj) return new Response(null, { status: 404 });
    if (method === 'HEAD') {
      return new Response(null, { status: 200, headers: { 'content-length': String(obj.byteLength), 'x-amz-checksum-sha256': sig.hexToBase64(await sig.sha256Hex(obj)) } });
    }
    return new Response(obj, { status: 200 });
  };
  return { objects, restore: () => { globalThis.fetch = realFetch; } };
}

/** Fake service client: corpus_r2_objects registry, a Supabase bucket, and the offload RPCs. */
function fakeAdmin({ registry, bucket, candidates = [], markFails = false, calls, orphans = [], sweep = {}, uploads = [] }) {
  const table = (name) => {
    const q = { _filters: [], _op: 'select', _patch: null };
    const run = () => {
      if (name === 'corpus_uploads' && q._in) return { data: uploads.filter((u) => q._in.includes(u.storage_path)), error: null };
      if (name !== 'corpus_r2_objects') return { data: [], error: null, count: 0 };
      if (q._op === 'delete') { for (const [, v] of q._filters) registry.delete(v); return { error: null }; }
      if (q._op === 'update') { for (const [, v] of q._filters) if (registry.has(v)) registry.set(v, { ...registry.get(v), ...q._patch }); return { error: null }; }
      const names = q._in ?? [];
      return { data: names.filter((n) => registry.has(n)).map((n) => ({ name: n })), error: null };
    };
    Object.assign(q, {
      select: (_c, opts) => { if (opts?.head) q._head = true; return q; },
      in: (_c, v) => { q._in = v; return q; },
      eq: (c, v) => { q._filters.push([c, v]); return q; },
      like: () => q, neq: () => q, lt: () => q, limit: () => q,
      delete: () => { q._op = 'delete'; return q; },
      update: (patch) => { q._op = 'update'; q._patch = patch; return q; },
      then: (res, rej) => Promise.resolve(q._head ? { count: 7, error: null } : run()).then(res, rej),
    });
    return q;
  };
  return {
    from: table,
    rpc: async (fn, args) => {
      calls.push(fn);
      if (fn === 'list_r2_offload_candidates') return { data: candidates, error: null };
      if (fn === 'mark_corpus_uploads_in_r2') {
        if (markFails) return { data: null, error: { message: 'boom' } };
        for (const it of args.p_items) registry.set(it.storage_path, { size_bytes: it.size_bytes, sha256: it.sha256 });
        return { data: args.p_items.map((it) => ({ upload_id: it.upload_id, ok: true })), error: null };
      }
      if (fn === 'list_orphaned_corpus_storage_objects') return { data: { total_orphans: orphans.length, objects: orphans.map((storage_path) => ({ storage_path })) }, error: null };
      if (fn === 'list_storage_sweep_objects') return { data: (sweep[args.p_kind] ?? []).filter((n) => bucket.has(n)).map((name) => ({ name })), error: null };
      if (fn === 'list_r2_redundant_supabase_copies') return { data: [...bucket.keys()].filter((n) => registry.has(n)).map((name) => ({ name })), error: null };
      return { data: null, error: { message: `unexpected rpc ${fn}` } };
    },
    storage: {
      from: () => ({
        download: async (p) => (bucket.has(p) ? { data: new Blob([bucket.get(p)]), error: null } : { data: null, error: { message: 'Object not found' } }),
        createSignedUrl: async (p) => ({ data: { signedUrl: `supabase://${p}` }, error: null }),
        createSignedUrls: async (ps) => ({ data: ps.map((p) => ({ path: p, signedUrl: `supabase://${p}`, error: null })), error: null }),
        remove: async (ps) => { const gone = ps.filter((p) => bucket.delete(p)); return { data: gone.map((name) => ({ name })), error: null }; },
        upload: async (p, b) => { bucket.set(p, b); return { data: { path: p }, error: null }; },
      }),
    },
  };
}

async function runArchiveRoutingChecks(tempRoot, sig) {
  globalThis.Deno = { env: { get: (n) => ({ R2_ACCOUNT_ID: 'b'.repeat(32), R2_ACCESS_KEY_ID: 'AKID', R2_SECRET_ACCESS_KEY: 'SECRET', R2_BUCKET: 'craftly-corpus-archives' })[n] } };
  const fake = installFakeR2(sig);
  try {
    const { archiveStorage } = await bundle(tempRoot, 'supabase/functions/_shared/archive_storage.ts', 'archiveStorage.mjs');
    const { handleOffloadArchivesToR2 } = await bundle(tempRoot, 'supabase/functions/corpus-upload/r2_offload.ts', 'r2Offload.mjs');
    const { canOpenArchive } = await bundle(tempRoot, 'supabase/functions/corpus-upload/archive_links_handler.ts', 'archiveLinks.mjs');
    const enc = new TextEncoder();
    const owner = '11111111-1111-4111-8111-111111111111';
    const pA = `${owner}/corpus_000001.zip`, pB = `${owner}/corpus_000002.zip`, pC = `${owner}/corpus_000003.zip`, pD = `${owner}/corpus_000004.zip`;
    const bytes = { [pA]: enc.encode('archive A'), [pB]: enc.encode('archive B'), [pC]: enc.encode('archive C'), [pD]: enc.encode('archive D') };
    const sha = async (p) => sig.sha256Hex(bytes[p]);

    // Access rule mirrors the bucket's read policy.
    assert.equal(canOpenArchive({ userId: owner, isAdmin: false }, pA), true);
    assert.equal(canOpenArchive({ userId: '22222222-2222-4222-8222-222222222222', isAdmin: false }, pA), false, 'others cannot open my archive');
    assert.equal(canOpenArchive({ userId: 'x', isAdmin: true }, pA), true);
    assert.equal(canOpenArchive({ userId: owner, isAdmin: true }, `${owner}/../x.zip`), false);

    // Dry run: verifies, copies nothing.
    let registry = new Map(); let bucket = new Map(Object.entries(bytes)); let calls = [];
    const cands = [
      { id: 'a', storage_path: pA, file_size_bytes: bytes[pA].byteLength, sha256: await sha(pA) },
      { id: 'b', storage_path: pB, file_size_bytes: bytes[pB].byteLength, sha256: null },
      { id: 'c', storage_path: pC, file_size_bytes: bytes[pC].byteLength, sha256: 'f'.repeat(64) },
      { id: 'd', storage_path: pD, file_size_bytes: 999, sha256: null },
    ];
    let out = await handleOffloadArchivesToR2(fakeAdmin({ registry, bucket, candidates: cands, calls }), {}, false);
    assert.equal(out.dry_run, true);
    assert.equal(fake.objects.size, 0, 'dry run copies nothing');
    assert.equal(calls.includes('mark_corpus_uploads_in_r2'), false);
    assert.equal(bucket.size, 4, 'dry run deletes nothing');

    // Real run: A and B move; C (sha differs) and D (size differs) stay in Supabase.
    out = await handleOffloadArchivesToR2(fakeAdmin({ registry, bucket, candidates: cands, calls }), { dry_run: false }, false);
    assert.equal(out.moved, 2, JSON.stringify(out));
    assert.deepEqual([...fake.objects.keys()].sort(), [pA, pB]);
    assert.deepEqual([...bucket.keys()].sort(), [pC, pD], 'Supabase copies go only for archives switched to R2');
    assert.equal(out.failed, 2);
    assert.match(JSON.stringify(out.failures), /do not match the row sha256/);
    assert.match(JSON.stringify(out.failures), /size differs/);

    // Mark failure: copies exist in R2 but Supabase keeps every byte.
    const reg2 = new Map(); const bucket2 = new Map([[pC, enc.encode('archive C')]]); const calls2 = [];
    out = await handleOffloadArchivesToR2(fakeAdmin({ registry: reg2, bucket: bucket2, markFails: true, calls: calls2,
      candidates: [{ id: 'c', storage_path: pC, file_size_bytes: 9, sha256: null }] }), { dry_run: false }, false);
    assert.equal(out.moved, 0);
    assert.equal(bucket2.has(pC), true, 'a failed switch never deletes the Supabase copy');

    // An API upload stores its own R2 copy: no download from Supabase, and a failure changes nothing.
    const { copyUploadToR2, afterResponse } = await bundle(tempRoot, 'supabase/functions/corpus-upload/direct_r2_copy.ts', 'directR2.mjs');
    const pE = `${owner}/corpus_000005.zip`;
    const regE = new Map(); const callsE = []; const bucketE = new Map([[pE, enc.encode('archive E')]]);
    assert.equal(await copyUploadToR2(fakeAdmin({ registry: regE, bucket: bucketE, calls: callsE }), 'e', pE, enc.encode('archive E')), true);
    assert.equal(new TextDecoder().decode(fake.objects.get(pE)), 'archive E');
    assert.equal(regE.has(pE), true);
    assert.equal(bucketE.has(pE), true, 'the Supabase copy is left to the offload job');
    assert.equal(await copyUploadToR2(fakeAdmin({ registry: new Map(), bucket: bucketE, calls: [], markFails: true }), 'e', pE, enc.encode('archive E')), false, 'a failed switch is not an upload failure');
    fake.objects.delete(pE);
    let ran = false;
    await afterResponse(Promise.resolve().then(() => { ran = true; }));
    assert.equal(ran, true, 'without waitUntil the work is awaited');

    // Scheduled run: day-old .staged_commit_ orphans go; browser .staging_ copies and canonical archives stay.
    // Real staged names end in the part number (production had 69 like this), older ones in .zip.
    const sc = `${owner}/.staged_commit_${owner}_7`;
    const scZip = `${owner}/.staged_commit_${owner}_abcd1234.zip`;
    const st = `${owner}/.staging_${owner}.zip`;
    const bucket3 = new Map([[sc, enc.encode('x')], [scZip, enc.encode('x')], [st, enc.encode('y')], [pC, enc.encode('archive C')]]);
    out = await handleOffloadArchivesToR2(fakeAdmin({ registry: new Map(), bucket: bucket3, calls: [], orphans: [sc, scZip, st, pC] }), {}, true, 7);
    assert.equal(out.staged_orphans_removed, 0, 'an idle minute does not scan storage');
    assert.equal(out.storage_sweep, null);
    out = await handleOffloadArchivesToR2(fakeAdmin({ registry: new Map(), bucket: bucket3, calls: [], orphans: [sc, scZip, st, pC] }), {}, true, 10);
    assert.equal(out.staged_orphans_removed, 2, JSON.stringify(out));
    assert.deepEqual([...bucket3.keys()].sort(), [st, pC].sort(), 'only .staged_commit_ orphans are pruned');
    out = await handleOffloadArchivesToR2(fakeAdmin({ registry: new Map(), bucket: new Map([[sc, enc.encode('x')]]), calls: [], orphans: [sc] }), { dry_run: false }, false);
    assert.equal(out.staged_orphans_removed, 0, 'admin runs never prune');

    // Settled staged files (ADR 0058) go to R2 first; one an upload row points at stays.
    const kept = `${owner}/.staging_kept.zip`;
    const bucket4 = new Map([[st, enc.encode('refused twin')], [kept, enc.encode('sent again')]]);
    out = await handleOffloadArchivesToR2(fakeAdmin({ registry: new Map(), bucket: bucket4, calls: [], sweep: { settled: [st, kept] }, uploads: [{ storage_path: kept }] }), {}, true, 10);
    assert.equal(out.storage_sweep.error, undefined, JSON.stringify(out.storage_sweep));
    assert.equal(out.storage_sweep.settled_archived, 1);
    assert.deepEqual([...bucket4.keys()], [kept]);
    assert.equal(new TextDecoder().decode(fake.objects.get(`staging-archive/${st}`)), 'refused twin');

    // Routing: R2 paths come from R2, the rest from Supabase.
    const store = archiveStorage(fakeAdmin({ registry, bucket, calls }));
    const dlA = await store.download(pA);
    assert.equal(new TextDecoder().decode(new Uint8Array(await dlA.data.arrayBuffer())), 'archive A');
    const dlC = await store.download(pC);
    assert.equal(new TextDecoder().decode(new Uint8Array(await dlC.data.arrayBuffer())), 'archive C');
    const links = (await store.createSignedUrls([pA, pC], 60)).data;
    assert.match(links[0].signedUrl, /^https:\/\/b{32}\.r2\.cloudflarestorage\.com\//);
    assert.equal(links[1].signedUrl, `supabase://${pC}`);
    const up = await store.upload(pA, enc.encode('archive A v2'), { contentType: 'application/zip', upsert: true });
    assert.equal(up.error, null);
    assert.equal(new TextDecoder().decode(fake.objects.get(pA)), 'archive A v2', 'replacing an R2 archive writes R2');
    assert.equal(registry.get(pA).size_bytes, 12);
    const rm = await store.remove([pA, pC]);
    assert.deepEqual(rm.data.map((d) => d.name).sort(), [pA, pC].sort());
    assert.equal(fake.objects.has(pA), false);
    assert.equal(registry.has(pA), false, 'registry row goes with the R2 object');
  } finally {
    fake.restore();
    delete globalThis.Deno;
  }

  // Static guarantees.
  const sql = fs.readFileSync(path.resolve('supabase/migrations/20261217233000_r2_archive_store.sql'), 'utf8');
  assert.equal(fs.readFileSync(path.resolve('supabase/schema.sql'), 'utf8').includes(sql.trim()), true, 'schema.sql must contain the r2_archive_store migration verbatim');
  assert.match(sql, /IF NEW\.storage_provider = 'r2' THEN[\s\S]*FROM public\.corpus_r2_objects r/, 'trigger checks R2 rows against the registry');
  assert.match(sql, /BEFORE UPDATE OF storage_path, is_trashed, status, storage_provider/);
  assert.match(sql, /REVOKE ALL ON public\.corpus_r2_objects FROM PUBLIC, anon, authenticated;/);
  for (const fn of ['list_r2_offload_candidates(INTEGER, INTERVAL)', 'mark_corpus_uploads_in_r2(JSONB)', 'list_r2_redundant_supabase_copies(INTEGER)', 'schedule_r2_archive_offload(TEXT)']) {
    assert.match(sql, new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn.replace(/[()]/g, '\\$&')} FROM PUBLIC, anon, authenticated;`), `${fn} is service-only`);
  }
  const swap = fs.readFileSync(path.resolve('supabase/functions/corpus-upload/storage_swap_repair.ts'), 'utf8');
  assert.match(swap, /\.eq\('storage_provider', 'supabase'\)/, 'swap repair never touches R2 archives');
  for (const f of ['src/features/uploads/uploadsDownload.service.ts', 'src/features/review/review.service.ts', 'supabase/functions/corpus-api/index.ts', 'supabase/functions/corpus-cli/index.ts', 'supabase/functions/corpus-cli/training.ts']) {
    const text = fs.readFileSync(path.resolve(f), 'utf8');
    assert.equal(/\.from\((BUCKET_NAME|'corpus-archives')\)\s*\.(download|createSignedUrls?)\(/.test(text), false, `${f} reads archives through the provider-aware path`);
  }

  // Faster cadence: every 3 minutes, existing job altered in place, batch size unchanged.
  const fast = fs.readFileSync(path.resolve('supabase/migrations/20261218008000_faster_r2_offload.sql'), 'utf8');
  assert.equal(fs.readFileSync(path.resolve('supabase/schema.sql'), 'utf8').includes(fast.trim()), true, 'schema.sql must contain the faster_r2_offload migration verbatim');
  assert.match(fast, /'r2-archive-offload',\s+'\*\/3 \* \* \* \*'/, 'new environments schedule every 3 minutes');
  assert.match(fast, /cron\.alter_job\(jobid, schedule := '\*\/3 \* \* \* \*'\)\s+FROM cron\.job\s+WHERE jobname = 'r2-archive-offload'/);
  assert.match(fast, /timeout_milliseconds := 140000/, 'HTTP timeout stays below the 180 s gap');
  assert.match(fast, /REVOKE ALL ON FUNCTION public\.schedule_r2_archive_offload\(TEXT\) FROM PUBLIC, anon, authenticated;/);
  const offload = fs.readFileSync(path.resolve('supabase/functions/corpus-upload/r2_offload.ts'), 'utf8');
  assert.match(offload, /const TIME_BUDGET_MS = 110_000;/, 'a run stops starting copies well before the next one');
  // upload_load_safety: the cron runs every minute and a scheduled run moves up to 500
  // archives within 40 s (load-safety.checks.mjs).
  assert.match(offload, /scheduled \? 500 : 20/, 'scheduled runs move up to 500 archives');
}
