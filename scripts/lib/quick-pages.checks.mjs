/**
 * Checks for docs/decisions/0042: no page zoom in chat, and pages that ask a slow server less often.
 * Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const text = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');

async function bundle(tempRoot, entry, name) {
  const outfile = path.join(tempRoot, `${name}.mjs`);
  await build({ entryPoints: [path.resolve(entry)], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
}

export async function runQuickPagesChecks(tempRoot) {
  // Chat, meetings and calls do not zoom; other pages do, and a photo has a zoom of its own.
  assert.match(text('src/App.tsx'), /useNoZoom\(activeSection === 'chat' \|\| activeSection === 'meetings'\)/);
  assert.match(text('src/features/chat/calls/components/CallScreen.tsx'), /useNoZoom\(!small\)/);
  assert.match(text('src/index.css'), /html\.no-zoom \{\s*touch-action: pan-x pan-y;/);
  assert.doesNotMatch(text('index.html'), /user-scalable|maximum-scale/, 'pages with something to read keep the zoom');
  const z = await bundle(tempRoot, 'src/lib/pictureZoom.ts', 'picture-zoom');
  const grown = z.zoomAt(z.WHOLE, 2, 100, 50);
  assert.deepEqual(grown, { scale: 2, x: -100, y: -50 }, 'the point under the finger stays there');
  assert.equal(z.zoomAt(z.WHOLE, 99, 0, 0).scale, z.MAX_ZOOM);
  const frame = { w: 400, h: 800 };
  assert.deepEqual(z.held({ scale: 2, x: 999, y: 999 }, { w: 400, h: 300 }, frame), { scale: 2, x: 200, y: 0 }, 'it cannot be pushed off the screen');
  assert.equal(z.held({ scale: 0.4, x: 5, y: 5 }, frame, frame), z.WHOLE);

  await pollChecks(await bundle(tempRoot, 'src/lib/poll.ts', 'poll'));
  signalChecks();
  downloadChecks();
  await readChecks(tempRoot);
}

/** The parts of the workspace stay out of the first download, and what the page may load is listed. */
function downloadChecks() {
  const app = text('src/App.tsx');
  assert.doesNotMatch(app, /from '\.\/features\/(chat|meetings|people|departments|review|feedback|cli)'/, 'pages come from src/pages');
  const parts = fs.readdirSync(path.resolve('src/pages')).filter((f) => f !== 'index.ts').map((f) => f.replace(/\.ts$/, ''));
  const list = text('src/pages/index.ts');
  for (const part of parts) assert.ok(list.includes(`import('./${part}')`), part);
  const files = fs.readdirSync(path.resolve('src'), { recursive: true }).filter((f) => /\.tsx?$/.test(f));
  for (const f of files) assert.doesNotMatch(text(path.join('src', f)), /from '[./]*\/pages\/\w+'/, `${f} would pull a part into the first download`);
  assert.deepEqual(JSON.parse(text('package.json')).sideEffects, ['./src/main.tsx', '**/*.css']);
  assert.match(text('src/lib/lazyPage.tsx'), /isAppReloadHeld\(\) \|\| !navigator\.onLine/, 'no reload over a call or an upload');
  assert.match(text('src/components/LiveCenter.tsx'), /holdAppReload\(true\)/, 'a release does not end a call');
  assert.doesNotMatch(text('index.html') + text('src/index.css'), /googleapis|gstatic/, 'no other server sees who opens the site');

  const headers = JSON.parse(text('vercel.json')).headers;
  const of = (source, key) => headers.find((h) => h.source === source)?.headers.find((h) => h.key === key)?.value;
  assert.match(of('/assets/(.*)', 'Cache-Control'), /max-age=31536000, immutable/);
  const csp = Object.fromEntries(of('/(.*)', 'Content-Security-Policy').split(';').map((d) => d.trim().split(/ (.*)/s)));
  assert.equal(csp['default-src'], "'self'");
  assert.equal(csp['script-src'], "'self' https://challenges.cloudflare.com");
  assert.equal(csp['object-src'], "'none'");
  for (const [name, value] of Object.entries(csp)) assert.doesNotMatch(value, /(^| )(https?:|\*)( |$)|unsafe-eval/, `${name} names its servers`);
}

/** A slow or failing server is asked less often, and never twice at once. */
async function pollChecks({ pollDelay, startPoll, POLL_LONGEST_MS }) {
  const range = [30_000, 45_000];
  assert.equal(pollDelay(range, 100, 0, () => 0), 30_000);
  assert.equal(pollDelay(range, 100, 0, () => 1), 45_000);
  assert.equal(pollDelay(range, 9_000, 0, () => 0), 72_000, 'an answer after nine seconds');
  assert.equal(pollDelay([4_000, 4_000], 500, 2), 8_000, 'the second failure');
  assert.equal(pollDelay(range, 100, 1, () => 0), 6_000, 'lost on the way: asked again within seconds');
  assert.equal(pollDelay(range, 9_000, 1, () => 0), 72_000, 'a failure of a slow server');
  assert.ok(pollDelay(range, 100, 5, () => 0) > 90_000, 'a server that keeps failing');
  assert.equal(pollDelay(range, 60_000, 9), POLL_LONGEST_MS);

  const rest = (ms) => new Promise((r) => setTimeout(r, ms));
  let at = 0;
  let most = 0;
  let asked = 0;
  const poll = startPoll(async () => {
    asked++;
    most = Math.max(most, ++at);
    await rest(30);
    at--;
  }, { every: () => [60_000, 60_000] });
  poll.soon();
  poll.soon();
  await rest(520);
  assert.deepEqual([asked, most], [2, 1], 'signals during a question are one more question, after it');
  poll.soon(10);
  poll.soon(20);
  await rest(80);
  assert.equal(asked, 3, 'signals that come together are one question');
  poll.stop();
  poll.soon();
  await rest(30);
  assert.equal(asked, 3);

  let tries = 0;
  const lost = startPoll(() => (++tries === 1 ? new Promise(() => {}) : Promise.resolve()), { every: () => [20, 20], answerMs: 40 });
  await rest(150);
  lost.stop();
  assert.ok(tries > 1, 'an answer that never comes does not end the questions');
}

/** The database says what changed; no page follows a table any more. */
/** What was read counts at once, and the server is told until it has heard it (docs/decisions/0043). */
async function readChecks(tempRoot) {
  const { stillNew } = await bundle(tempRoot, 'src/features/chat/chat.model.ts', 'chat-model-read');
  const chat = { at: '2026-12-23T13:34:02.5+00:00', unread: 3, marked: false };
  const read = (until, toldAt) => ({ until, toldAt });
  assert.deepEqual(stillNew(chat, undefined, 10), { unread: 3, marked: false });
  assert.equal(stillNew(chat, read(chat.at, null), 10).unread, 0, 'read here, the server has not heard it');
  assert.equal(stillNew(chat, read(chat.at, 20), 10).unread, 0, 'a list from before the server heard it');
  assert.equal(stillNew(chat, read(chat.at, 20), 30).unread, 3, 'after that the server knows best');
  assert.equal(stillNew(chat, read('2026-12-23T13:34:00+00:00', null), 10).unread, 3, 'somebody wrote again');
  assert.equal(stillNew({ ...chat, unread: 0, marked: true }, read(chat.at, 20), 30).marked, true, 'marked as unread by hand');

  const service = text('src/features/chat/chat.service.ts');
  assert.match(service, /markUnitChatSeen = [^\n]* => call</, 'a refused report is an error, not a success');
  assert.doesNotMatch(text('src/features/chat/chatThread.controller.ts') + text('src/features/chat/components/ChatSection.tsx'), /markUnitChatSeen/, 'only read.ts reports');
  const sql = text('supabase/migrations/20261226020000_read_until.sql');
  assert.match(sql, /seen_at = GREATEST\(r\.seen_at, EXCLUDED\.seen_at\)/, 'a late report takes nothing back');
  // The push names the chat, never what is in it.
  assert.match(text('public/prompt-sw.js'), /postMessage\(\{ type: 'craftly-push', url: options\.data\.url \}\)/);
  assert.doesNotMatch(text('supabase/functions/prompt-push/chat_notice.ts'), /message_id|m\.body|\.text\b/);
}

function signalChecks() {
  const files = fs.readdirSync(path.resolve('src'), { recursive: true }).filter((f) => /\.tsx?$/.test(f));
  for (const f of files) assert.doesNotMatch(text(path.join('src', f)), /postgres_changes'/, `${f} follows a table`);
  const sql = text('supabase/migrations/20261226000000_live_signals.sql');
  const policy = sql.match(/CREATE POLICY "Listen to own chats"[\s\S]*?;/)[0];
  assert.match(policy, /ANY \(\(SELECT private\.my_chat_unit_keys\(\)\)::TEXT\[\]\)/, 'only chats the person is in, looked up once');
  // A message goes out as locked as it is stored, and a signal that fails stops nothing.
  assert.match(sql, /to_jsonb\(NEW\) - '\{files,mentions,seen_by\}'/);
  for (const name of ['tell_room', 'tell_people']) assert.match(sql, new RegExp(`FUNCTION private\\.${name}[\\s\\S]*?EXCEPTION WHEN OTHERS THEN\\s+NULL;`));
  assert.match(sql, /private\.tell_room\(TEXT, TEXT, JSONB\) FROM PUBLIC, anon, authenticated/);
  assert.match(sql, /private\.tell_people\(UUID\[\], TEXT, JSONB\) FROM PUBLIC, anon, authenticated/);
  // A publication does not throw the coverage snapshot away, and one upload at a time computes the next.
  const kept = text('supabase/migrations/20261226010000_coverage_snapshot_kept.sql');
  assert.match(kept, /SET outdated = true WHERE NOT c\.outdated;/);
  assert.match(kept, /IF NOT pg_try_advisory_xact_lock\([^;]+\) AND v_kept\.snapshot IS NOT NULL THEN/);
}
