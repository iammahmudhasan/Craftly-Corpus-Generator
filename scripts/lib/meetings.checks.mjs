// Meetings: who comes in, whose key it is, what the media server sees (docs/decisions/0041).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');
const body = (sql, name) => {
  const from = sql.indexOf(`FUNCTION ${name}(`);
  assert.notEqual(from, -1, name);
  return sql.slice(from, sql.indexOf('\n$$;', from));
};

export async function runMeetingChecks(tempRoot) {
  const load = async (entry, name) => {
    const outfile = path.join(tempRoot, `${name}.mjs`);
    await build({ entryPoints: [path.resolve(entry)], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent', external: ['react'] });
    return import(pathToFileURL(outfile).href);
  };
  const m = await load('src/features/meetings/meetings.model.ts', 'meetModel');
  const l = await load('src/features/meetings/room/layout.ts', 'meetLayout');
  const f = await load('src/lib/frames.ts', 'meetFrames');

  // The list.
  const at = Date.parse('2026-12-25T10:00:00Z');
  const card = (over) => ({ id: over.id, starts_at: '2026-12-25T12:00:00Z', minutes: 30, planned: true, ended_at: null, here: [], ...over });
  const s = m.sorted([card({ id: 'later' }), card({ id: 'soon', starts_at: '2026-12-25T11:00:00Z' }), card({ id: 'on', starts_at: '2026-12-25T09:45:00Z' }), card({ id: 'long', starts_at: '2026-12-25T08:00:00Z', here: [{}] }), card({ id: 'over', starts_at: '2026-12-25T09:00:00Z', ended_at: 'x' })], at);
  assert.deepEqual([s.now, s.next, s.past].map((x) => x.map((c) => c.id)), [['on', 'long'], ['soon', 'later'], ['over']]);
  assert.equal(m.clockText(3_725_000), '1:02:05');
  assert.equal(m.lengthText(90), '1 h 30 min');
  assert.deepEqual(m.fieldsOf(m.nextSlot(new Date(2026, 11, 25, 9, 55))), { day: '2026-12-25', time: '10:30' });
  assert.deepEqual(m.fieldsOf(m.nextSlot(new Date(2026, 11, 25, 23, 45))), { day: '2026-12-26', time: '00:00' });

  // The faces.
  assert.equal(l.bestColumns(1, 1200, 700), 1);
  assert.equal(l.bestColumns(4, 1200, 700), 2);
  assert.equal(l.bestColumns(4, 360, 700), 1);
  const people = ['a', 'b', 'c', 'd'].map((device) => ({ device, screen_v: null }));
  const order = (...args) => l.ordered(people, ...args).map((p) => p.device).join('');
  assert.equal(order('b', 2, null), 'abcd', 'who is on the page stays there');
  assert.equal(order('d', 2, null), 'adbc', 'who speaks behind it takes its last place');
  assert.equal(order(null, 2, 'c'), 'cabd');
  assert.equal(l.sharing([{ screen_v: 1 }, { screen_v: 3 }, { screen_v: null }]).screen_v, 3);

  // A frame opens only with the key it was locked with, and not after a change.
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const key = await f.frameKey(raw);
  const frame = { type: 'delta', data: new Uint8Array(200).fill(7).buffer };
  assert.equal(await f.frameLocker(() => undefined)({ ...frame }), false, 'without a key nothing leaves');
  const locked = { ...frame };
  await f.frameLocker(() => key)(locked);
  const copy = (d) => ({ type: 'delta', data: d.slice(0) });
  assert.equal(await f.frameOpener(() => key)(copy(locked.data)), true);
  const changed = copy(locked.data);
  new Uint8Array(changed.data)[1] ^= 1;
  assert.equal(await f.frameOpener(() => key)(changed), false, 'the readable part cannot be changed either');

  // The key of the moment.
  const worker = read('src/features/meetings/room/frames.worker.ts');
  assert.match(worker, /if \(index === null \|\| own === null\) return false/, 'no key, no frame');
  assert.match(worker, /\['craftly-meet\/1', 'frames', from\]/, 'a key for each sender and kind');
  const keys = read('src/features/meetings/room/meetKey.ts');
  assert.match(keys, /identity\.userId !== p\.user_id\) throw/);
  assert.match(keys, /=== key\.proof|!== key\.proof/);
  assert.match(keys, /!epochSigned\(/);
  assert.match(read('src/features/meetings/room/session.ts'), /if \(!mine\.identities\.has\(key\.made_by\)\) throw/);
  const everything = fs.readdirSync('src/features/meetings', { recursive: true }).filter((n) => /\.tsx?$/.test(n)).map((n) => read(`src/features/meetings/${n}`)).join('\n');
  assert.doesNotMatch(everything, /\.channel\(/, 'no live connection of its own');
  assert.doesNotMatch(everything, /MediaRecorder/, 'nothing is recorded');

  // The database.
  const sql = read('supabase/migrations/20261225000000_meetings.sql');
  for (const table of ['meetings', 'meeting_people', 'meeting_keys', 'meeting_notes']) assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS private\\.${table} `), 'only functions read it');
  for (const name of ['set_meeting_media', 'meeting_notice']) assert.match(sql, new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${name}\\([^)]*\\) TO service_role;`));
  assert.doesNotMatch(sql, /GRANT EXECUTE [^;]* TO [^;]*\banon\b/);
  assert.match(body(sql, 'public.save_meeting'), /private\.can_start_chat\(\)/);
  for (const name of ['public.find_meeting', 'public.enter_meeting']) assert.match(body(sql, name), /in_company/, `${name}: only the company`);
  assert.match(body(sql, 'public.enter_meeting'), /NOT COALESCE\(v_me\.barred, false\)/, 'who was taken out knocks');
  assert.match(sql, /'meetings-tick'/);

  // The way to the media server.
  const fn = read('supabase/functions/meetings/index.ts');
  assert.match(fn, /asCaller\.rpc\('meeting_media'/, 'the database decides, asked as the caller');
  assert.match(fn, /const session = t\?\.kind === 'sound' \? from\?\.screen/, 'only what somebody in this meeting sends');
  assert.doesNotMatch(fn, /json\([^)]*sessionId/, 'session ids stay on the server');
  assert.doesNotMatch(read('src/features/meetings/meetings.service.ts'), /rtc\.live\.cloudflare/);
}
