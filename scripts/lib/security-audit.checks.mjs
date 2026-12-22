/**
 * Checks from the December 2026 security audit: the edge ZIP reader stops a zip
 * bomb as soon as a member expands past its declared size; signed-in accounts
 * cannot insert corpus_uploads rows directly and the website has no direct-insert
 * fallback; the server screens website uploads on a cron sweep and records the
 * result outside corpus_uploads; the site sends anti-framing and nosniff headers.
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const MIGRATION = 'supabase/migrations/20261219040000_upload_server_screen.sql';
const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');

/** One-member ZIP whose header declares `declared` bytes but whose deflate stream expands to `actual`. */
function lyingZip(declared, actual) {
  const name = Buffer.from('manifest.json');
  const data = zlib.deflateRawSync(Buffer.alloc(actual, 0x20), { level: 9 });
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(declared, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(declared, 24);
  central.writeUInt16LE(name.length, 28);
  const cdOffset = local.length + name.length + data.length;
  const cdSize = central.length + name.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(cdOffset, 16);
  return new Uint8Array(Buffer.concat([local, name, data, central, name, eocd]));
}

export async function runSecurityAuditChecks(tempRoot) {
  // 1. Zip bomb: a 100-byte claim that inflates to 128 MiB is refused without inflating it all.
  const outfile = path.join(tempRoot, 'static-worker-audit.mjs');
  await build({
    entryPoints: [path.resolve('supabase/functions/corpus-upload/static_worker.ts')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'silent',
  });
  const worker = await import(pathToFileURL(outfile).href);
  const bomb = lyingZip(100, 128 << 20);
  const before = process.memoryUsage().rss;
  await assert.rejects(
    worker.readZipMembers(bomb, 5 << 20, { requireV21Roots: false }),
    /expands past its declared size/,
    'a member that expands past its declared size is refused'
  );
  assert.ok(process.memoryUsage().rss - before < 48 << 20, 'the zip bomb is stopped before it fills memory');
  const src = read('supabase/functions/corpus-upload/static_worker.ts');
  assert.doesNotMatch(src, /await inflateRaw\(/, 'no unbounded inflate is left');
  assert.match(src, /inflateRawBounded\(compSlice, uncompSize\)/, 'members inflate up to their declared size');

  // 2. No direct inserts into corpus_uploads.
  const sql = read(MIGRATION);
  assert.match(sql, /^SET lock_timeout = '3s';$/m, 'the migration must never wait behind live traffic');
  assert.match(sql, /DROP POLICY IF EXISTS "Contributors can insert their own uploads" ON public\.corpus_uploads;/);
  assert.doesNotMatch(sql, /ALTER TABLE public\.corpus_uploads/, 'corpus_uploads is not altered');
  const schema = read('supabase/schema.sql');
  assert.match(schema, /DROP POLICY IF EXISTS "Contributors can insert their own uploads" ON public\.corpus_uploads;/, 'schema.sql records the dropped policy');
  for (const rel of ['src/features/uploads/uploadCommit.service.ts', 'src/features/uploads/uploadCommitVerify.service.ts']) {
    const code = read(rel);
    assert.doesNotMatch(code, /commitChunkFallbackSingle/, `${rel}: no direct-insert fallback`);
    assert.doesNotMatch(code, /from\('corpus_uploads'\)\s*\.insert\(/, `${rel}: the website never inserts corpus_uploads rows itself`);
  }

  // 3. Server screen of website uploads.
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.corpus_upload_screens/);
  assert.match(sql, /ALTER TABLE public\.corpus_upload_screens ENABLE ROW LEVEL SECURITY;/);
  assert.match(sql, /USING \(\(SELECT private\.is_current_user_admin\(\)\)\);/, 'only admins read screen results');
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.list_unscreened_corpus_uploads\(TIMESTAMPTZ, INTEGER\) TO service_role;/);
  assert.doesNotMatch(sql, /list_unscreened_corpus_uploads\(TIMESTAMPTZ, INTEGER\) TO authenticated/);
  assert.match(sql, /'upload-server-screen',\s+'1-59\/5 \* \* \* \*'/, 'the sweep runs every 5 minutes');
  const screen = read('supabase/functions/corpus-upload/server_screen.ts');
  assert.match(screen, /await screenR12Archive\(bytes, SCREEN_MAX_BYTES, /, 'the sweep runs the API upload screen (with the rules of the upload time)');
  assert.match(screen, /errorCode: 'server_screen_rejected'/);
  assert.match(screen, /kind: outcome === 'rejected' \? 'content' : 'system'/, 'a held archive is the contributor\'s to fix; one that could not be held stays open for admins');
  assert.doesNotMatch(screen, /from\('corpus_uploads'\)/, 'the sweep changes corpus_uploads only through hold_rejected_upload');
  // A refused archive is held, an unchecked one does not train (docs/decisions/0023).
  assert.ok(screen.indexOf("rpc('hold_rejected_upload'") > 0 && screen.indexOf("rpc('hold_rejected_upload'") < screen.indexOf("from('corpus_upload_screens').upsert("), 'held before the result is recorded');
  const holdSql = read('supabase/migrations/20261222110000_hold_rejected_uploads.sql');
  assert.match(holdSql, /hold_rejected_upload\(UUID\) FROM PUBLIC, anon, authenticated;/);
  assert.match(holdSql, /WHEN b\.unscreened THEN 'awaiting_server_check'/);
  assert.doesNotMatch(holdSql, /DELETE FROM/i, 'holding deletes nothing');
  // Chat units (docs/decisions/0024).
  const chatSql = read('supabase/migrations/20261222120000_unit_chat_membership.sql');
  assert.match(chatSql, /FOR SELECT TO authenticated\s+USING \(private\.can_use_chat_unit\(unit_key\)\);/);
  assert.equal(chatSql.match(/IF NOT private\.can_use_chat_unit\(/g)?.length, 2, 'bump and seen check the unit');
  assert.match(chatSql, /is_current_user_ceo\(\)[\s\S]{0,200}'aal1'\) = 'aal2'/, 'CEO rights need the second step');
  const router = read('supabase/functions/corpus-upload/index.ts');
  assert.match(router, /scheduledAction === 'screen_uploads'\) return jsonResponse\(await sweepUnscreenedUploads\(supabaseAdmin\), 200\);/);
  const gate = router.slice(router.indexOf("req.headers.get('x-recovery-secret')"), router.indexOf("scheduledAction === 'screen_uploads') return"));
  assert.match(gate, /verify_staged_recovery_secret/, 'the sweep needs the cron secret');

  // 4. Security headers on every page.
  const vercel = JSON.parse(read('vercel.json'));
  const headers = new Map(vercel.headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key, h.value]));
  assert.match(headers.get('Content-Security-Policy'), /frame-ancestors 'none'/, 'no site can frame the app');
  assert.equal(headers.get('X-Frame-Options'), 'DENY');
  assert.equal(headers.get('X-Content-Type-Options'), 'nosniff');
  assert.ok(headers.get('Referrer-Policy'));
}
