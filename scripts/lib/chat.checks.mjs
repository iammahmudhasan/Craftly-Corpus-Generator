// Chat (docs/decisions/0035): rooms, private chats and groups, and who can open them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');

export async function runChatChecks(tempRoot) {
  const load = async (entry, name) => {
    const outfile = path.join(tempRoot, `${name}.mjs`);
    await build({ entryPoints: [path.resolve(entry)], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent' });
    return import(pathToFileURL(outfile).href);
  };
  const m = await load('src/features/chat/chat.model.ts', 'chatModel');
  await runEncryptionChecks(await load('src/features/chat/crypto/primitives.ts', 'chatCrypto'), m);
  const nav = await load('src/lib/workspaceNav.ts', 'chatNav');

  // The open chat is part of the address.
  const key = 'chat:0b0d1a5e-0000-4000-8000-000000000001';
  assert.equal(m.chatKeyFromHash(m.chatHash(key)), key);
  assert.equal(m.chatKeyFromHash('#chat'), null);
  assert.equal(m.chatKeyFromHash('#chat/%'), null, 'a broken address opens nothing');
  assert.equal(nav.resolveWorkspaceSectionFromHash(`#chat/${key}`), 'chat');

  // The list: rooms are named by the website, and an unknown room is left out.
  const row = (over) => ({ key, kind: 'direct', unread: 0, name: 'Rafi Writer', title: 'Writer', avatar_url: null, other_id: 'w', gone: false, admin: false, people: null, at: null, last: null, ...over });
  const units = [{ unitKey: 'org:ceo:male', label: 'CEO', title: '', subtitle: 'The CEO and the chiefs.', commanderName: '', members: [], memberCount: 5 }];
  const entries = m.toChatEntries([row({}), row({ key: 'org:ceo:male', kind: 'room', name: null }), row({ key: 'org:board', kind: 'room', name: null })], units);
  assert.deepEqual(entries.map((e) => [e.name, e.people]), [['Rafi Writer', 2], ['CEO and chiefs', 5]]);

  const last = (over) => ({ body: 'Hello', sender_id: 'w', sender_name: 'Rafi Writer', event: false, deleted: false, ...over });
  assert.equal(m.lastLine(row({ last: last({}) }), 'me'), 'Hello');
  assert.equal(m.lastLine(row({ last: last({ sender_id: 'me' }) }), 'me'), 'You: Hello');
  assert.equal(m.lastLine(row({ kind: 'group', last: last({}) }), 'me'), 'Rafi: Hello');
  assert.equal(m.lastLine(row({ kind: 'group', last: last({ event: true, body: 'left' }) }), 'me'), 'Rafi Writer left');
  assert.equal(m.lastLine(row({ last: last({ deleted: true, body: 'secret' }) }), 'me'), 'Deleted message');

  // Days and runs of one person.
  const now = new Date(2026, 11, 23, 12);
  const at = (day, hour) => new Date(2026, 11, day, hour).toISOString();
  const msg = (id, sender_id, created_at, over = {}) => ({ id, sender_id, created_at, body: 'x', ...over });
  assert.equal(m.dayLabel(at(23, 1), now), 'Today');
  assert.equal(m.dayLabel(at(22, 23), now), 'Yesterday');
  const items = m.threadItems([msg('1', 'a', at(22, 9)), msg('2', 'a', at(22, 10)), msg('3', 'a', at(23, 9)), msg('4', 'b', at(23, 10), { is_event: true }), msg('5', 'a', at(23, 11))], now);
  assert.deepEqual(items.map((i) => (i.type === 'message' ? `${i.id}${i.first ? '*' : ''}` : i.type)), ['day', '1*', '2', 'day', '3*', 'event', '5*']);

  // Who saw a later message has seen the earlier ones.
  assert.deepEqual(m.seenByMessage([{ id: '1' }, { id: '2' }, { id: '3' }], { 2: 2, 3: 0 }), { 1: 2, 2: 2, 3: 0 });
  // Newest rows replace the shown ones; earlier ones stay, deleted ones go.
  assert.deepEqual(m.mergeLatest([msg('0', 'a', at(20, 1)), msg('1', 'a', at(22, 1)), msg('2', 'a', at(22, 2))], [msg('1', 'a', at(22, 1)), msg('3', 'a', at(22, 3))]).map((x) => x.id), ['0', '1', '3']);

  // Only web addresses become links.
  assert.deepEqual(m.textParts('See https://a.example/x. javascript:alert(1)').filter((p) => p.href).map((p) => p.href), ['https://a.example/x']);
  assert.doesNotMatch(read('src/features/chat/components/MessageBubble.tsx'), /dangerouslySetInnerHTML/);

  // The database: only the people of a chat, whatever their position.
  const sql = read('supabase/migrations/20261223080000_private_chats.sql');
  assert.ok(read('supabase/schema.sql').includes(sql), 'schema.sql has the migration');
  const fn = (name) => {
    const start = sql.indexOf(`FUNCTION ${name}(`);
    assert.ok(start >= 0, name);
    return sql.slice(start, sql.indexOf('$$;', start));
  };
  assert.doesNotMatch(fn('private.can_use_chat_unit') + fn('private.my_chat_unit_keys'), /is_current_user_(ceo|admin)/, 'no right opens a private chat');
  assert.match(fn('private.can_start_chat'), /'aal2'[\s\S]*conduct_signed[\s\S]*'chairman', 'vice_chairman', 'director', 'ceo', 'chief', 'head'\)/);
  for (const name of ['public.start_direct_chat', 'public.create_chat_group', 'public.chat_find_people']) assert.match(fn(name), /private\.can_start_chat\(\)/, name);
  for (const name of ['public.add_chat_people', 'public.remove_chat_person', 'public.set_chat_admin', 'public.rename_chat_group']) assert.match(fn(name), /private\.chat_group_change\(p_chat_id\)/, name);
  assert.match(sql, /unit_key NOT LIKE 'chat:%' AND \(SELECT private\.is_current_user_ceo\(\)\)/, 'a CEO deletes in rooms only');
  assert.match(sql, /REVOKE INSERT, UPDATE ON public\.unit_chat_messages FROM authenticated/);
  assert.doesNotMatch(sql.match(/GRANT INSERT \(([^)]*)\)/)[1], /is_event|deleted_at|created_at/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.claim_chat_notices\(\) FROM PUBLIC, anon, authenticated/);

  // A push of a chat is not copied into the inbox, and stays quiet while the workspace is in front.
  assert.doesNotMatch(read('supabase/functions/prompt-push/chat_notice.ts'), /recordInbox/);
  assert.match(read('public/prompt-sw.js'), /startsWith\('\/#chat\/'\) && clients\.some\(\(client\) => client\.focused\)/);
}

/** End-to-end encryption (docs/decisions/0036). */
async function runEncryptionChecks(c, m) {
  const person = async (id) => {
    const seed = c.randomBytes(32);
    const keys = await c.secretKeysFrom(seed);
    return { id, userId: `user-${id}`, seed, keys, open: c.readPublicKeys(keys.publicKeys) };
  };
  const [ann, bob, eve] = await Promise.all(['ann', 'bob', 'eve'].map(person));
  const unit = 'chat:0b0d1a5e-0000-4000-8000-000000000001';
  const epoch = '11111111-1111-4111-8111-111111111111';
  assert.equal(ann.keys.publicKeys.length, 4268, 'the length the database asks for');
  assert.equal((await c.secretKeysFrom(ann.seed)).publicKeys, ann.keys.publicKeys, 'the seed is all a backup needs');

  // The key of a conversation: only for whom it was locked, in that conversation, and signed by its maker.
  const key = c.randomBytes(32);
  const sealed = await c.sealEpochKey(key, bob.open, unit, epoch, bob.id);
  assert.equal(sealed.length, 1576);
  assert.deepEqual(await c.openEpochKey(sealed, bob.keys, unit, epoch, bob.id), key);
  await assert.rejects(c.openEpochKey(sealed, eve.keys, unit, epoch, bob.id), 'another person cannot open it');
  await assert.rejects(c.openEpochKey(sealed, bob.keys, 'org:board', epoch, bob.id), 'nor can it be moved to another chat');
  const proof = await c.epochProof(key, unit, epoch);
  const signature = c.signEpoch(ann.keys, unit, epoch, proof);
  assert.equal(signature.length, 4500);
  assert.equal(proof.length, 44);
  assert.ok(c.epochSigned(ann.open, unit, epoch, proof, signature));
  assert.ok(!c.epochSigned(eve.open, unit, epoch, proof, signature));
  assert.ok(!c.epochSigned(ann.open, unit, epoch, await c.epochProof(c.randomBytes(32), unit, epoch), signature), 'a swapped key is noticed');
  // Each of the two signatures counts: ML-DSA-65 is the first 3309 bytes, Ed25519 the last 64.
  for (const at of [100, 3309 + 10]) {
    const bytes = c.fromBase64(signature);
    bytes[at] ^= 1;
    assert.ok(!c.epochSigned(ann.open, unit, epoch, proof, c.toBase64(bytes)), `byte ${at}`);
  }

  // A message.
  const mk = await c.messageKey(key);
  const at = { unitKey: unit, epochId: epoch, messageId: 'm1', senderId: ann.userId };
  const keysOf = async (id) => [ann, bob, eve].filter((p) => p.id === id).map((p) => ({ userId: p.userId, keys: p.open }))[0] ?? null;
  const body = await c.sealMessage(mk, ann.keys, at, { text: 'গোপন budget', replyTo: 'm0', identity: 'ann' });
  assert.match(body, /^e1\.[0-9a-f-]{36}\.[A-Za-z0-9+/]{40,}={0,2}$/);
  assert.ok(!body.includes('budget') && c.isLocked(body) && c.epochOf(body) === epoch);
  assert.deepEqual(await c.openMessage(mk, body, at, keysOf), { text: 'গোপন budget', replyTo: 'm0', identity: 'ann' });
  assert.notEqual(await c.sealMessage(mk, ann.keys, at, { text: 'x', replyTo: null, identity: 'ann' }), await c.sealMessage(mk, ann.keys, at, { text: 'x', replyTo: null, identity: 'ann' }), 'the same text looks different each time');
  const lengthOf = async (text) => (await c.sealMessage(mk, ann.keys, at, { text, replyTo: null, identity: 'ann' })).length;
  assert.equal(await lengthOf('no'), await lengthOf('yes'), 'the length does not tell a short answer');
  assert.ok((await lengthOf('ক্ষ'.repeat(1333))) < 40_000, 'the longest message fits the database');
  await assert.rejects(c.openMessage(mk, body, { ...at, messageId: 'm2' }, keysOf), 'not under another id');
  await assert.rejects(c.openMessage(mk, body, { ...at, senderId: bob.userId }, keysOf), 'not in another name');
  await assert.rejects(c.openMessage(await c.messageKey(c.randomBytes(32)), body, at, keysOf), 'not without the key');
  const forged = await c.sealMessage(mk, eve.keys, at, { text: 'I am Ann', replyTo: null, identity: 'ann' });
  await assert.rejects(c.openMessage(mk, forged, at, keysOf), /Not from this person/);
  const asEve = await c.sealMessage(mk, eve.keys, at, { text: 'I am Ann', replyTo: null, identity: 'eve' });
  await assert.rejects(c.openMessage(mk, asEve, at, keysOf), /Not from this person/);

  // The recovery code.
  const code = c.newRecoveryCode();
  assert.ok(c.isWholeCode(code) && c.readCode(` ${c.showCode(code).toLowerCase()} `) === code);
  assert.equal(c.readCode('oil'), '011');
  const backup = await c.sealBackup(ann.seed, code, 'ann');
  assert.deepEqual(await c.openBackup(backup, code, 'ann'), ann.seed);
  await assert.rejects(c.openBackup(backup, c.newRecoveryCode(), 'ann'));
  assert.deepEqual(await c.securityNumber(ann.keys.publicKeys, bob.keys.publicKeys), await c.securityNumber(bob.keys.publicKeys, ann.keys.publicKeys), 'the same number on both sides');
  assert.equal((await c.securityNumber(ann.keys.publicKeys, bob.keys.publicKeys)).join('').length, 60);

  // What the page shows: text, a quote from the answered message, and where the lock begins.
  const row = (id, over = {}) => ({ id, unit_key: unit, sender_id: 'a', created_at: `2026-12-23T0${id}:00:00Z`, body: `e1.${epoch}.x`, reply_to_id: null, reply_preview: null, ...over });
  const texts = { 2: { state: 'open', text: 'Second', replyTo: null }, 3: { state: 'open', text: 'Third', replyTo: '2' }, 4: { state: 'waiting' }, 5: { state: 'open', text: 'Fifth', replyTo: '0' } };
  const shown = m.toShown([row('1', { body: 'Old line' }), row('2'), row('3'), row('4'), row('5'), row('6')], (r) => texts[r.id] ?? null);
  assert.deepEqual(shown.map((x) => [x.body, x.reply_preview, x.state ?? null]), [['Old line', null, null], ['Second', null, null], ['Third', 'Second', null], ['', null, 'waiting'], ['Fifth', 'Earlier message', null], ['', null, 'opening']]);
  assert.deepEqual(m.threadItems(shown).filter((i) => i.type !== 'day').map((i) => i.type), ['message', 'locked', 'message', 'message', 'message', 'message', 'message']);

  // The database takes no readable text, and gives none away.
  const sql = read('supabase/migrations/20261223090000_encrypted_chat.sql');
  const closing = read('supabase/migrations/20261223100000_only_locked_messages.sql');
  const schema = read('supabase/schema.sql');
  assert.ok(schema.includes(sql) && schema.includes(closing), 'schema.sql has both migrations');
  assert.match(closing, /WHEN \(NOT NEW\.is_event AND NEW\.body NOT LIKE 'e1\.%'\)/);
  assert.match(sql, /REVOKE ALL ON public\.chat_identities, public\.chat_key_backups, public\.chat_epochs, public\.chat_epoch_keys FROM PUBLIC, anon, authenticated/);
  assert.match(sql.slice(sql.indexOf('FUNCTION public.claim_chat_notices')), /'body', 'New message'/);
  assert.doesNotMatch(sql, /is_current_user_(ceo|admin)/, 'no right opens a chat');
  // The code of the page comes from this site only.
  assert.match(read('vercel.json'), /script-src 'self' https:\/\/challenges\.cloudflare\.com;/);
  const { dependencies } = JSON.parse(read('package.json'));
  for (const name of ['@noble/post-quantum', '@noble/curves']) assert.match(dependencies[name], /^\d/, `${name} is pinned`);
}
