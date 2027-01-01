/** The pages before the workspace, and the shared computer (docs/decisions/0075). Run from verify-corpus-sync. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');

function store(start = {}) {
  const has = new Map(Object.entries(start));
  const api = { getItem: (k) => has.get(k) ?? null, setItem: (k, v) => void has.set(k, String(v)), removeItem: (k) => void has.delete(k) };
  // Like a browser: its keys are the keys of the object.
  return new Proxy(api, { ownKeys: () => [...has.keys()], getOwnPropertyDescriptor: (_, k) => (has.has(k) ? { enumerable: true, configurable: true, value: has.get(k) } : undefined) });
}

/** One lock per name, as in a browser. */
function locks() {
  const held = new Map();
  return {
    async request(name, options, run) {
      if (options.ifAvailable && held.get(name)) return run(null);
      held.set(name, (held.get(name) ?? 0) + 1);
      try {
        return await run({ name });
      } finally {
        held.set(name, held.get(name) - 1);
      }
    },
  };
}

const KEY = 'sb-demo-auth-token';
const sessionOf = (id) => JSON.stringify({ access_token: 'x', user: { id } });

async function sharedChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'sharedComputer.mjs');
  await build({ entryPoints: [path.resolve('src/lib/sharedComputer.ts')], outfile, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
  const s = await import(pathToFileURL(outfile).href);
  const before = { window: globalThis.window, navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator') };
  const device = store();
  const tabs = { one: store(), two: store() };
  const inTab = (name) => (globalThis.window = { localStorage: device, sessionStorage: tabs[name] });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: locks() } });
  try {
    inTab('one');
    assert.equal(s.hasSession(), false);
    s.sessionStore.setItem(KEY, sessionOf('ana'));
    assert.ok(device.getItem(KEY) && !tabs.one.getItem(KEY), 'an own computer keeps the sign-in');
    assert.equal(s.isOfOtherTab('ana'), false);
    assert.equal(s.isOfOtherTab('ben'), true);
    s.sessionStore.removeItem(KEY);

    s.setShared(true);
    s.sessionStore.setItem(KEY, sessionOf('ben'));
    assert.ok(tabs.one.getItem(KEY) && !device.getItem(KEY), 'a shared computer keeps it in this tab only');
    assert.equal(s.hasSession(), true);
    const leave = s.stayShared('ben');

    inTab('two');
    assert.equal(s.hasSession(), false, 'another tab is not signed in');
    assert.equal(s.isOfOtherTab('ben'), true, 'and does not take the sign-in over when the first tab tells it');
    const gone = [];
    const forget = async (id) => void gone.push(id);
    await s.forgetShared(forget);
    assert.deepEqual(gone, [], 'nothing is taken away while the person is still there');

    inTab('one');
    s.sessionStore.removeItem(KEY);
    await leave();
    await s.forgetShared(forget);
    assert.deepEqual(gone, ['ben'], 'afterwards it is');
    assert.equal(device.getItem('craftly.shared.people'), null);
    await s.forgetShared(forget);
    assert.equal(gone.length, 1, 'once');

    // A browser that opens its old tabs again.
    s.sessionStore.setItem(KEY, sessionOf('ben'));
    s.sessionStore.getItem(KEY);
    s.endOldSharedTab(Date.now() + 29 * 60_000);
    assert.equal(s.hasSession(), true, 'a reload stays signed in');
    s.endOldSharedTab(Date.now() + 31 * 60_000);
    assert.ok(!s.hasSession() && !s.isShared() && !tabs.one.getItem(KEY), 'a tab from long ago does not');

    globalThis.window = { get localStorage() { throw new Error('closed'); }, get sessionStorage() { throw new Error('closed'); } };
    assert.equal(s.isOfOtherTab('ana'), false, 'a browser that keeps nothing can still be used');
    assert.equal(s.hasSession(), false);
  } finally {
    globalThis.window = before.window;
    if (before.navigator) Object.defineProperty(globalThis, 'navigator', before.navigator);
  }
}

export async function runSignInPageChecks(tempRoot) {
  await sharedChecks(tempRoot);
  const [form, page, fields, ctl] = ['src/components/AuthScreen.tsx', 'src/components/signIn/SignInPage.tsx', 'src/components/signIn/SignInFields.tsx', 'src/features/auth/auth.controller.ts'].map(read);

  assert.equal((page.match(/font-pacifico/g) ?? []).length, 1, 'the name stands there once');
  assert.match(page, /\{window\.location\.host\}/, 'the address is the real one, not a fixed text');
  assert.match(read('src/features/mfa/components/MfaFrame.tsx'), /<SignInPage title=\{title\} intro=\{intro\}>/, 'the code looks like the sign-in');
  for (const words of ['Sign in with it', 'No answer from the server', 'Too many tries']) assert.ok(form.includes(words), words);
  assert.match(form, /auth\.signedOutNotice/, 'somebody who was signed out reads why');
  assert.match(fields, /getModifierState\?\.\('CapsLock'\)/);
  assert.match(fields, /aria-label=\{shown \? 'Hide password' : 'Show password'\}/);

  // A form that is sent before the bot check is done waits for it instead of refusing.
  assert.match(ctl, /const captchaToken = await captcha\.ready\(\);/);
  assert.match(ctl, /keepInThisTab\(shared\);\s+const \{ error \} = await signIn\(/, 'where the sign-in is kept is decided before it exists');
  assert.match(read('src/lib/supabase.ts'), /endOldSharedTab\(\);[\s\S]*createClockAwareAuthStorage\(sessionStore,/);
  assert.match(read('src/context/AuthContext.tsx'), /if \(newSession\?\.user && isOfOtherTab\(newSession\.user\.id\)\) return;/);
  const leftovers = read('src/lib/leftovers.ts');
  for (const part of ['clearUserScopedLocalCaches()', 'k.includes(userId)', 'clearAvatarCache()', 'forgetKeys(userId)', 'unsubscribe()']) assert.ok(leftovers.includes(part), `a shared computer forgets: ${part}`);
  console.log('PASS: One look from sign-in to code, and a shared computer keeps nothing (ADR 0075)');
}
