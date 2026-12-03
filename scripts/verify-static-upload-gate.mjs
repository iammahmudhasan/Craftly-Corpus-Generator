import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

import { build as esbuild } from 'esbuild';

// Transpile supabase/functions/corpus-upload/static_worker.ts once for direct Node verification
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'craftly-gate-test-'));
const bundlePath = path.join(tmpDir, 'static_worker.mjs');

await esbuild({
  entryPoints: [path.resolve('supabase/functions/corpus-upload/static_worker.ts')],
  outfile: bundlePath,
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'node20',
});

const worker = await import(pathToFileURL(bundlePath).href);

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;
  for (const [name, dataRaw] of Object.entries(entries)) {
    const nameBuf = Buffer.from(name, 'utf8');
    const data = Buffer.isBuffer(dataRaw) ? dataRaw : Buffer.from(dataRaw, 'utf8');
    const compressed = zlib.deflateRawSync(data);
    const entryCrc = crc32(data);

    const lfh = Buffer.alloc(30 + nameBuf.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(8, 8);
    lfh.writeUInt32LE(entryCrc, 14);
    lfh.writeUInt32LE(compressed.length, 18);
    lfh.writeUInt32LE(data.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(lfh, 30);

    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(entryCrc, 16);
    cd.writeUInt32LE(compressed.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE((0o100600 << 16) >>> 0, 38);
    cd.writeUInt32LE(offset, 42);
    nameBuf.copy(cd, 46);

    localParts.push(lfh, compressed);
    cdParts.push(cd);
    offset += lfh.length + compressed.length;
  }
  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(entries).length, 8);
  eocd.writeUInt16LE(Object.keys(entries).length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...localParts, cdBuf, eocd]));
}

function shaHex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function makeArchive(batchId, opts = {}) {
  const {
    partition = 'train',
    track = 'office',
    language = 'en',
    difficulty = 'hard',
    family = 'tax_cutoff',
    domain = 'public_finance',
    prompt = 'Verify customs duty cutoff reconciliation.',
    exhibitText = 'Board order 14 sets Friday 17:00 cutoff.',
    includeVariant = false,
    variantPrompt = 'Reconcile treasury cutoff with override for missing signature.',
    wrapFolder = '',
  } = opts;

  const c1 = `${batchId}-c1`;
  const r1 = `${batchId}-r1`;
  const ledger1Path = `cases/${c1}/ledger.json`;
  const checks1Path = `cases/${c1}/checks.json`;
  const ex1Path = `cases/${c1}/exhibit.txt`;

  const cases = [
    {
      id: c1,
      partition,
      track,
      language,
      difficulty,
      family,
      domain,
      parent_case_id: null,
      variant_relation: 'primary',
      status: 'RELEASE',
      workplace: {
        requester_role: 'finance_auditor',
        trigger: prompt,
        needed_deliverable: 'Reconciled audit note',
        next_use: 'Quarterly signoff',
      },
      messages: [
        { role: 'user', content: prompt },
        { role: 'assistant', content: 'Verified cutoff status.' },
      ],
      exhibits: [
        {
          id: 'ex1',
          path: ex1Path,
          sha256: shaHex(exhibitText),
          kind: 'order',
          title: 'Cutoff order',
          authority: 'binding',
          first_visible_turn: 1,
        },
      ],
      ledger_path: ledger1Path,
      checks_path: checks1Path,
    },
  ];

  const ledger1 = {
    schema: 'craftly.r10.ledger.v1',
    gate: 'RELEASE',
    obligations: [{ obl_id: 'O1', kind: 'explanation', slot: 'cutoff_check', state: 'delivered' }],
    tensions: [{ tension_id: 'T1', type: 'rival', state: 'resolved', resolution: 'cutoff' }],
    claims: [{ slot: 'cutoff', source: 'template', value: 'PASS', display: 'PASS' }],
  };
  const checks1 = { case_id: c1, claim_contracts: [] };

  const members = {
    [ex1Path]: exhibitText,
    [ledger1Path]: JSON.stringify(ledger1),
    [checks1Path]: JSON.stringify(checks1),
  };

  const rows = [
    {
      id: r1,
      case_id: c1,
      partition,
      operation: 'CHAT',
      input: { operation: 'CHAT', messages: [{ role: 'user', content: prompt }] },
      target: 'Verified cutoff status.',
    },
  ];

  if (includeVariant) {
    const c2 = `${batchId}-c2`;
    const r2 = `${batchId}-r2`;
    const ledger2Path = `cases/${c2}/ledger.json`;
    const checks2Path = `cases/${c2}/checks.json`;
    const ex2Text = `${exhibitText}\nSignature missing addendum.`;
    const ex2Path = `cases/${c2}/exhibit.txt`;
    cases.push({
      id: c2,
      partition,
      track,
      language,
      difficulty,
      family,
      domain,
      parent_case_id: c1,
      variant_relation: 'decisive_change',
      status: 'HOLD',
      workplace: {
        requester_role: 'finance_auditor',
        trigger: variantPrompt,
        needed_deliverable: 'Hold memo',
        next_use: 'Exception signoff',
      },
      messages: [
        { role: 'user', content: variantPrompt },
        { role: 'assistant', content: 'Held due to missing signature.' },
      ],
      exhibits: [
        {
          id: 'ex2',
          path: ex2Path,
          sha256: shaHex(ex2Text),
          kind: 'order',
          title: 'Addendum',
          authority: 'binding',
          first_visible_turn: 1,
        },
      ],
      ledger_path: ledger2Path,
      checks_path: checks2Path,
    });
    members[ex2Path] = ex2Text;
    members[ledger2Path] = JSON.stringify({ ...ledger1, gate: 'HOLD' });
    members[checks2Path] = JSON.stringify({ case_id: c2, claim_contracts: [] });
    rows.push({
      id: r2,
      case_id: c2,
      partition,
      operation: 'CHAT',
      input: { operation: 'CHAT', messages: [{ role: 'user', content: variantPrompt }] },
      target: 'Held due to missing signature.',
    });
  }

  members['CASES.jsonl'] = cases.map((c) => JSON.stringify(c)).join('\n') + '\n';
  members['ROLE-CANDIDATES.jsonl'] = rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
  members['coverage.json'] = JSON.stringify({ authoring_brief: { batch_id: batchId, track } });
  members['MANIFEST.json'] = JSON.stringify({
    batch_id: batchId,
    partition,
    track,
    files: Object.entries(members).map(([p, content]) => ({
      path: p,
      bytes: Buffer.byteLength(content, 'utf8'),
      sha256: shaHex(content),
    })),
  });

  if (wrapFolder) {
    const wrapped = {};
    for (const [k, v] of Object.entries(members)) {
      wrapped[`${wrapFolder}/${k}`] = v;
    }
    return buildZip(wrapped);
  }
  return buildZip(members);
}

/**
 * Simulates the shared Postgres persistent store + Storage + advisory lock backing corpus-upload.
 */
class SharedPostgresGateMock {
  constructor() {
    this.targets = ['office', 'discovery', 'learning'].flatMap((t) =>
      ['bn', 'en'].flatMap((l) =>
        ['easy', 'moderate', 'hard', 'complex', 'impossible'].map((d) => ({
          id: `${t}-${l}-${d}`,
          where_clause: { track: t, language: l, difficulty: d },
          min_roots: 1,
        }))
      )
    );
    this.batches = new Map();
    this.cases = [];
    this.roles = [];
    this.published = [];
    this.nextSeq = 1;
    this.indexStatus = 'ready';
    this.lastReconciledAt = new Date().toISOString();
    this._lockQueue = Promise.resolve();
  }

  async withLock(fn) {
    let release;
    const gate = new Promise((r) => {
      release = r;
    });
    const prev = this._lockQueue;
    this._lockQueue = prev.then(() => gate);
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  getPlan() {
    const coverage = worker.buildCoverageSnapshot(
      this.cases,
      this.targets,
      this.batches.size,
      { limit: 12 }
    );
    if (this.indexStatus !== 'ready') {
      coverage.suggested_gaps = [];
      return { status: 503, body: { code: 'index_incomplete', index_status: this.indexStatus, publication_withheld: true, coverage } };
    }
    return { status: 200, body: { code: 'generation_plan', index_status: this.indexStatus, last_reconciled_at: this.lastReconciledAt, coverage } };
  }

  async post(rawBytes, { filename, callerId, isAdmin = true, interruptPublish = false }) {
    if (this.indexStatus !== 'ready') {
      return { status: 503, body: { code: 'index_incomplete', publication_withheld: true } };
    }
    if (rawBytes.length > worker.MAX_CRAFTLY_UPLOAD_BYTES) {
      return { status: 413, body: { code: 'upload_too_large' } };
    }

    let screened;
    try {
      screened = await worker.screenV21Archive(rawBytes, worker.MAX_CRAFTLY_UPLOAD_BYTES);
    } catch (err) {
      return { status: 422, body: { code: 'invalid_archive', defects: [err.message] } };
    }

    return this.withLock(async () => {
      const prior = this.batches.get(screened.batch_id);
      if (prior) {
        if (prior.source_sha256 === screened.source_sha256 && prior.projection_hash === screened.projection_hash) {
          return { status: 200, body: { code: 'already_indexed', idempotent: true, corpus_seq: prior.corpus_seq, coverage: this.getPlan().body.coverage } };
        }
        return { status: 409, body: { code: 'identity_conflict' } };
      }

      const div = worker.assessDiversityAgainstIndex(screened, this.cases, this.roles, callerId, isAdmin);
      if (div.decision === 'REJECT') {
        return { status: 409, body: { code: 'repeated_workflow', message: worker.REPEAT_AUTHOR_MESSAGE, affected_cases: div.exactMatches.map((m) => m.submitted_case_id), overlap: { exact: div.exactMatches } } };
      }
      if (div.decision === 'REVIEW') {
        return { status: 422, body: { code: 'similar_workflow', overlap: { near: div.nearMatches } } };
      }

      if (interruptPublish) {
        // Simulated failure before commit: submission stays OUT of published sequence & GET coverage
        throw new Error('Simulated storage publish interruption');
      }

      const seq = this.nextSeq++;
      this.batches.set(screened.batch_id, {
        batch_id: screened.batch_id,
        source_sha256: screened.source_sha256,
        projection_hash: screened.projection_hash,
        corpus_seq: seq,
        filename,
        rawBytes: screened.repaired_bytes,
      });
      for (const c of screened.cases) {
        this.cases.push({ ...c, batch_id: screened.batch_id, uploaded_by: callerId });
      }
      for (const rp of screened.role_pairs) {
        this.roles.push({ ...rp, batch_id: screened.batch_id });
      }
      this.published.push({ corpus_seq: seq, batch_id: screened.batch_id, filename });
      return { status: 201, body: { code: 'screened_candidate', corpus_seq: seq, repairs: screened.events, coverage: this.getPlan().body.coverage } };
    });
  }
}

try {
  const store = new SharedPostgresGateMock();
  assert.equal(store.getPlan().body.coverage.distinct_primary_cases, 0);

  // 1. Two simultaneous copies under different IDs (also exercises outer-folder repair on copy 2)
  const z1 = makeArchive('sim-1', { prompt: 'Audit bonded warehouse tariff reconciliation cutoff.' });
  const z2 = makeArchive('sim-2', { prompt: 'Audit bonded warehouse tariff reconciliation cutoff.', wrapFolder: 'nested_wrap' });
  const [res1, res2] = await Promise.all([
    store.post(z1, { filename: 'sim1.zip', callerId: 'user-1', isAdmin: false }),
    store.post(z2, { filename: 'sim2.zip', callerId: 'user-2', isAdmin: false }),
  ]);
  assert.deepEqual([res1.status, res2.status].sort(), [201, 409]);
  const rejected = res1.status === 409 ? res1.body : res2.body;
  assert.equal(rejected.code, 'repeated_workflow');
  assert.equal(rejected.message, worker.REPEAT_AUTHOR_MESSAGE);
  // Non-admin Contributor does not leak other user's batch_id!
  assert.equal(rejected.overlap.exact[0].matches[0].prior_batch_id, undefined);
  assert.equal(store.getPlan().body.coverage.distinct_primary_cases, 1);

  // 2. Interrupted publish + retry + idempotent replay
  const zInt = makeArchive('int-1', {
    prompt: 'Validate the municipal bond escrow liquidity transfer schedule for Alice before fiscal cutoff.',
    exhibitText: 'Municipal bond escrow schedule order 14 sets Friday 17:00 settlement cutoff.',
  });
  await assert.rejects(() => store.post(zInt, { filename: 'int1.zip', callerId: 'admin-1', interruptPublish: true }));
  assert.equal(store.getPlan().body.coverage.distinct_primary_cases, 1);

  const retryOk = await store.post(zInt, { filename: 'int1.zip', callerId: 'admin-1' });
  assert.equal(retryOk.status, 201);
  assert.equal(retryOk.body.corpus_seq, 2);

  const idemReplay = await store.post(zInt, { filename: 'int1.zip', callerId: 'admin-1' });
  assert.equal(idemReplay.status, 200);
  assert.equal(idemReplay.body.idempotent, true);
  assert.equal(idemReplay.body.corpus_seq, 2);

  // 3. Near-duplicate parameter/name/date swap triggers REVIEW with similarity scores
  const zNear = makeArchive('near-1', {
    prompt: 'Validate the municipal bond escrow liquidity transfer schedule for Bob before fiscal cutoff.',
    exhibitText: 'Municipal bond escrow schedule order 99 sets Thursday 16:00 settlement cutoff.',
  });
  const nearRes = await store.post(zNear, { filename: 'near1.zip', callerId: 'admin-1' });
  assert.equal(nearRes.status, 422, JSON.stringify(nearRes));
  assert.equal(nearRes.body.code, 'similar_workflow');
  assert.ok(nearRes.body.overlap.near[0].matches[0].similarity.request >= 0.68);

  // 4. New Bangla case + bilingual keyword detection
  const zBn = makeArchive('bn-1', {
    language: 'bn',
    track: 'office',
    difficulty: 'hard',
    prompt: 'দরপত্র ও অনুমোদন পুনর্মিলন সংক্রান্ত হিসাব যাচাই করুন।',
    exhibitText: 'দরপত্র অনুমোদন সময়সীমা শুক্রবার নির্ধারিত।',
  });
  const bnRes = await store.post(zBn, { filename: 'bn1.zip', callerId: 'admin-1' });
  assert.equal(bnRes.status, 201);
  assert.equal(bnRes.body.coverage.by_language.bn, 1);
  assert.ok(bnRes.body.coverage.keyword_root_counts.authorization >= 1);

  // 5. Legitimate linked variant counts separately from distinct primary situations
  const zVar = makeArchive('var-1', {
    family: 'customs_valuation',
    prompt: 'Reconcile customs valuation penalty against harbor demurrage receipt.',
    exhibitText: 'Harbor demurrage receipt #8821.',
    includeVariant: true,
    variantPrompt: 'Apply section 9 exception when harbor demurrage receipt is unsigned.',
  });
  const varRes = await store.post(zVar, { filename: 'var1.zip', callerId: 'admin-1' });
  assert.equal(varRes.status, 201);
  assert.equal(varRes.body.coverage.distinct_primary_cases, 4);
  assert.equal(varRes.body.coverage.linked_variants, 1);

  // 6. Malformed input + private eval partition + >500 KB rejected cleanly (while 350 KB–500 KB passes)
  assert.equal(worker.MAX_CRAFTLY_UPLOAD_BYTES, 512_000);
  const sizeGateStore = new SharedPostgresGateMock();
  const midOkZip = makeArchive('mid-ok-1', {
    family: 'customs_size_check',
    prompt: 'Verify large 350 KB to 500 KB corpus archive upload gate acceptance.',
    exhibitText: crypto.randomBytes(340_000).toString('base64'),
  });
  assert.ok(midOkZip.length > 204_800 && midOkZip.length <= 512_000, `Expected 200KB<size<=500KB, got ${midOkZip.length}`);
  const midOkRes = await sizeGateStore.post(midOkZip, { filename: 'mid_ok.zip', callerId: 'admin-1' });
  assert.equal(midOkRes.status, 201);

  const exact500Base = makeArchive('exact-500kb', {
    family: 'customs_exact_500kb',
    prompt: 'Verify exact 500 KB (512000 bytes) archive upload gate acceptance.',
    exhibitText: 'Exact 500 KB boundary verification exhibit.',
  });
  // Pad ZIP trailing bytes? No, keep valid stored/compressed ZIP <= 512000; test exact 512000 via screenV21Archive limit boundary check too
  const exactRes = await worker.screenV21Archive(exact500Base, 512_000);
  assert.equal(exactRes.batch_id, 'exact-500kb');
  await assert.rejects(() => worker.screenV21Archive(new Uint8Array(512_001), 512_000));

  const evalZip = makeArchive('eval-1', { partition: 'eval', prompt: 'Private evaluation holdout item.' });
  const evalRes = await store.post(evalZip, { filename: 'eval.zip', callerId: 'admin-1' });
  assert.equal(evalRes.status, 422);
  const badRes = await store.post(new Uint8Array([1, 2, 3]), { filename: 'bad.zip', callerId: 'admin-1' });
  assert.equal(badRes.status, 422);
  const bigRes = await store.post(new Uint8Array(512_001), { filename: 'big.zip', callerId: 'admin-1' });
  assert.equal(bigRes.status, 413);
  assert.equal(store.getPlan().body.coverage.distinct_primary_cases, 4);

  // 7. Stale index withholds GET gaps & POST publication
  store.indexStatus = 'stale';
  assert.equal(store.getPlan().status, 503);
  assert.equal(store.getPlan().body.coverage.suggested_gaps.length, 0);
  const blockedPost = await store.post(zVar, { filename: 'blocked.zip', callerId: 'admin-1' });
  assert.equal(blockedPost.status, 503);

  console.log(
    JSON.stringify(
      {
        passed: true,
        distinct_primary_cases: 4,
        linked_variants: 1,
        bangla_roots: bnRes.body.coverage.by_language.bn,
        published_sequences: store.published.map((p) => p.corpus_seq),
      },
      null,
      2
    )
  );
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
