// Calls (docs/decisions/0038): every frame is locked, and the server only learns who is in a call.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');

export async function runCallChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'callFrames.mjs');
  await build({ entryPoints: [path.resolve('src/features/chat/calls/frames.ts')], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent' });
  const f = await import(pathToFileURL(outfile).href);

  const key = await f.frameKey(crypto.getRandomValues(new Uint8Array(32)));
  const other = await f.frameKey(crypto.getRandomValues(new Uint8Array(32)));
  const lock = f.frameLocker(() => key);
  const open = f.frameOpener(() => key);
  const plain = new Uint8Array(400).map((_, i) => i);
  const nonces = new Set();
  for (const [type, clear] of [['key', 10], ['delta', 3], [undefined, 1]]) {
    const frame = { data: plain.slice().buffer, type };
    assert.equal(await lock(frame), true);
    const sent = new Uint8Array(frame.data);
    assert.equal(sent.length, 400 + 28);
    assert.deepEqual(sent.slice(0, clear), plain.slice(0, clear));
    assert.notDeepEqual(sent.slice(clear, clear + 16), plain.slice(clear, clear + 16));
    nonces.add(sent.slice(-12).join());
    for (const at of [0, 50, sent.length - 1]) {
      const changed = sent.slice();
      changed[at] ^= 1;
      assert.equal(await open({ data: changed.buffer, type }), false, `byte ${at} changed`);
    }
    assert.equal(await f.frameOpener(() => other)({ data: sent.slice().buffer, type }), false, 'another key');
    assert.equal(await open(frame), true);
    assert.deepEqual(new Uint8Array(frame.data), plain);
  }
  assert.equal(nonces.size, 3, 'a nonce is used once');
  assert.equal(await f.frameLocker(() => undefined)({ data: plain.buffer }), false, 'nothing leaves without a key');
  assert.equal(await open({ data: plain.buffer }), false, 'an open frame is not played');

  const peer = read('src/features/chat/calls/peer.ts');
  assert.match(peer, /attach\(audio\.sender[^]*attach\(video\.sender[^]*this\.open\(audio\.receiver\)[^]*this\.open\(video\.receiver\)/, 'both directions, before the first frame');
  assert.match(peer, /export const canCall = [^\n]*scriptTransform\(\)\) \|\| oldStreams\(\)/);
  const session = read('src/features/chat/calls/callSession.ts');
  assert.match(session, /await lockNote\(view\.unit_key, id, JSON\.stringify\(\[view\.id, DEVICE, to, signal\]\)\)/);
  assert.match(session, /id === state\.id && from === note\.from_device && to === DEVICE/);

  const sql = read('supabase/migrations/20261223120000_chat_calls.sql');
  assert.ok(read('supabase/schema.sql').includes(sql));
  assert.match(sql, /REVOKE ALL ON private\.calls, private\.call_people, private\.call_signals FROM PUBLIC, anon, authenticated/);
  assert.match(sql, /realtime\.topic\(\)\) = 'calls:' \|\| \(SELECT auth\.uid\(\)\)::TEXT/);
  assert.match(sql, /body LIKE 'e1\.%'/);
  for (const name of ['start_call', 'join_call', 'call_state', 'my_calls']) {
    const body = sql.slice(sql.indexOf(`FUNCTION public.${name}(`)).split('$$;')[0];
    assert.match(body, /private\.can_use_chat_unit/, name);
  }
  assert.match(read('vercel.json'), /camera=\(self\), microphone=\(self\)/);
}
