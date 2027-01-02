/**
 * Faults that must not spread (ADR 0069): one broken page, one archive the platform stops, one answer
 * that never comes (the last in quick-pages.checks.mjs). Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');

async function screenChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'server_screen.mjs');
  const entry = path.resolve('supabase/functions/corpus-upload/server_screen.ts');
  await build({
    entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent',
    plugins: [{
      // The sweep itself is checked here; what one archive gets is checked elsewhere.
      name: 'stand-ins',
      setup(b) {
        b.onResolve({ filter: /(archive_storage|r12_worker|upload_diagnostics)\.ts$/ }, (a) => ({ path: a.path, namespace: 'stand-in' }));
        b.onLoad({ filter: /.*/, namespace: 'stand-in' }, () => ({
          contents: `export const archiveStorage = (admin) => ({ download: async (p) => (admin.seen.push(p), { data: new Blob(['zip']), error: null }) });
            export const screenR12Archive = async () => ({ summary: {} });
            export const unwrapR12Members = (members) => ({ members });
            export const captureServerUploadFailure = async () => {};`,
        }));
      },
    }],
  });
  const { sweepUnscreenedUploads, SCREEN_RUN_BYTES } = await import(pathToFileURL(outfile).href);
  const sweep = async (...sizes) => {
    const notes = [];
    const admin = {
      seen: [],
      rpc: async (name) => ({ data: name === 'list_unscreened_corpus_uploads' ? sizes.map((n, i) => ({ id: `u${i}`, storage_path: `p${i}`, file_size_bytes: n })) : null, error: null }),
      from: () => ({ upsert: async (row) => (notes.push([row.upload_id, row.outcome, admin.seen.length]), { error: null }) }),
    };
    return { ...(await sweepUnscreenedUploads(admin)), notes };
  };
  const small = await sweep(200_000, 300_000);
  assert.equal(small.passed, 2);
  assert.deepEqual(small.notes.slice(0, 2), [['u0', 'error', 0], ['u0', 'passed', 1]], 'written down before the work, then the result');
  assert.equal((await sweep(435_272, 471_103)).screened, 1, 'the pair that went over the limit is two runs');
  assert.equal((await sweep(SCREEN_RUN_BYTES + 1, 1)).screened, 1, 'a large archive is always checked, alone');
}

async function boundaryChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'error_boundary.mjs');
  await build({ entryPoints: [path.resolve('src/components/ErrorBoundary.tsx')], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', jsx: 'automatic', external: ['react', 'react/jsx-runtime', 'lucide-react'], banner: { js: '' } });
  // Bare imports are found from the repository, not from the temporary folder.
  const near = path.resolve(`node_modules/.craftly-boundary-${process.pid}.mjs`);
  fs.copyFileSync(outfile, near);
  try {
    const { ErrorBoundary } = await import(pathToFileURL(near).href);
    const at = (part, failed) => {
      const it = new ErrorBoundary({ part, children: 'the page', resetKey: 'home' });
      it.state = failed ? ErrorBoundary.getDerivedStateFromError() : it.state;
      return it;
    };
    assert.equal(at('page', false).render(), 'the page');
    assert.equal(at('page', true).render().props.whole, false);
    assert.equal(at('app', true).render().props.whole, true);
    assert.equal(at('quiet', true).render().props.whole, undefined, 'a part without a place shows nothing');
    const broken = at('page', true);
    let fresh = 0;
    broken.setState = () => { fresh += 1; };
    broken.componentDidUpdate({ resetKey: 'home' });
    assert.equal(fresh, 0, 'the same page stays closed until somebody asks');
    broken.componentDidUpdate({ resetKey: 'work' });
    assert.equal(fresh, 1, 'another page opens');
  } finally {
    fs.rmSync(near, { force: true });
  }
  const app = read('src/App.tsx');
  assert.match(app, /<ErrorBoundary part="page" resetKey=\{activeSection\}>/);
  assert.match(app, /<ErrorBoundary part="quiet"><Page\.LiveCenter/, 'a fault in calls does not take the page away');
  assert.match(read('src/main.tsx'), /<ErrorBoundary part="app">\s*<AuthProvider>/);
}

function signInChecks() {
  const form = read('src/components/AuthScreen.tsx');
  const fields = ['auth-name', 'auth-email', 'auth-password', 'auth-confirm'];
  const field = read('src/components/signIn/SignInFields.tsx');
  assert.ok(field.includes('<label htmlFor={id}') && /<input\s+\{\.\.\.rest\}\s+id=\{id\}/.test(field), 'a field is tied to its label');
  for (const id of fields) assert.match(form, new RegExp(`<Field\\s+id="${id}"\\s+label=`), `${id} has its label`);
  for (const word of ['"name"', '"username"', "'current-password'", "'new-password'"]) assert.ok(form.includes(word), `password managers are told ${word}`);
  assert.match(form, /<Notice kind=\{wrong \? 'error' : 'info'\}>/);
  assert.match(read('src/components/signIn/SignInPage.tsx'), /role=\{kind === 'error' \? 'alert' : 'status'\}/, 'an error is read out');
}

export async function runReliabilityChecks(tempRoot) {
  await screenChecks(tempRoot);
  await boundaryChecks(tempRoot);
  signInChecks();
  const drop = read('supabase/migrations/20270101070000_unused_upload_indexes.sql');
  assert.ok(read('supabase/schema.sql').includes(drop.trim()), 'schema.sql holds the migration');
  console.log('PASS: One fault stays one fault, and sign-in fills itself (ADR 0069)');
}
