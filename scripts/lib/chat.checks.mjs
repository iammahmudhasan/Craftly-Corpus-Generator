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
