/**
 * Checks that keep the upload-diagnostics list for real problems: a failure is coded
 * by its first reason only, rule rejections are marked kind 'content' (browser and
 * server), and the database resolves a contributor's earlier rule rejections once
 * they get an upload in, without ever failing that upload. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const MIGRATION = 'supabase/migrations/20261219010000_upload_diagnostics_autoresolve.sql';
const SWEEP_MIGRATION = 'supabase/migrations/20261220020000_upload_diagnostics_autoresolve_sweep.sql';

export async function runUploadDiagnosticsChecks(tempRoot) {
  const outfile = path.join(tempRoot, 'upload-diagnostics-model.mjs');
  await build({ entryPoints: [path.resolve('src/features/uploads/uploadDiagnostics.model.ts')], outfile, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
  const { classifyFailureCode } = await import(pathToFileURL(outfile).href);

  const codes = {
    "Case a-0001: 'conflicts' must be an array (Evidence Grounding Layer) | Case a-0009: number \"10\" in answer is not traceable to exhibits or tool outputs": 'grounding_not_array',
    'Case a-0027: review.verdict is "needs_fix"; only approved cases may be uploaded (fix it or hold it back)': 'needs_fix_verdict',
    'Case a-0028: human review object is missing; after a person checks the case, add "review": {...}': 'review_record_invalid',
    'Case a-0029: review.date must be YYYY-MM-DD in English digits (0-9), got "২০২৬-১২-২০"': 'review_record_invalid',
    'manifest.json: target_mix_tag is required (use "r12.5-intake")': 'manifest_field_missing',
    'Justified-decline deficit: 0/16 abstain cases (require >=3%, min 1)': 'batch_mix',
    'Source judgement regression: noise in 4/23, require >=60%': 'batch_mix',
    'Case a-0002: python.run execution_receipt.code_sha256 mismatch': 'tool_receipt_mismatch',
    'Case a-0004: saturated old distractor repo template detected (DEFAULT_LIMIT + clamp_*) | Case a-0005: number "3" in answer is not traceable to exhibits or tool outputs': 'repetitive_template',
    'Case a-0007: number "10" in answer is not traceable to exhibits or tool outputs': 'untraced_number',
    // A case's own text may say "timeout"; that is a rule rejection, not a network failure.
    'Case a-0008: answer_span text "480 ms" must equal the answer "70 ms headroom (480 ms p95 SLA ceiling, 1500 ms timeout with" exactly': 'answer_span_invalid',
    'Case a-0010: passages[1] cites "e2" (.docx); a quote must be a slice of the exhibit\'s own text, so give the source as a .txt': 'quote_source_binary',
    'Case a-0011: answer missing check.contains substring "does not state"': 'check_contains_missing',
    'Case a-0012: approach "explain_stepwise" must pair with skill "explanation"': 'approach_skill_mismatch',
    'library/index.json: doc "lib-karnaphuli-bn" missing version': 'library_index_invalid',
    'manifest.json: missing tools_used array (record consistent tool entries)': 'manifest_field_missing',
    'Upload timed out after 60 s': 'network_timeout',
  };
  for (const [reason, want] of Object.entries(codes)) {
    assert.equal(classifyFailureCode(reason), want, `failure code for "${reason}"`);
  }

  const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');
  assert.match(read('src/features/uploads/uploadDedupe.model.ts'), /failureKind: 'content'/, 'browser rule rejections must be marked content');
  assert.match(read('src/features/uploads/uploadQueuePrep.model.ts'), /failureKind: cls\.failureKind/, 'the queue patch must keep the failure kind of a rule rejection');
  assert.match(read('src/features/uploads/uploadZone.model.ts'), /failureKind: defect\.startsWith\('Could not read file'\) \? 'system' : 'content'/, 'preflight R12 defects must be marked content');
  assert.match(read('src/features/uploads/uploadDiagnostics.model.ts'), /item\.failureKind \?\? \(templated \? 'content' : 'system'\)/, 'diagnostics must carry the failure kind');
  assert.match(read('supabase/functions/corpus-upload/api_zip_screen.ts'), /kind: 'content'/, 'API ZIP rule rejections must be marked content');
  assert.match(read('supabase/functions/corpus-upload/index.ts'), /kind: 'system'/, 'unexpected server errors must be marked system');

  const sql = read(MIGRATION);
  assert.match(sql, /AFTER INSERT ON public\.corpus_uploads\s+REFERENCING NEW TABLE AS new_rows\s+FOR EACH STATEMENT/, 'auto-resolve must be one statement-level trigger');
  assert.match(sql, /EXCEPTION WHEN OTHERS THEN\s+NULL;/, 'auto-resolve must never fail an upload');
  assert.match(sql, /d\.last_seen_at <= u\.at/, 'only failures seen before the upload are resolved');
  assert.match(sql, /private\.is_content_diagnostic\(d\.source, d\.stage, d\.error_code, d\.diagnostics\)/, 'only rule rejections are resolved');
  const schema = read('supabase/schema.sql');
  const body = sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION private.is_content_diagnostic'), sql.indexOf('-- Rows already open'));
  assert.ok(schema.includes(body.trim()), 'schema.sql must hold the auto-resolve functions and trigger verbatim');

  const sweep = read(SWEEP_MIGRATION);
  assert.match(sweep, /RAISE WARNING 'autoresolve_content_diagnostics skipped/, 'a trigger failure must be logged, not swallowed');
  assert.doesNotMatch(sweep, /EXCEPTION WHEN OTHERS THEN\s+NULL;/, 'the trigger must not swallow errors silently any more');
  assert.match(sweep, /CREATE OR REPLACE FUNCTION private\.sweep_content_diagnostics\(\)/, 'the sweep function must exist');
  assert.match(sweep, /private\.is_content_diagnostic\(d\.source, d\.stage, d\.error_code, d\.diagnostics\)/, 'the sweep resolves only rule rejections');
  assert.match(sweep, /c\.created_at >= d\.last_seen_at/, 'the sweep needs an upload after the failure was last seen');
  assert.match(sweep, /cron\.schedule\(\s+'diagnostics-autoresolve-sweep'/, 'the sweep must run on a schedule');
  assert.ok(schema.includes(sweep.trim()), 'schema.sql must hold the sweep migration verbatim');
}
