// Files in chat (docs/decisions/0037): locked before they leave, and opened only whole and unchanged.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');

export async function runChatFileChecks(tempRoot) {
  const load = async (entry, name) => {
    const outfile = path.join(tempRoot, `${name}.mjs`);
    await build({ entryPoints: [path.resolve(entry)], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent' });
    return import(pathToFileURL(outfile).href);
  };
  const f = await load('src/features/chat/crypto/files.ts', 'chatFiles');
  const c = await load('src/features/chat/crypto/primitives.ts', 'chatFileCrypto');
  const m = await load('src/features/chat/chat.model.ts', 'chatFileModel');
  const PART = 1_048_576;
  const open = (bytes, key, size) => f.openFile(new Blob([bytes]).stream(), { key, size }, 'image/png');

  for (const size of [1, PART, PART + 1, 2 * PART + 77]) {
    const plain = new Uint8Array(size).map((_, i) => i * 7);
    const { key, sealed } = await f.lockFile(new Blob([plain]));
    assert.equal(sealed.size, size + 16 * Math.ceil(size / PART), 'the size asked for at upload');
    const bytes = new Uint8Array(await sealed.arrayBuffer());
    assert.deepEqual(new Uint8Array(await (await open(bytes, key, size)).arrayBuffer()), plain);
    const changed = bytes.slice();
    changed[changed.length - 1] ^= 1;
    await assert.rejects(open(changed, key, size), 'changed');
    await assert.rejects(open(bytes, (await f.lockFile(new Blob([plain]))).key, size), 'another key');
    if (size <= PART + 1) continue;
    const whole = PART + 16;
    await assert.rejects(open(bytes.slice(0, 2 * whole), key, 2 * PART), 'cut off at the border of a part');
    const swapped = bytes.slice();
    swapped.set(bytes.slice(whole, 2 * whole), 0);
    swapped.set(bytes.slice(0, whole), whole);
    await assert.rejects(open(swapped, key, size), 'parts in another order');
  }

  // The notes travel inside the signed message, and only what has the right form is read from them.
  const keys = await c.secretKeysFrom(c.randomBytes(32));
  const at = { unitKey: 'chat:x', epochId: '11111111-1111-4111-8111-111111111111', messageId: '1', senderId: 'ann' };
  const lock = await c.messageKey(c.randomBytes(32));
  const note = { id: '22222222-2222-4222-8222-222222222222', key: 'AAAA', kind: 'image', name: '../a\u202Egpj.exe', type: 'image/jpeg', size: 5, w: 3, h: 4, tiny: 'AAAA' };
  const body = await c.sealMessage(lock, keys, at, { text: '', replyTo: null, files: [note, { ...note, id: 'x' }, { ...note, kind: 'page' }, null], identity: 'i' });
  const got = await c.openMessage(lock, body, at, async () => ({ userId: 'ann', keys: c.readPublicKeys(keys.publicKeys) }));
  assert.equal(got.files.length, 1);
  assert.equal(got.files[0].name, '.._a_gpj.exe');
  assert.deepEqual(f.readNotes('x'), []);
  assert.equal(f.readNotes([{ ...note, tiny: '"><script>' }])[0].tiny, undefined);
  assert.equal(f.readNotes(Array.from({ length: 30 }, () => note)).length, 10);

  assert.equal(m.inShort('', [note]), 'Photo');
  assert.equal(m.inShort('', [note, note]), '2 photos');
  assert.equal(m.inShort('', [{ ...note, kind: 'voice', seconds: 72 }]), 'Voice message 1:12');
  assert.equal(m.inShort('Look', [note]), 'Look');

  const sql = read('supabase/migrations/20261223110000_chat_files.sql');
  assert.ok(read('supabase/schema.sql').includes(sql));
  assert.match(sql, /REVOKE ALL ON public\.chat_files FROM PUBLIC, anon, authenticated/);
  assert.match(sql, /f\.owner_id = NEW\.sender_id AND f\.sent_at IS NULL/);
  const fn = read('supabase/functions/chat-files/index.ts');
  assert.match(fn, /asCaller\.rpc\('start_chat_files'/);
  assert.match(fn, /asCaller\.rpc\('open_chat_files'/);
  assert.match(read('src/lib/userScopedCaches.ts'), /caches\.delete\('craftly-chat-files'\)/);
  // Unknown types are saved, never opened as a page of this site.
  assert.match(read('src/features/chat/files/fileStore.ts'), /: 'application\/octet-stream'/);
}
