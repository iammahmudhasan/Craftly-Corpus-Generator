/**
 * Checks for the locked second R2 bucket: every archive is copied once under a key that
 * carries its hash, only verified copies are marked, a locked copy that already exists
 * counts, a changed or missing main copy is reported, and backups are copied once.
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');

async function bundle(tempRoot, entry, name) {
  const outfile = path.join(tempRoot, name);
  await build({ entryPoints: [path.resolve(entry)], bundle: true, format: 'esm', platform: 'neutral', outfile, logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
}

/** Two buckets behind a fake fetch; the vault refuses overwrites and deletes, as its lock rule does. */
function fakeR2(sig, buckets) {
  const real = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const [, bucket, ...rest] = new URL(String(input)).pathname.split('/');
    const key = decodeURIComponent(rest.join('/'));
    const store = buckets[bucket];
    const headers = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    if (init.method === 'PUT') {
      const [, from, ...src] = headers['x-amz-copy-source'].split('/');
      const bytes = buckets[from].get(decodeURIComponent(src.join('/')));
      if (!bytes) return new Response('<Error><Code>NoSuchKey</Code></Error>', { status: 200 });
      if (bucket === 'vault-b' && store.has(key)) return new Response('ObjectLockedByBucketPolicy', { status: 409 });
      store.set(key, bytes);
      return new Response('<CopyObjectResult/>', { status: 200 });
    }
    assert.equal(init.method, 'HEAD', 'the vault job only copies and looks');
    const obj = store.get(key);
    if (!obj) return new Response(null, { status: 404 });
    return new Response(null, { status: 200, headers: { 'content-length': String(obj.byteLength), 'x-amz-checksum-sha256': sig.hexToBase64(await sig.sha256Hex(obj)) } });
  };
  return () => { globalThis.fetch = real; };
}

export async function runR2VaultChecks(tempRoot) {
  const sig = await bundle(tempRoot, 'supabase/functions/_shared/r2_sigv4.ts', 'vaultSig.mjs');
  const { handleVaultSync, vaultKey } = await bundle(tempRoot, 'supabase/functions/corpus-upload/r2_vault.ts', 'r2Vault.mjs');
  const env = { R2_ACCOUNT_ID: 'c'.repeat(32), R2_ACCESS_KEY_ID: 'K', R2_SECRET_ACCESS_KEY: 'S', R2_BUCKET: 'main-b' };
  globalThis.Deno = { env: { get: (n) => env[n] } };
  const bytes = (t) => new TextEncoder().encode(t);
  const item = async (name, t) => ({ name, size_bytes: bytes(t).byteLength, sha256: await sig.sha256Hex(bytes(t)) });
  const main = new Map(), vault = new Map();
  const restore = fakeR2(sig, { 'main-b': main, 'vault-b': vault });
  const marked = [];
  const admin = (items) => ({
    rpc: async (fn, args) => {
      if (fn === 'list_r2_vault_candidates') return { data: items, error: null };
      marked.push(...args.p_items.map((i) => i.name));
      return { data: args.p_items.length, error: null };
    },
  });
  try {
    assert.equal((await handleVaultSync(admin([]))).skipped, 'R2_VAULT_BUCKET is not set');
    env.R2_VAULT_BUCKET = 'main-b';
    assert.ok((await handleVaultSync(admin([]))).skipped, 'the main bucket is never its own vault');
    env.R2_VAULT_BUCKET = 'vault-b';

    const good = await item('u1/corpus_000001.zip', 'one');
    const locked = await item('u1/corpus_000002.zip', 'two');
    const changed = await item('u1/corpus_000003.zip', 'three');
    const missing = await item('u1/corpus_000004.zip', 'four');
    const rescued = await item('u1/corpus_000005.zip', 'five');
    main.set(good.name, bytes('one'));
    main.set(locked.name, bytes('two')); vault.set(vaultKey(locked.name, locked.sha256), bytes('two'));
    main.set(changed.name, bytes('THREE'));
    vault.set(vaultKey(rescued.name, rescued.sha256), bytes('five'));
    const today = new Date().toISOString().slice(0, 10);
    main.set(`db-backups/daily/craftly-${today}.dump.gpg`, bytes('dump'));
    main.set(`db-backups/daily/craftly-${today}.dump.gpg.sha256`, bytes('sum'));

    const r = await handleVaultSync(admin([good, locked, changed, missing, rescued]));
    assert.deepEqual(marked.sort(), [good.name, locked.name, rescued.name].sort(), 'only verified copies are marked');
    assert.equal(r.failed, 2);
    assert.match(JSON.stringify(r.failures), /differs from its record[\s\S]*missing|missing[\s\S]*differs from its record/);
    assert.equal(vault.has(vaultKey(changed.name, changed.sha256)), false, 'changed bytes never reach the vault');
    assert.equal(vaultKey(good.name, good.sha256), `archives/u1/corpus_000001.${good.sha256}.zip`);
    assert.ok(vault.has(vaultKey(good.name, good.sha256)));
    assert.equal(r.backups_copied, 2);
    assert.equal((await handleVaultSync(admin([]))).backups_copied, 0, 'a backup is copied once');
  } finally {
    restore();
    delete globalThis.Deno;
  }

  const sql = read('supabase/migrations/20261222050000_r2_vault.sql');
  assert.ok(read('supabase/schema.sql').includes(sql.trim()), 'schema.sql holds the r2_vault migration verbatim');
  assert.equal(/TO (anon|authenticated)\b/.test(sql), false, 'the vault SQL is service-only');
  assert.match(read('supabase/functions/corpus-upload/index.ts'), /scheduledAction === 'vault_sync'\) return jsonResponse\(await handleVaultSync/);
  assert.match(read('supabase/functions/prompt-push/health.ts'), /vault_lag:/);
}
