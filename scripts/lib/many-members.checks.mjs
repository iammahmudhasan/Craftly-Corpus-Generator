/**
 * Checks that the workspace stays usable with many members at once (docs/decisions/0026).
 * The timings themselves are checked by scripts/local-staging/workspace-load.sh. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');

export function runManyMembersChecks() {
  const sql = read('supabase/migrations/20261222170000_many_members.sql');
  // Row rules look a member's people and rooms up once per query, never once per row.
  const policies = sql.match(/ALTER POLICY[\s\S]*?;\n/g) ?? [];
  assert.equal(policies.length, 5);
  for (const policy of policies) {
    assert.doesNotMatch(policy, /leads_member\(|can_use_chat_unit\(|org_unit_keys\(/, 'no function call with a column of the row');
    assert.match(policy, /ANY \(\(SELECT private\.(led_member_ids|my_chat_unit_keys)\(\)\)/);
  }

  // Only a page that shows live data may hold a live connection: the plan allows 200 at once.
  const files = fs.readdirSync(path.resolve('src'), { recursive: true }).filter((f) => /\.tsx?$/.test(f));
  const live = files.filter((f) => /\.channel\(/.test(read(path.join('src', f)))).map((f) => f.split(path.sep).join('/')).sort();
  assert.deepEqual(live, ['features/signups/signups.live.ts', 'features/uploads/uploadDiagnostics.service.ts', 'features/workspace/chat.service.ts', 'features/workspace/feedback.service.ts']);
  // "void supabase.rpc(...)" builds a request and never sends it.
  for (const f of files) assert.doesNotMatch(read(path.join('src', f)), /void supabase\s*\.(rpc|from)\(/, f);

  const chat = read('src/features/workspace/chat.service.ts');
  assert.match(chat, /ascending: false \}\)\s*\.limit\(200\)/, 'a long room opens with its newest messages');
  assert.match(read('src/features/workspace/chat.controller.ts'), /delayRange: \(\) => \(live \? POLL_LIVE_MS : POLL_ALONE_MS\)/);
}
