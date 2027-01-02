/** What a browser may write by itself (docs/decisions/0077). Run from verify-corpus-sync; the SQL runs in scripts/local-staging/page-writes.sql and outsider.sql. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (p) => fs.readFileSync(p, 'utf8');
const WRITE = /\.(insert|update|upsert|delete)\(/;

/** Every direct write of the website: table, kind and, for an update written out in place, its columns. */
function pageWrites() {
  const found = [];
  const files = fs.readdirSync('src', { recursive: true }).filter((f) => /\.tsx?$/.test(f));
  for (const file of files) {
    const text = read(path.join('src', file));
    for (const match of text.matchAll(/\.from\(\s*'([a-z_]+)'\s*\)/g)) {
      const rest = text.slice(match.index + match[0].length, match.index + 700).split(/;|\.from\(/)[0];
      const kind = rest.match(WRITE)?.[1];
      if (!kind) continue;
      const fields = rest.match(/\.update\(\{([^}]*)\}/)?.[1];
      found.push({ file, table: match[1], kind, columns: fields ? [...fields.matchAll(/^\s*([a-z_]+)[:,]|\{?\s*([a-z_]+):/gm)].map((m) => m[1] ?? m[2]) : null });
    }
  }
  return found;
}

export async function runPageWritesChecks() {
  const sql = read('supabase/migrations/20270102090000_only_what_the_page_writes.sql');
  assert.ok(read('supabase/schema.sql').includes(sql.trim()), 'schema.sql holds the migration');

  // The list the database is held to (page-writes.sql) is the list of what the website does.
  const known = Object.fromEntries(
    read('scripts/local-staging/page-writes.sql').match(/v_known TEXT := '([^']+)'/)[1].split('\n').map((line) => line.split(/: (.*)/s).slice(0, 2))
  );
  const writes = pageWrites();
  assert.ok(writes.length >= 12, `the website writes ${writes.length} times`);
  for (const { file, table, kind, columns } of writes) {
    for (const need of kind === 'upsert' ? ['INSERT', 'UPDATE'] : [kind.toUpperCase()]) assert.ok(known[table]?.includes(need), `${file} needs ${need} on ${table}`);
    if (table === 'corpus_uploads') for (const column of columns) assert.match(known.corpus_uploads, new RegExp(`[(, ]${column}[,)]`), `${file} writes ${column}`);
  }
  assert.ok(!('cli_api_keys' in known) && !writes.some((w) => w.table === 'cli_api_keys'), 'API keys are written by the server only');

  // The server calls a notification address only when the database would have taken it.
  const push = read('supabase/functions/prompt-push/push.ts');
  const inCode = push.match(/const PUSH_SERVICE = \/(.+)\/;/)[1].replaceAll('\\/', '/').replace('\\S*$', '');
  const inSql = sql.match(/p_endpoint ~ '(.+)'\n/)[1].replace('[^[:space:]]*$', '');
  assert.equal(inCode, inSql, 'one list of push services');
  const known_service = new RegExp(push.match(/const PUSH_SERVICE = \/(.+)\/;/)[1]);
  assert.ok(known_service.test('https://fcm.googleapis.com/fcm/send/a') && !known_service.test('https://example.org/fcm.googleapis.com/'));
  assert.ok(push.indexOf('if (!isPushService(sub.endpoint))') < push.indexOf('webpush.generateRequestDetails('), 'asked before anything is sent');
  assert.match(push, /redirect: 'manual'/, 'and it does not follow a redirect elsewhere');

  // The server and the database agree on who runs the workspace.
  const titles = (text) => [...text.matchAll(/'(ceo|chief executive officer|interim ceo|chairman)'/g)].map((m) => m[1]).sort();
  const caller = read('supabase/functions/corpus-upload/caller_auth.ts');
  const rule = read('supabase/schema.sql').split('FUNCTION private.is_current_user_admin()').pop().split('$$;')[0];
  assert.deepEqual(titles(caller.slice(0, caller.indexOf('};'))), titles(rule));

  // New bytes under an old name lose the check of the old ones, and a broken address is not a fault.
  const api = read('supabase/functions/corpus-api/index.ts');
  const forget = api.indexOf("from('corpus_upload_screens').delete().eq('upload_id', targetRow.id)");
  assert.ok(forget > api.indexOf('const restorePrevious') && forget < api.indexOf("event_type: 'quality_archive_replaced'"));
  const decode = new Function(`return ${api.match(/function decodePathPart[\s\S]*?\n\}/)[0].replace(/: string/g, '')}`)();
  assert.equal(decode('%zz'), '');
  assert.equal(decode('%31%32'), '12');

  const ci = read('.github/workflows/ci.yml');
  for (const file of ['page-writes', 'outsider']) assert.ok(ci.includes(`scripts/local-staging/${file}.sql`), file);
  console.log('PASS: A browser writes only what its page writes (ADR 0077)');
}
