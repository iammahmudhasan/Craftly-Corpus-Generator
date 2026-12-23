// Calls (docs/decisions/0038): every frame is locked, and the server only learns who is in a call.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');

export async function runCallChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'callFrames.mjs');
  await build({ entryPoints: [path.resolve('src/lib/frames.ts')], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent' });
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
  assert.match(read('src/lib/frameStreams.ts'), /export const canCall = [^\n]*scriptTransform\(\)\) \|\| oldStreams\(\)/);
  assert.equal(peer.match(/addTransceiver\(/g).length, 2, 'a screen has no way of its own past the lock');
  const media = read('src/features/chat/calls/callMedia.ts');
  assert.match(media, /openScreen\(false\)[^]*await swap\('video', stream\.getVideoTracks\(\)\[0\]\)/, 'the screen takes the place of the camera');
  assert.match(media, /now\.screen \? stopScreen\(\) : setCamera\(false\)/, "the browser's own stop button");
  assert.doesNotMatch(read('src/lib/screen.ts'), /userAgent/, 'the browser is asked, not its name');
  const session = read('src/features/chat/calls/callSession.ts');
  const route = read('src/features/chat/calls/route.ts');
  assert.ok(route.includes("'Speakerphone'") && route.includes("'Headset earpiece'"), 'a voice call starts at the ear by these names of Chrome');
  assert.match(session, /openFor\(video \? 'speaker' : 'quiet'\)/);
  assert.match(read('src/features/chat/calls/callMedia.ts'), /await lockNote\(view\.unit_key, id, JSON\.stringify\(\[view\.id, DEVICE, to, signal\]\)\)/);
  assert.match(session, /id !== state\.id \|\| from !== note\.from_device \|\| to !== DEVICE\) continue/);
  assert.match(session, /note\.id < \(run\?\.told/, 'an old "camera off" does not hide a screen');
  assert.match(media, /telling = telling\.then/);

  const sql = read('supabase/migrations/20261223120000_chat_calls.sql');
  assert.ok(read('supabase/schema.sql').includes(sql));
  assert.match(sql, /REVOKE ALL ON private\.calls, private\.call_people, private\.call_signals FROM PUBLIC, anon, authenticated/);
  assert.match(sql, /realtime\.topic\(\)\) = 'calls:' \|\| \(SELECT auth\.uid\(\)\)::TEXT/);
  assert.match(sql, /body LIKE 'e1\.%'/);
  for (const name of ['start_call', 'join_call', 'call_state', 'my_calls']) {
    const body = sql.slice(sql.indexOf(`FUNCTION public.${name}(`)).split('$$;')[0];
    assert.match(body, /private\.can_use_chat_unit/, name);
  }
  // Answering joins first; the microphone comes when it is allowed.
  assert.match(session, /else void addMicrophone\(\)[^]*const view = await open\(\)/);
  const ringing = read('supabase/migrations/20261223130000_call_ringing.sql');
  assert.ok(read('supabase/schema.sql').includes(ringing));
  assert.match(ringing, /GRANT EXECUTE ON FUNCTION public\.call_rang\(UUID\) TO service_role/);
  assert.doesNotMatch(ringing.slice(ringing.indexOf('FUNCTION private.call_view'), ringing.indexOf('FUNCTION private.mark_rang')), /ring_token/, 'the token goes to the phone only');

  const modelFile = path.join(tempRoot, 'callModel.mjs');
  await build({ entryPoints: [path.resolve('src/features/chat/chat.model.ts')], bundle: true, platform: 'node', format: 'esm', outfile: modelFile, logLevel: 'silent' });
  const { callOf, callText } = await import(pathToFileURL(modelFile).href);
  assert.deepEqual(callOf('made a voice call, 7 s'), { video: false, length: '7 s' });
  assert.deepEqual(callOf('made a video call, no answer'), { video: true, length: null });
  assert.equal(callOf('added Rafi'), null);
  assert.equal(callText({ video: true, length: null }, false), 'Missed video call');
  assert.equal(callText({ video: false, length: '4 min' }, false), 'Voice call, 4 min');

  assert.match(read('vercel.json'), /camera=\(self\), microphone=\(self\)/);
}
