/** How long a sign-in lasts, and the list of devices (docs/decisions/0073). Run from verify-corpus-sync; the SQL runs in scripts/local-staging/sessions.sql. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(p, 'utf8');
const AGENTS = {
  'Chrome on Android': 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36',
  'Edge on Windows': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36 Edg/140.0',
  'Safari on iPhone or iPad': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
  'Firefox on Linux': 'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
  'Chrome on Mac': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0 Safari/537.36',
  'Browser on this device': 'curl/8',
};

export async function runSessionsChecks(tempRoot) {
  // The sender itself is not needed here: nobody has a device in this check.
  const stubWebPush = {
    name: 'stub-web-push',
    setup(b) {
      b.onResolve({ filter: /^npm:web-push/ }, () => ({ path: 'web-push', namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export default {};', loader: 'js' }));
    },
  };
  const bundle = async (file, name) => {
    const outfile = path.join(tempRoot, `${name}.mjs`);
    await build({ entryPoints: [path.resolve(file)], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', plugins: [stubWebPush] });
    return import(pathToFileURL(outfile).href);
  };
  const site = await bundle('src/lib/device.ts', 'site_device');
  const server = await bundle('supabase/functions/_shared/device_name.ts', 'server_device');
  for (const [name, agent] of Object.entries(AGENTS)) assert.deepEqual([site.deviceName(agent), server.deviceName(agent)], [name, name]);

  const model = await bundle('src/features/devices/devices.model.ts', 'devices_model');
  const { dayOf } = await bundle('src/lib/days.ts', 'days');
  const now = new Date(2027, 0, 3, 0, 30);
  const at = (...a) => new Date(2027, ...a).toISOString();
  assert.equal(dayOf(at(0, 3, 0, 5), now), 'today');
  assert.equal(dayOf(at(0, 2, 23, 59), now), 'yesterday', 'by the calendar, not by 24 hours');
  assert.equal(dayOf(at(0, 1, 12), now), '1 Jan 2027');
  const row = { id: 'a', user_agent: AGENTS['Chrome on Android'], signed_in_at: at(0, 1, 12), last_seen_at: at(0, 2, 12), this_one: false, code_entered: true };
  assert.deepEqual([model.toDevice(row).name, model.toDevice(row).phone], ['Chrome on Android', true]);
  assert.equal(model.toDevice({ ...row, user_agent: null }).name, 'Browser on an unknown device');
  assert.equal(model.deviceLine(model.toDevice(row), now), 'Signed in 1 Jan 2027. Last used yesterday.');
  assert.match(model.deviceLine(model.toDevice({ ...row, code_entered: false }), now), /no code\. Nothing was opened\.$/);

  const sql = read('supabase/migrations/20270101100000_sessions_and_devices.sql');
  assert.ok(read('supabase/schema.sql').includes(sql.trim()), 'schema.sql has the migration');
  assert.match(sql, /'old-sessions-end', '17 \* \* \* \*'/);

  // "Sign out" is this device. After a new password it is every device. No button hands its event over as an answer.
  const context = read('src/context/AuthContext.tsx');
  assert.match(context, /const signOut = \(\) => leave\('local'\);/);
  assert.match(context, /updateUser\(\{ password: newPassword \}\);[\s\S]{0,200}await leave\('global'\);/);
  assert.match(read('src/App.tsx'), /useDeviceSeen\(verified && user \? user\.id : null\);/);

  // The notification reaches the member, in the bell and on the devices, and nobody else.
  const handler = await bundle('supabase/functions/prompt-push/device_notice.ts', 'device_notice');
  const [calls, asked] = [[], []];
  const admin = {
    rpc: async (name, args) => {
      calls.push([name, args]);
      return name === 'claim_new_devices' ? { data: [{ user_id: 'm1', user_agent: AGENTS['Edge on Windows'] }], error: null } : { data: 1, error: null };
    },
    from: () => {
      const chain = new Proxy({}, { get: (_, key) => (key === 'then' ? (ok) => ok({ data: [], error: null }) : (...args) => (key === 'in' && asked.push(args), chain)) });
      return chain;
    },
  };
  assert.deepEqual(await handler.handleDeviceNotice(admin, {}), { kind: 'sent', new_devices: 1, devices: 0 });
  const note = calls.find(([name]) => name === 'record_user_notifications')[1];
  assert.deepEqual([note.p_user_ids, note.p_kind, note.p_url], [['m1'], 'security', '/#account']);
  assert.match(note.p_body, /^Edge on Windows\. Was it you\?/);
  assert.ok(asked.every(([, ids]) => ids.length === 1 && ids[0] === 'm1'));
  const push = read('supabase/functions/prompt-push/index.ts');
  assert.match(push, /if \(\(action === 'device_notice' \|\| [^{]+\{\s+const secret = [^\n]+\n\s+const \{ data: valid \} = await admin\.rpc\('verify_prompt_push_dispatch_secret'/, 'only the scheduled job starts it');
}
