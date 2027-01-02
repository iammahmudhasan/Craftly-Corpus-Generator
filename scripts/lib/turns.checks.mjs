/** What reaches other people's screens has a limit per person (docs/decisions/0080). Run from verify-corpus-sync; the SQL runs in scripts/local-staging/turns.sql. */
import assert from 'node:assert/strict';
import fs from 'node:fs';

/** The functions of a schema as they are at its end: name -> body. */
export function functionsOf(sql) {
  const found = new Map();
  for (const m of sql.matchAll(/CREATE (?:OR REPLACE )?FUNCTION ((?:public|private)\.\w+)\s*\(/gi)) {
    const body = sql.slice(m.index, m.index + 60_000).match(/\bAS\s+(\$\w*\$)([\s\S]*?)\1/i);
    if (body) found.set(m[1].toLowerCase(), body[2]);
  }
  return found;
}

/** They send without a turn of their own: what they report happens once, or they have another limit. */
const FINE = {
  'public.mark_unit_chat_seen': 'tells the writers of messages that were new until now',
  'public.give_chat_epoch_keys': 'tells people who did not have the key',
  'public.send_call_note': 'at most 3000 notes in a call, each to one device',
  'public.enter_meeting': 'tells of the start of the meeting; entering goes through tell_meeting',
};
/** Called by other functions only; the turn is taken there. */
const HELPERS = ['private.tell_person', 'private.tell_people', 'private.tell_room'];

export function runTurnsChecks() {
  const schema = fs.readFileSync('supabase/schema.sql', 'utf8');
  assert.ok(schema.includes(fs.readFileSync('supabase/migrations/20270103090000_turns_per_person.sql', 'utf8').trim()), 'schema.sql holds the migration');
  const functions = functionsOf(schema);
  const turn = (name) => /private\.(take_turn|hosted_meeting)\(/.test(functions.get(name));

  // A function a browser may call and that sends by itself takes a turn, or is on the list above with its reason.
  const open = new Set([...schema.matchAll(/GRANT EXECUTE ON FUNCTION (public\.\w+)\s*\([^)]*\)\s+TO [^;]*\bauthenticated\b/gi)].map((m) => m[1].toLowerCase()));
  const sends = [...functions].filter(([, body]) => /realtime\.send\(|private\.tell_(person|people|room)\(/.test(body)).map(([name]) => name);
  assert.ok(sends.length > 10);
  for (const name of sends.filter((n) => open.has(n))) {
    if (name === 'public.put_meeting_key') continue; // the table it writes takes the turn
    assert.ok(turn(name) || FINE[name], `${name} sends to other people without a limit: take a turn (private.take_turn)`);
  }
  for (const name of Object.keys(FINE)) assert.ok(sends.includes(name) && !turn(name), `${name} need not be on the list`);
  for (const name of ['private.nudge_call', 'private.tell_meeting', ...HELPERS]) assert.ok(functions.has(name), name);
  assert.ok(turn('private.nudge_call') && turn('private.tell_meeting'));

  // Tables whose changes are told by a trigger.
  for (const [table, when] of [['public.unit_chat_messages', 'BEFORE INSERT'], ['public.unit_chat_messages', 'BEFORE UPDATE'], ['public.chat_marks', 'AFTER INSERT OR UPDATE'], ['private.meeting_keys', 'AFTER INSERT OR UPDATE']])
    assert.match(schema, new RegExp(`${when} ON ${table.replace('.', '\\.')}\\s+FOR EACH (?:ROW|STATEMENT) EXECUTE FUNCTION private\\.needs_turn\\(`), table);
}
