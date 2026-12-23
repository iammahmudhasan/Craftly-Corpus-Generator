// Groups with reactions, polls, pins and the group for everybody (docs/decisions/0040).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');

export async function runChatGroupChecks(tempRoot) {
  const load = async (entry, name) => {
    const outfile = path.join(tempRoot, `${name}.mjs`);
    await build({ entryPoints: [path.resolve(entry)], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent' });
    return import(pathToFileURL(outfile).href);
  };
  const x = await load('src/features/chat/crypto/extra.ts', 'groupExtra');
  const m = await load('src/features/chat/chat.model.ts', 'groupModel');
  const t = await load('src/features/chat/chat.text.ts', 'groupText');
  const c = await load('src/features/chat/crypto/primitives.ts', 'groupCrypto');
  const ann = '0b0d1a5e-0000-4000-8000-00000000000a';

  // Rows are opened before they are shown, from what the device keeps (docs/decisions/0036).
  const o = await load('src/features/chat/outbox.model.ts', 'groupOutbox');
  assert.ok(o.isLost(new TypeError('Failed to fetch')) && o.isLost({ message: 'network timeout' }) && o.isLost({ code: '57014' }));
  assert.ok(!o.isLost({ code: 'CH001', message: 'network' }) && !o.isLost({ code: '42501' }) && !o.isLost(new Error('You are not in this chat')));
  const msg = (id, at) => ({ id, created_at: at });
  const ids = (rows) => rows.map((r) => r.id).join('');
  assert.equal(ids(m.mergeLatest([msg('a', '1'), msg('b', '2'), msg('d', '4')], [msg('b', '2'), msg('c', '3')], new Set(['d']))), 'abcd', 'a live one is newer than a late answer');
  assert.equal(ids(m.mergeLatest([msg('d', '4')], [msg('c', '3')])), 'c', 'one the server does not have is gone');
  const thread = read('src/features/chat/chatThread.controller.ts');
  assert.match(thread, /const open = openFirst\(rows\)/);
  assert.match(read('src/features/chat/crypto/keyring.ts'), /await heldKeys\(self\(\), row\.unit_key\)\)\.get\(epochId\) \?\? /);

  // What comes from another page is taken only in the right form.
  assert.equal(x.readExtra({ poll: { options: ['one'] }, mentions: [{ id: 'x', name: 'A' }], forwarded: 'yes' }), null);
  assert.deepEqual(x.readExtra({ poll: { options: ['a', 'b', 5, ''], many: 1 } }), { poll: { options: ['a', 'b'], many: false } });
  // Cards from somebody else's page: only what is well formed, and a link only when it is https.
  const sadia = { id: '7d0f3c1e-3b1a-4c55-9a53-0d7f3f1d2a11', name: 'Sadia', title: 'Engineer' };
  assert.equal(x.readExtra({ place: { lat: 91, lng: 0 }, event: { at: 'soon' }, contacts: [null, { id: '1', name: 'A' }], item: { name: ' ' } }), null);
  assert.deepEqual(x.readExtra({ place: { lat: 23.7, lng: 90.4, accuracy: 18, more: 1 } }), { place: { lat: 23.7, lng: 90.4, accuracy: 18 } });
  assert.deepEqual(x.readExtra({ contacts: [{ ...sadia, avatar: 'x' }] }), { contacts: [sadia] });
  assert.equal(x.readExtra({ item: { name: 'Review', link: 'javascript:alert(1)' } }).item.link, '');
  assert.deepEqual(x.readExtra({ event: { at: '2026-12-24T10:00:00Z', place: 'Office' } }), { event: { at: '2026-12-24T10:00:00.000Z', place: 'Office' } });
  assert.equal(x.choicesOf({ event: { at: '' } }).options.length, 3);
  // A mark belongs to one message and one kind, and a typed text is never a mark.
  const vote = x.writeMark('m1', { kind: 'vote', choices: [1, 1, 0] });
  assert.deepEqual(x.readMark(vote, 'm1', 'vote'), { kind: 'vote', choices: [1, 0] });
  assert.equal(x.readMark(vote, 'm2', 'vote'), null, 'not moved to another message');
  assert.equal(x.readMark(vote, 'm1', 'edit'), null);
  assert.equal(x.readMark(vote.slice(1), 'm1', 'vote'), null);

  // The added part of a message is signed, and a page from before it still reads the text.
  const seed = c.randomBytes(32);
  const keys = await c.secretKeysFrom(seed);
  const at = { unitKey: 'chat:1', epochId: '11111111-1111-4111-8111-111111111111', messageId: 'm', senderId: ann };
  const key = await c.messageKey(c.randomBytes(32));
  const who = async () => ({ userId: ann, keys: c.readPublicKeys(keys.publicKeys) });
  const poll = { options: ['Sunday', 'Monday'], many: false };
  const opened = await c.openMessage(key, await c.sealMessage(key, keys, at, { text: 'When?', replyTo: null, identity: 'i', extra: { poll } }), at, who);
  assert.deepEqual(opened, { text: 'When?', replyTo: null, identity: 'i', extra: { poll } });

  // Marks on messages: only the writer changes a text, a poll takes one answer, strange answers are dropped.
  const body = 'e1.x';
  const open = { a: { text: 'First' }, b: { text: 'When?', extra: { poll } }, c: { text: vote } };
  const mark = (note, message_id, user_id, kind) => ({ note_id: note, message_id, user_id, kind, unit_key: 'u', body, message_at: '', updated_at: '' });
  const notes = {
    1: x.writeMark('a', { kind: 'edit', text: 'Changed' }), 2: x.writeMark('a', { kind: 'edit', text: 'Forged' }), 3: x.writeMark('a', { kind: 'react', emoji: '👍' }),
    4: x.writeMark('a', { kind: 'react', emoji: '👍' }), 5: x.writeMark('b', { kind: 'vote', choices: [1, 0] }), 6: x.writeMark('b', { kind: 'vote', choices: [7] }),
  };
  const row = (id) => ({ id, unit_key: 'u', sender_id: 'ann', created_at: '2026-12-24T00:00:00Z', body, reply_to_id: null, reply_preview: null });
  const shown = m.toShown([row('a'), row('b'), row('c')], (r) => ({ state: 'open', replyTo: null, ...(open[r.id] ?? { text: notes[r.id] }) }),
    [mark('1', 'a', 'ann', 'edit'), mark('2', 'a', 'eve', 'edit'), mark('3', 'a', 'bob', 'react'), mark('4', 'a', 'eve', 'react'), mark('5', 'b', 'bob', 'vote'), mark('6', 'b', 'eve', 'vote')]);
  assert.equal(shown[0].body, 'Changed');
  assert.ok(shown[0].edited);
  assert.deepEqual(shown[0].reactions, [{ emoji: '👍', by: ['bob', 'eve'] }]);
  assert.deepEqual(shown[1].votes, [{ by: 'bob', choices: [1] }, { by: 'eve', choices: [] }]);
  assert.equal(shown[2].state, 'refused', 'a mark shown as a message is refused');

  // Styles, names and links.
  assert.deepEqual(t.richParts('*Now* 2*3*4 @Ann Lee https://a.example/*x*', [{ id: ann, name: 'Ann Lee' }]), [
    { text: 'Now', style: 'bold' }, { text: ' 2*3*4 ' }, { text: '@Ann Lee', mention: ann }, { text: ' ' }, { text: 'https://a.example/*x*', href: 'https://a.example/*x*' },
  ]);
  assert.equal(t.callingAt('Thanks @na', 10), 'na');
  assert.equal(t.callingAt('mail a@b', 8), null);

  // The database: everything new is closed, asks who is calling, and takes locked text only.
  const sql = read('supabase/migrations/20261224000000_chat_groups.sql');
  assert.ok(read('supabase/schema.sql').includes(sql), 'schema.sql has the migration');
  assert.match(sql, /REVOKE ALL ON public\.chat_about, public\.chat_marks, public\.chat_pins, public\.chat_own, public\.chat_prefs FROM PUBLIC, anon, authenticated/);
  assert.equal(sql.match(/body LIKE 'e1\.%'/g).length, 2, 'marks, pictures and descriptions are locked');
  const fn = (name) => sql.slice(sql.indexOf(`FUNCTION public.${name}(`), sql.indexOf('$$;', sql.indexOf(`FUNCTION public.${name}(`)));
  for (const name of ['set_chat_mark', 'pin_chat_message', 'chat_message_info']) assert.match(fn(name), /private\.my_chat_message\(p_message\)/, name);
  for (const name of ['chat_about', 'chat_marks_since', 'set_chat_own', 'set_chat_prefs', 'unit_chat_state', 'chat_typing']) assert.match(fn(name), /private\.can_use_chat_unit\(/, name);
  assert.match(fn('set_chat_option'), /private\.chat_group_change\(p_chat_id\)/);
  assert.match(fn('chat_invite'), /private\.chat_group_change\(p_chat_id\)/);
  assert.match(fn('remove_chat_person'), /SET invite = NULL/, 'a removed person does not come back with an old link');
  assert.doesNotMatch(sql, /is_current_user_(ceo|admin)/, 'no right opens a chat');
}
