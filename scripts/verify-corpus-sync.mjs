import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import { build as esbuild } from 'esbuild';

import {

  compareContributorArchives,
  fetchAuditReference,
  fetchCorpusStats,
  formatCliHelp,
  formatSerialFilename,
  listCorporaMetadata,
  replaceQualityArchive,
  sha256BufferHex,
  syncCorpus,
  updateBatchStatus,
  updateQualityStatus,
  verifyZipBuffer,
} from './craftly-corpus.mjs';
import {
  maskSecret,
  resolveFunctionsBaseUrl,
  runApiHealthCheck,
} from './check-api-health.mjs';
import { runCorpusMaintenance } from './maintain-corpus.mjs';
import { readCorpusUploadSource } from './lib/edge-sources.mjs';
import {
  compareArchiveGroups,
  inspectArchiveBytes,
} from '../supabase/functions/corpus-api/audit_metrics.mjs';

// Fixture cases predate the 22 Dec note fields; give them script, and refusal_kind on refusals.
function withNoteFields(cases) {
  return cases.map((c) => {
    if (!c || typeof c !== 'object') return c;
    const out = { ...c };
    if (out.script === undefined) out.script = 'latin';
    if ((out.task === 'abstain' || out.approach === 'abstain') && out.refusal_kind === undefined) out.refusal_kind = 'entity_missing';
    return out;
  });
}

function readUploadsModuleBundle() {
  const files = [path.resolve(process.cwd(), 'src/components/UploadsTable.tsx')];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) files.push(full);
    }
  };
  walk(path.resolve(process.cwd(), 'src/features/uploads'));
  return files.map((filePath) => fs.readFileSync(filePath, 'utf8')).join('\n');
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Builds a compact, valid deflate-compressed ZIP archive in memory (fast enough for 1,000+ archives).
 */
function buildValidZipBuffer(entryName, textContent) {
  const nameBuf = Buffer.from(entryName, 'utf8');
  const rawBuf = Buffer.from(textContent, 'utf8');
  const compressedBuf = zlib.deflateRawSync(rawBuf);
  const entryCrc = crc32(rawBuf);

  const lfh = Buffer.alloc(30 + nameBuf.length);
  lfh.writeUInt32LE(0x04034b50, 0);
  lfh.writeUInt16LE(20, 4);
  lfh.writeUInt16LE(0, 6);
  lfh.writeUInt16LE(8, 8); // deflate
  lfh.writeUInt16LE(0, 10);
  lfh.writeUInt16LE(0, 12);
  lfh.writeUInt32LE(entryCrc, 14);
  lfh.writeUInt32LE(compressedBuf.length, 18);
  lfh.writeUInt32LE(rawBuf.length, 22);
  lfh.writeUInt16LE(nameBuf.length, 26);
  lfh.writeUInt16LE(0, 28);
  nameBuf.copy(lfh, 30);

  const cdOffset = lfh.length + compressedBuf.length;
  const cd = Buffer.alloc(46 + nameBuf.length);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(20, 4);
  cd.writeUInt16LE(20, 6);
  cd.writeUInt16LE(0, 8);
  cd.writeUInt16LE(8, 10);
  cd.writeUInt16LE(0, 12);
  cd.writeUInt16LE(0, 14);
  cd.writeUInt32LE(entryCrc, 16);
  cd.writeUInt32LE(compressedBuf.length, 20);
  cd.writeUInt32LE(rawBuf.length, 24);
  cd.writeUInt16LE(nameBuf.length, 28);
  cd.writeUInt16LE(0, 30);
  cd.writeUInt16LE(0, 32);
  cd.writeUInt16LE(0, 34);
  cd.writeUInt16LE(0, 36);
  cd.writeUInt32LE(0, 38);
  cd.writeUInt32LE(0, 42);
  nameBuf.copy(cd, 46);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([lfh, compressedBuf, cd, eocd]);
}

function encodeCursor(seq, order, createdAt, id) {
  return Buffer.from(
    JSON.stringify({
      s: seq,
      ...(createdAt && id ? { t: createdAt, i: id } : {}),
      o: order,
    }),
    'utf8'
  ).toString('base64url');
}

function decodeCursor(raw) {
  if (/^\d+$/.test(raw)) return { s: Number(raw) };
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    return typeof parsed.s === 'number' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * In-memory corpus store mirroring schema.sql serial repair + trigger + corpus-cli Edge Function.
 */
class MockCorpusBackend {
  constructor() {
    this.rows = [];
    this.blobs = new Map();
    this.repairedMigrations = new Set();
    this.downloadRequestsByBatch = new Map();
    this.failOnceForSerial = null;
  }

  insertLegacyRaw({ batch_id, corpus_seq, status, created_at, buffer, original_filename }) {
    const id = crypto.randomUUID();
    const sha256 = sha256BufferHex(buffer);
    this.blobs.set(batch_id, buffer);
    this.rows.push({
      id,
      corpus_seq,
      batch_id,
      original_filename,
      dataset_name: 'default-corpus',
      model_version: 'v1.0',
      file_size_bytes: buffer.length,
      sha256,
      status,
      created_at,
    });
  }

  repairSerialsOnce() {
    if (this.repairedMigrations.has('repair_corpus_seq_v1')) return;
    for (const row of this.rows) {
      if (row.status === 'failed') row.corpus_seq = null;
    }
    const published = this.rows
      .filter((r) => r.status !== 'failed')
      .sort((a, b) => {
        if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });
    published.forEach((row, idx) => {
      row.corpus_seq = idx + 1;
    });
    this.repairedMigrations.add('repair_corpus_seq_v1');
  }

  publishConcurrent({ batch_id = crypto.randomUUID(), original_filename, buffer, status = 'queued' }) {
    const id = crypto.randomUUID();
    const sha256 = sha256BufferHex(buffer);
    this.blobs.set(batch_id, buffer);

    let nextSerial = null;
    if (status !== 'failed') {
      const maxSeq = this.rows.reduce(
        (max, r) => (typeof r.corpus_seq === 'number' && r.corpus_seq > max ? r.corpus_seq : max),
        0
      );
      nextSerial = maxSeq + 1;
    }

    const row = {
      id,
      corpus_seq: nextSerial,
      batch_id,
      original_filename,
      dataset_name: 'default-corpus',
      model_version: 'v1.0',
      file_size_bytes: buffer.length,
      sha256,
      status,
      created_at: new Date().toISOString(),
    };
    this.rows.push(row);
    return row;
  }

  publishedRows(order = 'asc') {
    const rows = this.rows.filter(
      (r) => r.status !== 'failed' && typeof r.corpus_seq === 'number'
    );
    rows.sort((a, b) => {
      const cmp =
        a.corpus_seq !== b.corpus_seq
          ? a.corpus_seq - b.corpus_seq
          : a.created_at !== b.created_at
          ? a.created_at < b.created_at
            ? -1
            : 1
          : a.id < b.id
          ? -1
          : a.id > b.id
          ? 1
          : 0;
      return order === 'asc' ? cmp : -cmp;
    });
    return rows;
  }

  createServer(baseKey = 'cfk_live_test_key_00000000000000000000000000000000') {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, `http://${req.headers.host}`);

      if (url.pathname.startsWith('/storage/')) {
        const batchId = url.pathname.slice('/storage/'.length);
        const row = this.rows.find((r) => r.batch_id === batchId);
        const buf = this.blobs.get(batchId);
        if (!row || !buf) {
          res.writeHead(404).end('Missing blob');
          return;
        }
        if (this.failOnceForSerial !== null && row.corpus_seq === this.failOnceForSerial) {
          this.failOnceForSerial = null;
          // Simulate abrupt mid-stream socket interruption after sending partial bytes
          res.writeHead(200, {
            'Content-Type': 'application/zip',
            'Content-Length': String(buf.length),
          });
          res.write(buf.subarray(0, Math.floor(buf.length / 2)));
          res.socket.destroy();
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Length': String(buf.length),
        });
        res.end(buf);
        return;
      }

      if (url.pathname !== '/functions/v1/corpus-cli' && url.pathname !== '/functions/v1/corpus-api') {
        res.writeHead(404).end(JSON.stringify({ error: 'Not found' }));
        return;
      }

      const isRestApi = url.pathname === '/functions/v1/corpus-api';

      const auth = req.headers.authorization || '';
      if (auth !== `Bearer ${baseKey}`) {
        res.writeHead(401).end(JSON.stringify({ error: 'Unauthorized' }));
        return;
      }

      const action = (url.searchParams.get('action') || 'latest').toLowerCase();

      if (action === 'list') {
        const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || '50') || 50, 1), 500);
        const cursorParam = url.searchParams.get('cursor');
        const orderParam = url.searchParams.get('order');
        const decoded = cursorParam ? decodeCursor(cursorParam) : null;
        const order = decoded?.o ?? (orderParam === 'desc' ? 'desc' : 'asc');

        const all = this.publishedRows(order);
        let filtered = all;
        if (decoded) {
          filtered = all.filter((r) => {
            if (decoded.t && decoded.i) {
              const cmp =
                r.corpus_seq !== decoded.s
                  ? r.corpus_seq - decoded.s
                  : r.created_at !== decoded.t
                  ? r.created_at < decoded.t
                    ? -1
                    : 1
                  : r.id < decoded.i
                  ? -1
                  : r.id > decoded.i
                  ? 1
                  : 0;
              return order === 'asc' ? cmp > 0 : cmp < 0;
            }
            return order === 'asc' ? r.corpus_seq > decoded.s : r.corpus_seq < decoded.s;
          });
        } else {
          const offset = Number(url.searchParams.get('offset') || '0') || 0;
          filtered = all.slice(offset);
        }

        const hasMore = filtered.length > limit;
        const pageRows = filtered.slice(0, limit);
        const lastRow = pageRows.length > 0 ? pageRows[pageRows.length - 1] : null;
        const endCursor = lastRow
          ? encodeCursor(lastRow.corpus_seq, order, lastRow.created_at, lastRow.id)
          : null;
        const serialized = pageRows.map((r) => ({
          corpus_seq: r.corpus_seq,
          filename: formatSerialFilename(r.corpus_seq),
          batch_id: r.batch_id,
          sha256: r.sha256,
          original_filename: r.original_filename,
          dataset_name: r.dataset_name,
          model_version: r.model_version,
          file_size_bytes: r.file_size_bytes,
          status: r.status,
          created_at: r.created_at,
        }));

        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (isRestApi) {
          // Simulate deployed corpus-api response shape (corpora + offset + has_more, no cursor)
          const offsetNum = Number(url.searchParams.get('offset') || '0') || 0;
          res.end(
            JSON.stringify({
              count: serialized.length,
              total_count: all.length,
              limit,
              offset: offsetNum,
              has_more: hasMore,
              corpora: serialized,
            })
          );
        } else {
          res.end(
            JSON.stringify({
              count: serialized.length,
              total_count: all.length,
              limit,
              order,
              has_more: hasMore,
              next_cursor: hasMore ? endCursor : null,
              end_cursor: endCursor,
              archives: serialized,
            })
          );
        }
        return;
      }

      let archive = null;
      if (action === 'latest') {
        archive = this.publishedRows('desc')[0] || null;
      } else if (action === 'download' || action === 'get') {
        const batchId = url.searchParams.get('batch_id');
        archive = this.rows.find(
          (r) => r.batch_id === batchId && r.status !== 'failed' && typeof r.corpus_seq === 'number'
        );
        if (archive) {
          this.downloadRequestsByBatch.set(
            batchId,
            (this.downloadRequestsByBatch.get(batchId) || 0) + 1
          );
        }
      }

      if (!archive) {
        res.writeHead(404).end(JSON.stringify({ error: 'No matching corpus archive found' }));
        return;
      }

      if (!this.blobs.has(archive.batch_id)) {
        res.writeHead(404, { 'Content-Type': 'application/json' }).end(
          JSON.stringify({
            error: 'Storage archive object not found',
            code: 'storage_object_not_found',
            corpus_seq: archive.corpus_seq,
            batch_id: archive.batch_id,
          })
        );
        return;
      }

      const origin = `http://${req.headers.host}`;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          corpus_seq: archive.corpus_seq,
          filename: formatSerialFilename(archive.corpus_seq),
          batch_id: archive.batch_id,
          sha256: archive.sha256,
          original_filename: archive.original_filename,
          dataset_name: archive.dataset_name,
          model_version: archive.model_version,
          file_size_bytes: archive.file_size_bytes,
          status: archive.status,
          created_at: archive.created_at,
          expires_in_seconds: 120,
          download_url: `${origin}/storage/${archive.batch_id}`,
        })
      );
    });
    return server;
  }
}

async function runTests() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'craftly-sync-test-'));
  const outDir = path.join(tempRoot, 'archives');
  const stateFile = path.join(tempRoot, '.craftly-synced.json');
  const apiKey = 'cfk_live_test_key_00000000000000000000000000000000';

  const backend = new MockCorpusBackend();
  const baseTimeMs = Date.parse('2026-11-30T10:00:00.000Z');

  // 1. Seed broken legacy serials (101, 101, 102, 22) + 1 failed upload while preserving batch_ids
  const legacyBatchIds = [
    crypto.randomUUID(),
    crypto.randomUUID(),
    crypto.randomUUID(),
    crypto.randomUUID(),
  ];
  const failedBatchId = crypto.randomUUID();

  const brokenLegacy = [
    { batch_id: legacyBatchIds[0], seq: 101, status: 'completed', offsetMs: 100 },
    { batch_id: legacyBatchIds[1], seq: 101, status: 'queued', offsetMs: 200 },
    { batch_id: legacyBatchIds[2], seq: 102, status: 'processing', offsetMs: 300 },
    { batch_id: legacyBatchIds[3], seq: 22, status: 'queued', offsetMs: 400 },
  ];
  for (let i = 0; i < brokenLegacy.length; i++) {
    const entry = brokenLegacy[i];
    backend.insertLegacyRaw({
      batch_id: entry.batch_id,
      corpus_seq: entry.seq,
      status: entry.status,
      created_at: new Date(baseTimeMs + entry.offsetMs).toISOString(),
      original_filename: `legacy_${i}.zip`,
      buffer: buildValidZipBuffer(`legacy_${i}.txt`, `payload-${entry.batch_id}`),
    });
  }
  backend.insertLegacyRaw({
    batch_id: failedBatchId,
    corpus_seq: 999,
    status: 'failed',
    created_at: new Date(baseTimeMs + 500000).toISOString(),
    original_filename: 'failed_upload.zip',
    buffer: buildValidZipBuffer('failed.txt', 'should-never-publish'),
  });

  // One-time repair preserves batch_ids and establishes permanent serials 1..4
  backend.repairSerialsOnce();
  backend.repairSerialsOnce(); // Verify idempotent no-op

  const repairedPublished = backend.publishedRows('asc');
  assert.deepEqual(
    repairedPublished.map((r) => ({ seq: r.corpus_seq, batch_id: r.batch_id })),
    [
      { seq: 1, batch_id: legacyBatchIds[0] },
      { seq: 2, batch_id: legacyBatchIds[1] },
      { seq: 3, batch_id: legacyBatchIds[2] },
      { seq: 4, batch_id: legacyBatchIds[3] },
    ]
  );
  assert.equal(backend.rows.find((r) => r.batch_id === failedBatchId).corpus_seq, null);

  // 2. Publish 1,001 more ZIPs -> 1,005 total published ZIPs
  for (let i = 5; i <= 1005; i++) {
    backend.publishConcurrent({
      original_filename: `batch_${i}.zip`,
      buffer: buildValidZipBuffer(`doc_${i}.txt`, `corpus-content-${i}`),
    });
  }
  assert.equal(backend.publishedRows('asc').length, 1005);

  const server = backend.createServer(apiKey);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const apiUrl = `http://127.0.0.1:${port}/functions/v1/corpus-cli`;

  try {
    // Verify `latest` returns the highest published serial (#1005, ignoring failed row)
    const latestRes = await fetch(`${apiUrl}?action=latest`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    const latestJson = await latestRes.json();
    assert.equal(latestRes.status, 200);
    assert.equal(latestJson.corpus_seq, 1005);
    assert.equal(latestJson.filename, 'corpus_001005.zip');

    // 3. Start sync (page size = 50) with simulated interrupted download at serial #120 (mid-page 3!)
    backend.failOnceForSerial = 120;
    let interruptedErr = null;
    try {
      await syncCorpus({
        apiUrl,
        apiKey,
        outDir,
        stateFile,
        limit: 50,
      });
    } catch (err) {
      interruptedErr = err;
    }
    assert.ok(interruptedErr, 'Expected interrupted download to abort cleanly');

    // Verify cursor stayed at end of Page 2 (serial 100), NOT Page 3!
    const stateRaw = fs.existsSync(stateFile)
      ? JSON.parse(fs.readFileSync(stateFile, 'utf8'))
      : { cursor: null, verified_batches: {} };
    const decodedCheckpoint = decodeCursor(stateRaw.cursor);
    assert.equal(decodedCheckpoint?.s, 100);
    assert.equal(decodedCheckpoint?.o, 'asc');
    assert.ok(typeof decodedCheckpoint?.t === 'string' && typeof decodedCheckpoint?.i === 'string');
    const journalCount = fs.existsSync(`${stateFile}.journal`)
      ? fs.readFileSync(`${stateFile}.journal`, 'utf8').trim().split(/\r?\n/).filter(Boolean).length
      : 0;
    assert.equal(Object.keys(stateRaw.verified_batches).length + journalCount, 119);
    assert.ok(!fs.existsSync(path.join(outDir, 'corpus_000120.zip')));
    assert.equal(
      fs.readdirSync(outDir).filter((f) => f.includes('.part')).length,
      0,
      'No orphaned .part files left on interruption'
    );

    // Tamper 1 byte of corpus_000105.zip on disk to verify SHA-256 mismatch detection on resume
    const tamperedPath = path.join(outDir, 'corpus_000105.zip');
    const tamperedBuf = fs.readFileSync(tamperedPath);
    tamperedBuf[0] ^= 0xff;
    fs.writeFileSync(tamperedPath, tamperedBuf);

    const reqCountBeforeResume = new Map(backend.downloadRequestsByBatch);
    const batch105Id = backend.publishedRows('asc').find((r) => r.corpus_seq === 105).batch_id;
    const batch110Id = backend.publishedRows('asc').find((r) => r.corpus_seq === 110).batch_id;

    // 4. Resume sync AND inject 3 concurrent uploads mid-sync while later pages download!
    let concurrentTriggered = false;
    const syncSummary = await syncCorpus({
      apiUrl,
      apiKey,
      outDir,
      stateFile,
      limit: 50,
      onItemSaved: async ({ corpus_seq }) => {
        if (!concurrentTriggered && corpus_seq === 950) {
          concurrentTriggered = true;
          // Simulate concurrent uploads committing mid-sync (#1006, #1007, #1008)
          await Promise.all([
            Promise.resolve().then(() =>
              backend.publishConcurrent({
                original_filename: 'concurrent_a.zip',
                buffer: buildValidZipBuffer('concurrent_a.txt', 'concurrent-payload-a'),
              })
            ),
            Promise.resolve().then(() =>
              backend.publishConcurrent({
                original_filename: 'concurrent_b.zip',
                buffer: buildValidZipBuffer('concurrent_b.txt', 'concurrent-payload-b'),
              })
            ),
            Promise.resolve().then(() =>
              backend.publishConcurrent({
                original_filename: 'concurrent_c.zip',
                buffer: buildValidZipBuffer('concurrent_c.txt', 'concurrent-payload-c'),
              })
            ),
          ]);
        }
      },
    });

    assert.equal(concurrentTriggered, true);
    assert.equal(syncSummary.total_remembered_batches, 1008);

    // Page 3 items already verified on disk (#101..#104, #106..#119) MUST be skipped (0 extra downloads)
    assert.equal(
      backend.downloadRequestsByBatch.get(batch110Id),
      reqCountBeforeResume.get(batch110Id),
      'Verified batch #110 should be skipped by batch_id + SHA-256 on resume'
    );
    // Tampered batch #105 MUST be re-downloaded once
    assert.equal(
      backend.downloadRequestsByBatch.get(batch105Id),
      reqCountBeforeResume.get(batch105Id) + 1,
      'Tampered batch #105 should fail SHA-256 check and re-download cleanly'
    );

    // 5. Run real CLI binary a second time via child_process: must skip all 1,008 with 0 new downloads
    const cliRun = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['scripts/craftly-corpus.mjs', '--sync'], {
        env: {
          ...process.env,
          CRAFTLY_CORPUS_URL: apiUrl,
          CRAFTLY_CLI_KEY: apiKey,
          CRAFTLY_OUT_DIR: outDir,
          CRAFTLY_STATE_FILE: stateFile,
          CRAFTLY_LIMIT: '50',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk) => {
        stdout += chunk.toString();
      });
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
      });
      child.on('error', reject);
      child.on('close', (status) => resolve({ status, stdout, stderr }));
    });
    assert.equal(cliRun.status, 0, cliRun.stderr);
    const cliResult = JSON.parse(cliRun.stdout);
    assert.equal(cliResult.newly_downloaded, 0);
    assert.equal(cliResult.total_remembered_batches, 1008);

    // 6. Verify every published batch appears exactly once on disk as corpus_000001.zip .. corpus_001008.zip
    const diskFiles = fs.readdirSync(outDir).filter((f) => f.endsWith('.zip')).sort();
    assert.equal(diskFiles.length, 1008);
    const allPublished = backend.publishedRows('asc');
    assert.equal(allPublished.length, 1008);

    const seenBatchIds = new Set();
    for (let i = 0; i < allPublished.length; i++) {
      const row = allPublished[i];
      assert.equal(row.corpus_seq, i + 1);
      assert.ok(!seenBatchIds.has(row.batch_id));
      seenBatchIds.add(row.batch_id);

      const expectedName = formatSerialFilename(row.corpus_seq);
      assert.equal(diskFiles[i], expectedName);
      const diskBytes = fs.readFileSync(path.join(outDir, expectedName));
      assert.equal(sha256BufferHex(diskBytes), row.sha256);
      assert.equal(verifyZipBuffer(diskBytes), 1);
    }

    // Verify `latest` now points to concurrent upload #1008
    const latestAfter = await fetch(`${apiUrl}?action=latest`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    }).then((r) => r.json());
    assert.equal(latestAfter.corpus_seq, 1008);
    assert.equal(latestAfter.filename, 'corpus_001008.zip');

    // 7. Also verify deployed corpus-api (corpora + offset + has_more): interrupted restart + full sync + new upload!
    const restUrl = `http://127.0.0.1:${port}/functions/v1/corpus-api`;
    const restOutDir = path.join(tempRoot, 'rest_archives');
    const restStateFile = path.join(tempRoot, '.rest-synced.json');
    backend.failOnceForSerial = 120;
    await assert.rejects(() =>
      syncCorpus({ apiUrl: restUrl, apiKey, outDir: restOutDir, stateFile: restStateFile, limit: 100 })
    );
    const restIntState = JSON.parse(fs.readFileSync(restStateFile, 'utf8'));
    assert.equal(restIntState.offset, 100);
    await syncCorpus({ apiUrl: restUrl, apiKey, outDir: restOutDir, stateFile: restStateFile, limit: 100 });
    // Simulate new upload #1009 and re-sync via offset pagination
    backend.publishConcurrent({
      original_filename: 'new_upload_1009.zip',
      buffer: buildValidZipBuffer('doc_1009.txt', 'new-upload-1009-payload'),
    });
    const restFinal = await syncCorpus({
      apiUrl: restUrl,
      apiKey,
      outDir: restOutDir,
      stateFile: restStateFile,
      limit: 100,
    });
    assert.equal(restFinal.newly_downloaded, 1);
    assert.equal(restFinal.total_remembered_batches, 1009);
    assert.ok(fs.existsSync(path.join(restOutDir, 'corpus_001009.zip')));

    // 8. Verify composite keyset cursor pagination + unique local filenames when duplicate corpus_seq crosses page boundaries
    const dupBackend = new MockCorpusBackend();
    const dupIds = [
      crypto.randomUUID(),
      crypto.randomUUID(),
      crypto.randomUUID(),
      crypto.randomUUID(),
      crypto.randomUUID(),
    ];
    const dupSeqs = [1, 2, 2, 2, 3];
    for (let i = 0; i < dupIds.length; i++) {
      dupBackend.insertLegacyRaw({
        batch_id: dupIds[i],
        corpus_seq: dupSeqs[i],
        status: 'completed',
        created_at: new Date(baseTimeMs + i * 1000).toISOString(),
        original_filename: `dup_${i}.zip`,
        buffer: buildValidZipBuffer(`dup_${i}.txt`, `dup-payload-${dupIds[i]}`),
      });
    }
    const dupServer = dupBackend.createServer(apiKey);
    await new Promise((resolve) => dupServer.listen(0, '127.0.0.1', resolve));
    const dupPort = dupServer.address().port;
    const dupOutDir = path.join(tempRoot, 'dup_archives');
    const dupStateFile = path.join(tempRoot, '.dup-synced.json');
    try {
      const dupSync1 = await syncCorpus({
        apiUrl: `http://127.0.0.1:${dupPort}/functions/v1/corpus-cli`,
        apiKey,
        outDir: dupOutDir,
        stateFile: dupStateFile,
        limit: 2, // Splits corpus_seq=2 across pages 1, 2, and 3
      });
      assert.equal(dupSync1.newly_downloaded, 5);
      assert.equal(dupSync1.total_remembered_batches, 5);
      const dupDiskFiles = fs.readdirSync(dupOutDir).filter((f) => f.endsWith('.zip')).sort();
      assert.equal(dupDiskFiles.length, 5, 'Duplicate corpus_seq must not overwrite files on disk');

      const dupSync2 = await syncCorpus({
        apiUrl: `http://127.0.0.1:${dupPort}/functions/v1/corpus-cli`,
        apiKey,
        outDir: dupOutDir,
        stateFile: dupStateFile,
        limit: 2,
      });
      assert.equal(dupSync2.newly_downloaded, 0);
      assert.equal(dupSync2.total_remembered_batches, 5);

      // Re-scan from start with verified_batches intact: must skip all 5 (including duplicate seqs)
      const dupSaved = JSON.parse(fs.readFileSync(dupStateFile, 'utf8'));
      fs.writeFileSync(dupStateFile, JSON.stringify({ ...dupSaved, cursor: null, offset: 0 }, null, 2));
      const dupSync3 = await syncCorpus({
        apiUrl: `http://127.0.0.1:${dupPort}/functions/v1/corpus-cli`,
        apiKey,
        outDir: dupOutDir,
        stateFile: dupStateFile,
        limit: 2,
      });
      assert.equal(dupSync3.newly_downloaded, 0);
      assert.equal(dupSync3.skipped_verified, 5);
      assert.equal(dupSync3.total_remembered_batches, 5);

      // 9. Verify a missing storage blob (404 storage_object_not_found) is skipped cleanly without aborting remaining items
      dupBackend.blobs.delete(dupIds[1]);
      const missingOutDir = path.join(tempRoot, 'missing_blob_archives');
      const missingStateFile = path.join(tempRoot, '.missing-synced.json');
      const missingSync = await syncCorpus({
        apiUrl: `http://127.0.0.1:${dupPort}/functions/v1/corpus-cli`,
        apiKey,
        outDir: missingOutDir,
        stateFile: missingStateFile,
        limit: 2,
      });
      assert.equal(missingSync.newly_downloaded, 4);
      assert.equal(missingSync.missing_count, 1);
      assert.equal(missingSync.missing_items[0].batch_id, dupIds[1]);
      assert.equal(missingSync.total_remembered_batches, 4);
      assert.equal(fs.readdirSync(missingOutDir).filter((f) => f.endsWith('.zip')).length, 4);
    } finally {
      dupServer.close();
    }

    // 10. Verify zero-full-scan slice reconcile (limit=1 default / max 5, cursor/offset continuation, deferral, timeout)
    const reconcileBundle = path.join(tempRoot, 'reconcile.mjs');
    await esbuild({
      entryPoints: [path.resolve('supabase/functions/corpus-upload/reconcile.ts')],
      outfile: reconcileBundle,
      bundle: true,
      format: 'esm',
      platform: 'neutral',
      target: 'node20',
    });
    const reconcileMod = await import(pathToFileURL(reconcileBundle).href);
    assert.equal(reconcileMod.clampReconcileLimit(undefined), 1);
    assert.equal(reconcileMod.clampReconcileLimit(100), 5);

    const makeMockUpload = (seq, sizeOverride) => {
      const buf = buildValidZipBuffer(`case_${seq}.txt`, `payload-${seq}`);
      return {
        row: {
          id: crypto.randomUUID(),
          batch_id: crypto.randomUUID(),
          uploaded_by: crypto.randomUUID(),
          original_filename: `corpus_${seq}.zip`,
          storage_path: `user/${seq}.zip`,
          sha256: sha256BufferHex(buf),
          corpus_seq: seq,
          dataset_name: 'default-corpus',
          model_version: 'v1.0',
          file_size_bytes: sizeOverride ?? buf.length,
          status: 'queued',
          created_at: new Date(baseTimeMs + seq * 1000).toISOString(),
        },
        bytes: buf,
      };
    };

    const mockItems = [
      makeMockUpload(10),
      makeMockUpload(11), // missing blob
      makeMockUpload(12, 10_000_000), // oversized -> deferred without downloading
      makeMockUpload(13),
      makeMockUpload(14),
    ];
    const indexedStore = [];
    const bytesByPath = new Map(mockItems.map((m) => [m.row.storage_path, m.bytes]));
    bytesByPath.delete(mockItems[1].row.storage_path);
    const downloadedPaths = [];

    const mockScreen = async (rawBytes) => {
      const sha = sha256BufferHex(Buffer.from(rawBytes));
      const matched = mockItems.find((m) => m.row.sha256 === sha);
      return {
        batch_id: `screened_${matched.row.corpus_seq}`,
        source_sha256: sha,
        candidate_sha256: sha,
        repaired_bytes: new Uint8Array(0),
        projection_hash: sha,
        case_count: 1,
        role_row_count: 1,
        events: [],
        cases: [],
        role_pairs: [],
        defects: [],
      };
    };

    // Simulate slice-only cursor continuation with limit=1 (default)
    const sliceBatches = [];
    let recCursor = null;
    while (true) {
      const decoded = recCursor ? reconcileMod.decodeReconcileCursor(recCursor) : null;
      const unindexedRows = mockItems
        .map((m) => m.row)
        .filter((r) => !indexedStore.some((b) => b.published_corpus_seq === r.corpus_seq))
        .filter((r) => !decoded || r.corpus_seq > decoded.s);
      const candidateBatch = unindexedRows.slice(0, 1);
      const hasMoreAfterBatch = unindexedRows.length > 1;

      const res = await reconcileMod.runBoundedReconcile(
        {
          candidateBatch,
          hasMoreAfterBatch,
          totalUnindexedBefore: unindexedRows.length + (decoded ? sliceBatches.reduce((acc, b) => acc + b.errors.length + b.deferred.length, 0) : 0),
          indexedCountBefore: indexedStore.length,
          adapter: {
            downloadArchive: async (storagePath) => {
              downloadedPaths.push(storagePath);
              const b = bytesByPath.get(storagePath);
              return b ? { bytes: new Uint8Array(b) } : { bytes: null, error: 'Object not found' };
            },
            commitBaseline: async (payload) => {
              indexedStore.push({
                batch_id: payload.batch_id,
                published_corpus_seq: payload.published_corpus_seq,
              });
              return { ok: true, idempotent: false };
            },
            saveReconciliationState: async () => {},
          },
        },
        { cursor: recCursor, screenFn: mockScreen } // omitted limit -> defaults to 1
      );
      sliceBatches.push(res);
      if (!res.has_more) break;
      recCursor = res.next_cursor;
    }

    assert.equal(sliceBatches.length, 5);
    assert.equal(sliceBatches[0].limit, 1);
    assert.equal(sliceBatches[0].reconciled_count, 1);
    assert.equal(sliceBatches[1].errors.length, 1);
    assert.equal(sliceBatches[2].deferred_count, 1);
    assert.ok(!downloadedPaths.includes(mockItems[2].row.storage_path), 'Oversized item must be deferred before download');
    assert.equal(sliceBatches[4].has_more, false);
    assert.equal(indexedStore.length, 3);

    // Per-item timeout deferral + hard handler budget early exit
    const slowItems = Array.from({ length: 4 }, (_, idx) => makeMockUpload(idx + 201));
    const slowBytes = new Map(slowItems.map((m) => [m.row.storage_path, m.bytes]));
    const hangRes = await reconcileMod.runBoundedReconcile(
      {
        candidateBatch: [slowItems[0].row],
        hasMoreAfterBatch: true,
        totalUnindexedBefore: 4,
        indexedCountBefore: 0,
        adapter: {
          downloadArchive: () => new Promise(() => {}), // simulates stalled download
          commitBaseline: async () => ({ ok: true }),
          saveReconciliationState: async () => {},
        },
      },
      { limit: 1, perItemBudgetMs: 35, budgetMs: 500 }
    );
    assert.equal(hangRes.deferred_count, 1);
    assert.equal(hangRes.has_more, true);

    let fakeClock = 1000;
    const timedRes = await reconcileMod.runBoundedReconcile(
      {
        candidateBatch: slowItems.map((m) => m.row),
        hasMoreAfterBatch: false,
        totalUnindexedBefore: 4,
        indexedCountBefore: 0,
        adapter: {
          downloadArchive: async (p) => {
            fakeClock += 150;
            return { bytes: new Uint8Array(slowBytes.get(p)) };
          },
          commitBaseline: async () => ({ ok: true, idempotent: false }),
          saveReconciliationState: async () => {},
        },
      },
      {
        limit: 5,
        offset: 0,
        budgetMs: 250,
        now: () => fakeClock,
        screenFn: async (rawBytes) => {
          const sha = sha256BufferHex(Buffer.from(rawBytes));
          return {
            batch_id: `off_${sha.slice(0, 8)}`,
            source_sha256: sha,
            candidate_sha256: sha,
            repaired_bytes: new Uint8Array(0),
            projection_hash: sha,
            case_count: 1,
            role_row_count: 1,
            events: [],
            cases: [],
            role_pairs: [],
            defects: [],
          };
        },
      }
    );
    assert.equal(timedRes.timed_out_early, true);
    assert.equal(timedRes.processed_count, 2);
    assert.equal(timedRes.reconciled_count, 2);
    assert.equal(timedRes.has_more, true);
    assert.equal(timedRes.next_offset, 0);

    // 11. Verify static_worker readZipMembers (>128KB deflated member) does not deadlock Web Streams
    const workerBundle = path.join(tempRoot, 'static_worker.mjs');
    await esbuild({
      entryPoints: [path.resolve('supabase/functions/corpus-upload/static_worker.ts')],
      outfile: workerBundle,
      bundle: true,
      format: 'esm',
      platform: 'neutral',
      target: 'node20',
    });
    const workerMod = await import(pathToFileURL(workerBundle).href);

    // Legacy baseline fallback test for historical pre-gate ZIP archives during reconcile
    const legacyZip = await workerMod.buildCanonicalZip(
      new Map([['CASES.jsonl', new TextEncoder().encode('{"case_id":"legacy-1"}\n')]])
    );
    const legacyRow = makeMockUpload(9999);
    legacyRow.row.sha256 = sha256BufferHex(Buffer.from(legacyZip));
    const legacyCommitted = [];
    const legacyBaselineRes = await reconcileMod.runBoundedReconcile(
      {
        candidateBatch: [legacyRow.row],
        hasMoreAfterBatch: false,
        totalUnindexedBefore: 1,
        indexedCountBefore: 0,
        adapter: {
          downloadArchive: async () => ({ bytes: legacyZip }),
          commitBaseline: async (payload) => {
            legacyCommitted.push(payload);
            return { ok: true, idempotent: false };
          },
          saveReconciliationState: async () => {},
        },
      },
      { limit: 1, allowLegacyBaseline: true }
    );
    assert.deepEqual(legacyBaselineRes.errors, []);
    assert.equal(legacyBaselineRes.reconciled_count, 1);
    assert.equal(legacyCommitted[0]?.batch_id, legacyRow.row.batch_id);
    assert.equal(legacyCommitted[0]?.mode, 'baseline');
    const bigPayload = 'A123456789'.repeat(16000); // 160 KB > 64 KB Web Stream buffer
    const bigMembers = {
      'MANIFEST.json': JSON.stringify({ batch_id: 'big_1', partition: 'train', track: 'office' }),
      'CASES.jsonl': bigPayload,
      'ROLE-CANDIDATES.jsonl': '{"id":"r1"}\n',
      'coverage.json': '{}',
    };
    const localParts = [];
    const cdParts = [];
    let zipOff = 0;
    for (const [entryName, text] of Object.entries(bigMembers)) {
      const nBuf = Buffer.from(entryName, 'utf8');
      const rBuf = Buffer.from(text, 'utf8');
      const cBuf = zlib.deflateRawSync(rBuf);
      const cCrc = crc32(rBuf);
      const lfh = Buffer.alloc(30 + nBuf.length);
      lfh.writeUInt32LE(0x04034b50, 0);
      lfh.writeUInt16LE(20, 4);
      lfh.writeUInt16LE(8, 8);
      lfh.writeUInt32LE(cCrc, 14);
      lfh.writeUInt32LE(cBuf.length, 18);
      lfh.writeUInt32LE(rBuf.length, 22);
      lfh.writeUInt16LE(nBuf.length, 26);
      nBuf.copy(lfh, 30);
      const cd = Buffer.alloc(46 + nBuf.length);
      cd.writeUInt32LE(0x02014b50, 0);
      cd.writeUInt16LE(20, 4);
      cd.writeUInt16LE(20, 6);
      cd.writeUInt16LE(8, 10);
      cd.writeUInt32LE(cCrc, 16);
      cd.writeUInt32LE(cBuf.length, 20);
      cd.writeUInt32LE(rBuf.length, 24);
      cd.writeUInt16LE(nBuf.length, 28);
      cd.writeUInt32LE(zipOff, 42);
      nBuf.copy(cd, 46);
      localParts.push(lfh, cBuf);
      cdParts.push(cd);
      zipOff += lfh.length + cBuf.length;
    }
    const cdAll = Buffer.concat(cdParts);
    const bigEocd = Buffer.alloc(22);
    bigEocd.writeUInt32LE(0x06054b50, 0);
    bigEocd.writeUInt16LE(4, 8);
    bigEocd.writeUInt16LE(4, 10);
    bigEocd.writeUInt32LE(cdAll.length, 12);
    bigEocd.writeUInt32LE(zipOff, 16);
    const bigZip = new Uint8Array(Buffer.concat([...localParts, cdAll, bigEocd]));
    const { members } = await workerMod.readZipMembers(bigZip, 32 << 20);
    assert.equal(members.get('CASES.jsonl').length, bigPayload.length);

    // 12. Verify UploadZone SHA-256 content-hash deduplication (same filename != duplicate if bytes differ)
    const dedupeBundle = path.join(tempRoot, 'uploadDedupe.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/lib/uploadDedupe.ts')],
      outfile: dedupeBundle,
      bundle: true,
      format: 'esm',
      platform: 'neutral',
      target: 'node20',
    });
    const dedupeMod = await import(pathToFileURL(dedupeBundle).href);
    const zip50a = buildValidZipBuffer('a.txt', 'distinct-content-50-a');
    const zip50b = buildValidZipBuffer('a.txt', 'distinct-content-50-b');
    const sha50a = await dedupeMod.computeBytesSha256Hex(zip50a);
    const sha50b = await dedupeMod.computeBytesSha256Hex(zip50b);
    assert.equal(sha50a, sha256BufferHex(zip50a));
    assert.notEqual(sha50a, sha50b);

    assert.equal(dedupeMod.MAX_UPLOAD_ZIP_BYTES, 5242880);
    const zip120kb = buildValidZipBuffer('mid.txt', 'mid-120kb-corpus');
    const zip5mb = buildValidZipBuffer('max.txt', 'exact-5mb-corpus');
    const zipOver5mb = buildValidZipBuffer('over.txt', 'over-5mb-corpus');
    const sha120kb = await dedupeMod.computeBytesSha256Hex(zip120kb);
    const sha5mb = await dedupeMod.computeBytesSha256Hex(zip5mb);
    const shaOver5mb = await dedupeMod.computeBytesSha256Hex(zipOver5mb);

    const classified = dedupeMod.classifyIncomingFilesByHash(
      [
        { id: '1', file: zip50a, name: 'corpus (50).zip', size: zip50a.length, type: 'application/zip', sha256: sha50a },
        { id: '2', file: zip50b, name: 'corpus (50).zip', size: zip50b.length, type: 'application/zip', sha256: sha50b },
        { id: '3', file: zip50a, name: 'corpus (53).zip', size: zip50a.length, type: 'application/zip', sha256: sha50a },
        { id: '4', file: zip120kb, name: 'corpus_120kb.zip', size: 122880, type: 'application/zip', sha256: sha120kb },
        { id: '5', file: zip5mb, name: 'corpus_5mb.zip', size: 5242880, type: 'application/zip', sha256: sha5mb },
        { id: '6', file: zipOver5mb, name: 'corpus_over_5mb.zip', size: 5242881, type: 'application/zip', sha256: shaOver5mb },
      ],
      []
    );
    assert.equal(classified[0].status, 'queued');
    assert.equal(classified[1].status, 'queued');
    assert.equal(classified[2].status, 'skipped_duplicate');
    assert.equal(classified[2].reason, 'Duplicate file content (SHA-256)');
    assert.equal(classified[3].status, 'queued');
    assert.equal(classified[4].status, 'queued');
    assert.equal(classified[5].status, 'rejected_size');
    assert.match(classified[5].reason, /^Archive is 5120\.0 KB; .* Split the cases into two ZIPs\.$/);

    assert.equal(dedupeMod.classifyUniqueViolationError('duplicate key value violates unique constraint "corpus_uploads_batch_id_key"').status, 'failed');
    assert.equal(dedupeMod.classifyUniqueViolationError('duplicate key value violates unique constraint "uq_original_filename"').status, 'skipped_duplicate');

    // 13. Verify contributor filtering, Select All / single selection, and 500-item chunked delete helper
    const bulkDeleteBundle = path.join(tempRoot, 'bulkDelete.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/lib/bulkDelete.ts')],
      outfile: bulkDeleteBundle,
      bundle: true,
      format: 'esm',
      platform: 'neutral',
      target: 'node20',
    });
    const bulkMod = await import(pathToFileURL(bulkDeleteBundle).href);

    const contribA = '11111111-1111-4111-8111-111111111111';
    const contribB = '22222222-2222-4222-8222-222222222222';
    const syntheticUploads = [
      ...Array.from({ length: 500 }, (_, i) => ({
        id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
        corpus_seq: i + 1,
        batch_id: `aaaaaaaa-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
        uploaded_by: contribA,
        original_filename: `corpus_${i + 1}.zip`,
        storage_path: `${contribA}/corpus_${i + 1}.zip`,
        file_size_bytes: 50000 + i,
        sha256: `sha_a_${i + 1}`,
        mime_type: 'application/zip',
        dataset_name: 'default-corpus',
        model_version: 'v1.0',
        status: 'queued',
        created_at: '2026-12-03T00:00:00Z',
        uploader_profile: {
          id: contribA,
          email: 'mahin@example.com',
          full_name: 'Mushfiqur Rahman',
          role: 'contributor',
        },
      })),
      {
        id: '99999999-9999-4999-8999-999999999999',
        corpus_seq: 501,
        batch_id: 'bbbbbbbb-0000-4000-8000-000000000501',
        uploaded_by: contribB,
        original_filename: 'other_user.zip',
        storage_path: `${contribB}/other_user.zip`,
        file_size_bytes: 42000,
        sha256: 'sha_b_1',
        mime_type: 'application/zip',
        dataset_name: 'default-corpus',
        model_version: 'v1.0',
        status: 'queued',
        created_at: '2026-12-03T00:00:00Z',
        uploader_profile: {
          id: contribB,
          email: 'other@example.com',
          full_name: 'Other Contributor',
          role: 'contributor',
        },
      },
    ];

    const byEmail = bulkMod.filterUploadsForTable(syntheticUploads, {
      searchQuery: 'mahin@example.com',
      contributorIdFilter: 'all',
      statusFilter: 'all',
      datasetFilter: 'all',
    });
    assert.equal(byEmail.length, 500);

    const byUserId = bulkMod.filterUploadsForTable(syntheticUploads, {
      searchQuery: contribB,
      contributorIdFilter: 'all',
      statusFilter: 'all',
      datasetFilter: 'all',
    });
    assert.equal(byUserId.length, 1);

    const visibleIds = byEmail.map((u) => u.id);
    let selected = bulkMod.toggleSelectAllVisible(new Set(), visibleIds);
    assert.equal(selected.size, 500);
    assert.equal(bulkMod.areAllVisibleSelected(selected, visibleIds), true);

    selected = bulkMod.toggleSingleSelection(selected, visibleIds[0]);
    assert.equal(selected.size, 499);
    assert.equal(bulkMod.areAllVisibleSelected(selected, visibleIds), false);

    selected = bulkMod.toggleSingleSelection(selected, visibleIds[0]);
    assert.equal(selected.size, 500);

    const chunks500 = bulkMod.chunkIds(Array.from(selected), 25);
    assert.equal(chunks500.length, 20);
    assert.equal(chunks500[0].length, 25);

    const failTarget = visibleIds[17];
    const progressSnapshots = [];
    const chunkedSummary = await bulkMod.runChunkedDelete(
      Array.from(selected),
      async (chunk) => {
        const failedIds = chunk.includes(failTarget) ? [failTarget] : [];
        const deletedIds = chunk.filter((id) => id !== failTarget);
        return {
          ok: failedIds.length === 0,
          deletedIds,
          failedIds,
          storageDeletedCount: deletedIds.length,
          dbDeletedCount: deletedIds.length,
          indexBatchesDeletedCount: deletedIds.length,
          errors: failedIds.map((id) => ({ id, reason: 'Simulated storage error' })),
        };
      },
      {
        chunkSize: 25,
        onChunkComplete: (_chunkDeleted, progress) => progressSnapshots.push(progress),
      }
    );
    assert.equal(chunkedSummary.deletedIds.length, 499);
    assert.deepEqual(chunkedSummary.failedIds, [failTarget]);
    assert.equal(chunkedSummary.storageDeletedCount, 499);
    assert.equal(chunkedSummary.dbDeletedCount, 499);
    assert.equal(progressSnapshots.at(-1).processed, 500);

    // Verify runChunkedDelete supports AbortSignal cancellation cleanly without failing remaining chunks
    const cancelController = new AbortController();
    let cancelBatchCalls = 0;
    const cancelSummary = await bulkMod.runChunkedDelete(
      Array.from(selected).slice(0, 75),
      async (chunk) => {
        cancelBatchCalls += 1;
        if (cancelBatchCalls === 1) {
          cancelController.abort();
        }
        return {
          ok: true,
          deletedIds: chunk,
          failedIds: [],
          storageDeletedCount: chunk.length,
          dbDeletedCount: chunk.length,
          indexBatchesDeletedCount: chunk.length,
          errors: [],
        };
      },
      { chunkSize: 25, signal: cancelController.signal }
    );
    assert.equal(cancelSummary.cancelled, true);
    assert.equal(cancelSummary.ok, false);
    assert.equal(cancelBatchCalls, 1);
    assert.equal(cancelSummary.deletedIds.length, 25);
    assert.equal(cancelSummary.failedIds.length, 0);

    // 14. Verify Edge Function delete_handler.ts (auth, 404 tolerance, partial storage failure isolation)
    const deleteHandlerBundle = path.join(tempRoot, 'delete_handler.mjs');
    await esbuild({
      entryPoints: [path.resolve('supabase/functions/corpus-upload/delete_handler.ts')],
      outfile: deleteHandlerBundle,
      bundle: true,
      format: 'esm',
      platform: 'neutral',
      target: 'node20',
    });
    const deleteMod = await import(pathToFileURL(deleteHandlerBundle).href);

    const mockRows = [
      { id: '11111111-1111-4111-8111-111111111101', uploaded_by: contribA, storage_path: `${contribA}/a1.zip` },
      { id: '11111111-1111-4111-8111-111111111102', uploaded_by: contribA, storage_path: `${contribA}/missing404.zip` },
      { id: '11111111-1111-4111-8111-111111111103', uploaded_by: contribA, storage_path: `${contribA}/boom.zip` },
      { id: '22222222-2222-4222-8222-222222222201', uploaded_by: contribB, storage_path: `${contribB}/b1.zip` },
    ];
    let dbDeletedRecorded = [];
    const mockAdapter = {
      async fetchTargetUploads(ids) {
        return mockRows.filter((r) => ids.includes(r.id));
      },
      async removeStorageObjects(paths) {
        if (paths.length > 1 && paths.some((p) => p.endsWith('boom.zip'))) {
          return { removedCount: 0, error: 'Batch storage failure' };
        }
        if (paths[0].endsWith('boom.zip')) {
          return { removedCount: 0, error: 'Permission denied on object' };
        }
        if (paths[0].endsWith('missing404.zip')) {
          return { removedCount: 0, error: 'Object not found (404)' };
        }
        return { removedCount: paths.length, error: null };
      },
      async deleteDbUploads(ids) {
        dbDeletedRecorded = ids;
        return { deletedIds: ids, dbDeletedCount: ids.length, indexBatchesDeletedCount: ids.length };
      },
    };

    // A storage object still referenced by a surviving row is never removed
    {
      const removedPaths = [];
      const deletedDbIds = [];
      const sharedAdapter = {
        async fetchTargetUploads(ids) {
          return [{ id: ids[0], uploaded_by: contribA, storage_path: `${contribA}/corpus_000042.zip` }];
        },
        async findPathsHeldByOtherRows(paths) {
          return new Set(paths); // another active row owns the same slot
        },
        async removeStorageObjects(paths) {
          removedPaths.push(...paths);
          return { removedCount: paths.length, error: null };
        },
        async deleteDbUploads(ids) {
          deletedDbIds.push(...ids);
          return { deletedIds: ids, dbDeletedCount: ids.length, indexBatchesDeletedCount: 0 };
        },
      };
      const sharedRes = await deleteMod.runBatchDeleteUploads(sharedAdapter, {
        uploadIds: ['11111111-1111-4111-8111-111111111109'],
        callerUserId: contribA,
        isAdmin: true,
      });
      assert.equal(sharedRes.httpStatus, 200);
      assert.equal(removedPaths.length, 0, 'shared storage object must survive delete');
      assert.equal(deletedDbIds.length, 1);

      const unverifiedAdapter = { ...sharedAdapter, async findPathsHeldByOtherRows() { return null; } };
      const unverifiedRes = await deleteMod.runBatchDeleteUploads(unverifiedAdapter, {
        uploadIds: ['11111111-1111-4111-8111-111111111109'],
        callerUserId: contribA,
        isAdmin: true,
      });
      assert.equal(unverifiedRes.body.failedIds.length, 1);
      assert.equal(removedPaths.length, 0, 'no storage removal when ownership cannot be verified');
    }

    // Non-admin cannot delete ANY upload (neither another user's nor their own)
    const forbiddenDel = await deleteMod.runBatchDeleteUploads(mockAdapter, {
      uploadIds: ['22222222-2222-4222-8222-222222222201'],
      callerUserId: contribA,
      isAdmin: false,
    });
    assert.equal(forbiddenDel.httpStatus, 403);
    assert.equal(dbDeletedRecorded.length, 0);

    const forbiddenOwnDel = await deleteMod.runBatchDeleteUploads(mockAdapter, {
      uploadIds: ['11111111-1111-4111-8111-111111111101'],
      callerUserId: contribA,
      isAdmin: false,
    });
    assert.equal(forbiddenOwnDel.httpStatus, 403);
    assert.equal(dbDeletedRecorded.length, 0);

    // Admin batch delete isolates boom.zip, tolerates 404 on missing404.zip, and treats already-deleted ID idempotently
    const adminDel = await deleteMod.runBatchDeleteUploads(mockAdapter, {
      uploadIds: [
        '11111111-1111-4111-8111-111111111101',
        '11111111-1111-4111-8111-111111111102',
        '11111111-1111-4111-8111-111111111103',
        '33333333-3333-4333-8333-333333333333',
      ],
      callerUserId: contribB,
      isAdmin: true,
    });
    assert.equal(adminDel.httpStatus, 200);
    assert.equal(adminDel.body.ok, false);
    assert.deepEqual(adminDel.body.failedIds, ['11111111-1111-4111-8111-111111111103']);
    assert.equal(adminDel.body.dbDeletedCount, 2);
    assert.equal(adminDel.body.storageDeletedCount, 1);
    assert.equal(adminDel.body.deletedIds.includes('11111111-1111-4111-8111-111111111101'), true);
    assert.equal(adminDel.body.deletedIds.includes('11111111-1111-4111-8111-111111111102'), true);
    assert.equal(adminDel.body.deletedIds.includes('33333333-3333-4333-8333-333333333333'), true);

    // 15. Verify owner-scoped re-copyable CLI keys & strict cross-admin isolation
    const cliKeysBundle = path.join(tempRoot, 'cli_keys_handler.mjs');
    await esbuild({
      entryPoints: [path.resolve('supabase/functions/corpus-upload/cli_keys_handler.ts')],
      outfile: cliKeysBundle,
      bundle: true,
      format: 'esm',
      platform: 'neutral',
      target: 'node20',
    });
    const cliKeysMod = await import(pathToFileURL(cliKeysBundle).href);

    const adminA = 'aaaa1111-1111-4111-8111-111111111111';
    const adminB = 'bbbb2222-2222-4222-8222-222222222222';
    const legacyKeyId = 'cccc3333-3333-4333-8333-333333333333';
    const testSecretSeed = 'test-service-role-vault-seed';
    const storedKeys = [
      {
        id: legacyKeyId,
        name: 'Legacy Admin B Key',
        key_prefix: 'cfk_live_legacy0',
        key_hash: 'legacyhash',
        created_by: adminB,
        is_active: true,
        last_used_at: null,
        expires_at: null,
        created_at: '2026-12-01T00:00:00Z',
      },
    ];
    const storedSecrets = new Map();
    let seqKeyNum = 1;
    const mockCliAdapter = {
      async listKeys() {
        return storedKeys.map(({ key_hash: _ignored, ...rest }) => rest);
      },
      async listOwnerSecretKeyIds(ownerId) {
        return Array.from(storedSecrets.entries())
          .filter(([, v]) => v.created_by === ownerId)
          .map(([k]) => k);
      },
      async getOwnerDirectory(ownerIds) {
        const m = new Map();
        for (const id of ownerIds) {
          m.set(id, {
            full_name: id === adminA ? 'Admin Alpha' : 'Admin Beta',
            email: id === adminA ? 'alpha@example.com' : 'beta@example.com',
          });
        }
        return m;
      },
      async insertKey(p) {
        const row = {
          id: `dddd4444-4444-4444-8444-${String(seqKeyNum++).padStart(12, '0')}`,
          scope: p.scope,
          name: p.name,
          key_prefix: p.key_prefix,
          key_hash: p.key_hash,
          created_by: p.created_by,
          is_active: true,
          last_used_at: null,
          expires_at: null,
          created_at: '2026-12-03T01:00:00Z',
        };
        storedKeys.unshift(row);
        const { key_hash: _ignored, ...rest } = row;
        return rest;
      },
      async insertKeySecret(p) {
        storedSecrets.set(p.key_id, {
          created_by: p.created_by,
          encrypted_token: p.encrypted_token,
        });
      },
      async getKeyById(keyId) {
        const found = storedKeys.find((k) => k.id === keyId);
        if (!found) return null;
        const { key_hash: _ignored, ...rest } = found;
        return rest;
      },
      async getEncryptedToken(keyId, ownerId) {
        const sec = storedSecrets.get(keyId);
        if (!sec || sec.created_by !== ownerId) return null;
        return sec.encrypted_token;
      },
      async revokeKey(keyId) {
        const found = storedKeys.find((k) => k.id === keyId);
        if (found) found.is_active = false;
        return Boolean(found);
      },
      async deleteKey(keyId) {
        const idx = storedKeys.findIndex((k) => k.id === keyId);
        if (idx >= 0) storedKeys.splice(idx, 1);
        storedSecrets.delete(keyId);
        return idx >= 0;
      },
    };

    // Admin A generates a key -> encrypted vault stores ciphertext (not plaintext), hash validates
    const createdA = await cliKeysMod.createAdminCliKey(mockCliAdapter, {
      callerUserId: adminA,
      isAdmin: true,
      name: 'Admin A Key',
      secretSeed: testSecretSeed,
    });
    assert.equal(createdA.httpStatus, 201);
    assert.equal(createdA.body.token.startsWith('cfk_live_'), true);
    assert.equal(createdA.body.key.is_owner, true);
    assert.equal(createdA.body.key.can_copy, true);
    assert.notEqual(
      storedSecrets.get(createdA.body.key.id).encrypted_token,
      createdA.body.token
    );

    // Admin A list sees own key copyable + Admin B's legacy key locked, with no raw secret exposed
    const listA = await cliKeysMod.listAdminCliKeys(mockCliAdapter, {
      callerUserId: adminA,
      isAdmin: true,
    });
    assert.equal(listA.httpStatus, 200);
    assert.equal(listA.body.keys.length, 2);
    const listItemA = listA.body.keys.find((k) => k.id === createdA.body.key.id);
    const listItemB = listA.body.keys.find((k) => k.id === legacyKeyId);
    assert.equal(listItemA.is_owner, true);
    assert.equal(listItemA.can_copy, true);
    assert.equal(listItemB.is_owner, false);
    assert.equal(listItemB.can_copy, false);
    assert.equal('token' in listItemA, false);

    // Owner Admin A can re-copy their own key
    const recopyA = await cliKeysMod.copyOwnedCliKey(mockCliAdapter, {
      callerUserId: adminA,
      isAdmin: true,
      keyId: createdA.body.key.id,
      secretSeed: testSecretSeed,
    });
    assert.equal(recopyA.httpStatus, 200);
    assert.equal(recopyA.body.token, createdA.body.token);

    // Cross-admin Admin B is blocked (403) from copying Admin A's key
    const listB = await cliKeysMod.listAdminCliKeys(mockCliAdapter, {
      callerUserId: adminB,
      isAdmin: true,
    });
    const listAForB = listB.body.keys.find((k) => k.id === createdA.body.key.id);
    assert.equal(listAForB.is_owner, false);
    assert.equal(listAForB.can_copy, false);

    const crossCopyAttempt = await cliKeysMod.copyOwnedCliKey(mockCliAdapter, {
      callerUserId: adminB,
      isAdmin: true,
      keyId: createdA.body.key.id,
      secretSeed: testSecretSeed,
    });
    assert.equal(crossCopyAttempt.httpStatus, 403);

    // Legacy key without stored encrypted secret returns 404 even for its owner
    const legacyCopy = await cliKeysMod.copyOwnedCliKey(mockCliAdapter, {
      callerUserId: adminB,
      isAdmin: true,
      keyId: legacyKeyId,
      secretSeed: testSecretSeed,
    });
    assert.equal(legacyCopy.httpStatus, 404);

    // A contributor lists only their own keys and can create upload keys only (at most 5 active)
    const contributorC = 'eeee5555-5555-4555-8555-555555555555';
    const noAdminScope = await cliKeysMod.createAdminCliKey(mockCliAdapter, {
      callerUserId: contributorC, isAdmin: false, name: 'C', secretSeed: testSecretSeed, scope: 'admin',
    });
    assert.equal(noAdminScope.httpStatus, 403);
    const uploadKey = await cliKeysMod.createAdminCliKey(mockCliAdapter, {
      callerUserId: contributorC, isAdmin: false, name: 'C upload', secretSeed: testSecretSeed,
    });
    assert.equal(uploadKey.httpStatus, 201);
    assert.equal(storedKeys.find((k) => k.id === uploadKey.body.key.id).scope, 'upload');
    assert.equal(storedKeys.find((k) => k.id === createdA.body.key.id).scope, 'admin', 'admin keys default to admin scope');
    const nonAdminList = await cliKeysMod.listAdminCliKeys(mockCliAdapter, { callerUserId: contributorC, isAdmin: false });
    assert.equal(nonAdminList.httpStatus, 200);
    assert.deepEqual(nonAdminList.body.keys.map((k) => k.id), [uploadKey.body.key.id], 'contributors see only their own keys');
    for (let i = 0; i < 4; i++) {
      assert.equal((await cliKeysMod.createAdminCliKey(mockCliAdapter, { callerUserId: contributorC, isAdmin: false, name: `C${i}`, secretSeed: testSecretSeed })).httpStatus, 201);
    }
    assert.equal((await cliKeysMod.createAdminCliKey(mockCliAdapter, { callerUserId: contributorC, isAdmin: false, name: 'C6', secretSeed: testSecretSeed })).httpStatus, 429);
    const contributorCrossRevoke = await cliKeysMod.revokeOwnedCliKey(mockCliAdapter, { callerUserId: contributorC, isAdmin: false, keyId: createdA.body.key.id });
    assert.equal(contributorCrossRevoke.httpStatus, 403, 'a contributor cannot touch an admin key');
    assert.equal((await cliKeysMod.revokeOwnedCliKey(mockCliAdapter, { callerUserId: contributorC, isAdmin: false, keyId: uploadKey.body.key.id })).httpStatus, 200);
    const adminUpload = await cliKeysMod.createAdminCliKey(mockCliAdapter, { callerUserId: adminA, isAdmin: true, name: 'A upload', secretSeed: testSecretSeed, scope: 'upload' });
    assert.equal(storedKeys.find((k) => k.id === adminUpload.body.key.id).scope, 'upload');

    // Cross-admin revoke & delete are blocked (403); owner revoke & delete succeed (200)
    const crossRevoke = await cliKeysMod.revokeOwnedCliKey(mockCliAdapter, {
      callerUserId: adminB,
      isAdmin: true,
      keyId: createdA.body.key.id,
    });
    assert.equal(crossRevoke.httpStatus, 403);

    const crossDelete = await cliKeysMod.deleteOwnedCliKey(mockCliAdapter, {
      callerUserId: adminB,
      isAdmin: true,
      keyId: createdA.body.key.id,
    });
    assert.equal(crossDelete.httpStatus, 403);

    const ownerRevoke = await cliKeysMod.revokeOwnedCliKey(mockCliAdapter, {
      callerUserId: adminA,
      isAdmin: true,
      keyId: createdA.body.key.id,
    });
    assert.equal(ownerRevoke.httpStatus, 200);
    assert.equal(ownerRevoke.body.is_active, false);

    const ownerDelete = await cliKeysMod.deleteOwnedCliKey(mockCliAdapter, {
      callerUserId: adminA,
      isAdmin: true,
      keyId: createdA.body.key.id,
    });
    assert.equal(ownerDelete.httpStatus, 200);
    assert.equal(storedKeys.some((k) => k.id === createdA.body.key.id), false);
    assert.equal(storedSecrets.has(createdA.body.key.id), false);

    // ------------------------------------------------------------------
    // Scenario 16: Quality & Augmentation Audit + UploadsTable UI checks
    // ------------------------------------------------------------------
    const uiTableSrc = readUploadsModuleBundle();
    assert.equal(uiTableSrc.includes('60-second cryptographic signed URLs'), false);
    assert.equal(uiTableSrc.includes('Realtime Sync Active'), false);
    assert.equal(uiTableSrc.includes('Dataset / Model'), true);
    assert.equal(uiTableSrc.includes('lg:overflow-x-visible'), true);

    const makeRecord = (prompt, codeText) =>
      JSON.stringify({
        schema_version: 'v21',
        messages: [
          { role: 'user', content: prompt },
          { role: 'assistant', content: codeText },
        ],
        target_file: 'src/App.tsx',
        metadata: { category: 'react' },
      });

    const baselineZip1 = buildValidZipBuffer(
      'train.jsonl',
      [
        makeRecord('Build a debounce hook in TypeScript', 'export function useDebounce(v: string) { return v; }'),
        makeRecord('Parse ISO dates safely in utility helper', 'export const toDate = (s: string) => new Date(s);'),
        makeRecord('Create retry wrapper with exponential backoff', 'export async function withRetry(fn: () => Promise<void>) { await fn(); }'),
      ].join('\n')
    );
    const baselineZip2 = buildValidZipBuffer(
      'train.jsonl',
      [
        makeRecord('Implement LRU cache class for bounded keys', 'export class LruCache { private map = new Map(); }'),
        makeRecord('Format file byte counts cleanly', 'export const fmtBytes = (n: number) => `${n} B`;'),
        makeRecord('Validate SHA-256 hex digest strings', 'export const isSha = (h: string) => /^[a-f0-9]{64}$/.test(h);'),
      ].join('\n')
    );

    const paddedExplanation = 'Additionally remember to handle edge cases cleanly. '.repeat(28);
    const sharedBoilerplate =
      'Here is the complete production implementation using modern React patterns: ' + paddedExplanation;
    const repeatedOverlapRecord = makeRecord(
      'Build a debounce hook in TypeScript',
      'export function useDebounce(v: string) { return v; }'
    );
    const bloatedLine1 = makeRecord(
      'Create a modal dialog component with trap focus',
      `${sharedBoilerplate}export function ModalA() { return <div>ModalA</div>; }`
    );
    const bloatedLine2 = makeRecord(
      'Create a drawer panel component with keyboard escape',
      `${sharedBoilerplate}export function DrawerB() { return <div>DrawerB</div>; }`
    );
    const bloatedLine3 = makeRecord(
      'Create a popover menu component with portal support',
      `${sharedBoilerplate}export function PopoverC() { return <div>PopoverC</div>; }`
    );
    const bloatedLine4 = makeRecord(
      'Create a toast banner component with queue timing',
      `${sharedBoilerplate}export function ToastD() { return <div>ToastD</div>; }`
    );
    const targetZip1 = buildValidZipBuffer(
      'train.jsonl',
      [repeatedOverlapRecord, bloatedLine1, bloatedLine2, bloatedLine3, bloatedLine1].join('\n')
    );
    const targetZip2 = buildValidZipBuffer(
      'train.jsonl',
      [repeatedOverlapRecord, bloatedLine2, bloatedLine3, bloatedLine4, bloatedLine4].join('\n')
    );

    const baseInspected = await Promise.all([
      inspectArchiveBytes(baselineZip1, { corpus_seq: 10, original_filename: 'base1.zip', contributor_name: 'Mahmud Hasan' }),
      inspectArchiveBytes(baselineZip2, { corpus_seq: 11, original_filename: 'base2.zip', contributor_name: 'Mahmud Hasan' }),
    ]);
    const targetInspected = await Promise.all([
      inspectArchiveBytes(targetZip1, { corpus_seq: 901, original_filename: 'target1.zip', contributor_name: 'Mushfiqur' }),
      inspectArchiveBytes(targetZip2, { corpus_seq: 902, original_filename: 'target2.zip', contributor_name: 'Mushfiqur' }),
    ]);

    const directCompare = compareArchiveGroups(targetInspected, baseInspected, { sampleLimit: 3 });
    assert.equal(directCompare.baseline_summary.archives_inspected, 2);
    assert.equal(directCompare.target_summary.archives_inspected, 2);
    assert.equal(directCompare.target_summary.total_records > 0, true);
    assert.equal(directCompare.target_summary.exact_duplicate_rate > 0.2, true);
    assert.equal(directCompare.comparison.cross_exact_overlap_count > 0, true);
    assert.equal(directCompare.triggered_signals_count > 0, true);
    assert.equal(directCompare.risk_level, 'high');
    assert.equal(directCompare.sample_comparison.baseline_samples.length > 0, true);
    assert.equal(directCompare.sample_comparison.target_samples.length > 0, true);

    const auditBuffers = new Map([
      ['/dl/base1.zip', baselineZip1],
      ['/dl/base2.zip', baselineZip2],
      ['/dl/target1.zip', targetZip1],
      ['/dl/target2.zip', targetZip2],
    ]);
    const auditServer = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      if (auditBuffers.has(reqUrl.pathname)) {
        const buf = auditBuffers.get(reqUrl.pathname);
        res.writeHead(200, { 'Content-Type': 'application/zip' });
        res.end(buf);
        return;
      }
      if (req.headers.authorization !== 'Bearer cfk_live_test_audit_key') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return;
      }
      const contrib = (reqUrl.searchParams.get('contributor') || '').toLowerCase();
      const baseOrigin = `http://127.0.0.1:${auditServer.address().port}`;
      const allItems = [
        {
          batch_id: 'b-10',
          corpus_seq: 10,
          filename: 'corpus_000010.zip',
          original_filename: 'base1.zip',
          uploaded_by: 'uid-mahmud',
          contributor_name: 'Mahmud Hasan',
          contributor_email: 'mahmud@example.com',
          dataset_name: 'default-corpus',
          model_version: 'v1.0',
          file_size_bytes: baselineZip1.length,
          sha256: sha256BufferHex(baselineZip1),
          download_url: `${baseOrigin}/dl/base1.zip`,
        },
        {
          batch_id: 'b-11',
          corpus_seq: 11,
          filename: 'corpus_000011.zip',
          original_filename: 'base2.zip',
          uploaded_by: 'uid-mahmud',
          contributor_name: 'Mahmud Hasan',
          contributor_email: 'mahmud@example.com',
          dataset_name: 'default-corpus',
          model_version: 'v1.0',
          file_size_bytes: baselineZip2.length,
          sha256: sha256BufferHex(baselineZip2),
          download_url: `${baseOrigin}/dl/base2.zip`,
        },
        {
          batch_id: 'b-901',
          corpus_seq: 901,
          filename: 'corpus_000901.zip',
          original_filename: 'target1.zip',
          uploaded_by: 'uid-mushfiq',
          contributor_name: 'Mushfiqur',
          contributor_email: 'mushfiq@example.com',
          dataset_name: 'default-corpus',
          model_version: 'v1.0',
          file_size_bytes: targetZip1.length,
          sha256: sha256BufferHex(targetZip1),
          download_url: `${baseOrigin}/dl/target1.zip`,
        },
        {
          batch_id: 'b-902',
          corpus_seq: 902,
          filename: 'corpus_000902.zip',
          original_filename: 'target2.zip',
          uploaded_by: 'uid-mushfiq',
          contributor_name: 'Mushfiqur',
          contributor_email: 'mushfiq@example.com',
          dataset_name: 'default-corpus',
          model_version: 'v1.0',
          file_size_bytes: targetZip2.length,
          sha256: sha256BufferHex(targetZip2),
          download_url: `${baseOrigin}/dl/target2.zip`,
        },
      ];
      const filtered = contrib
        ? allItems.filter(
            (x) =>
              x.contributor_name.toLowerCase().includes(contrib) ||
              x.contributor_email.toLowerCase().includes(contrib) ||
              x.uploaded_by.toLowerCase().includes(contrib)
          )
        : allItems;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ items: filtered, has_more: false }));
    });
    await new Promise((resolve) => auditServer.listen(0, '127.0.0.1', resolve));
    const auditReportPath = path.join(tempRoot, 'cli-audit-report.json');
    try {
      const cliAudit = await compareContributorArchives({
        apiUrl: `http://127.0.0.1:${auditServer.address().port}`,
        apiKey: 'cfk_live_test_audit_key',
        target: 'Mushfiqur',
        baseline: 'Mahmud Hasan',
        targetLimit: 2,
        baselineLimit: 2,
        sampleLimit: 3,
        outJsonPath: auditReportPath,
      });
      assert.equal(cliAudit.mode, 'local_cli_storage_audit');
      assert.equal(cliAudit.risk_level, 'high');
      assert.equal(cliAudit.baseline_summary.archives_inspected, 2);
      assert.equal(cliAudit.target_summary.archives_inspected, 2);
      assert.equal(fs.existsSync(auditReportPath), true);
    } finally {
      auditServer.close();
    }

    // ------------------------------------------------------------------
    // Scenario 17: High-scale (5,000-row) Selection Performance & UI Memoization
    // ------------------------------------------------------------------
    assert.equal(uiTableSrc.includes('React.memo'), true);
    assert.equal(uiTableSrc.includes('UploadTableRow'), true);
    assert.equal(uiTableSrc.includes('VIRTUALIZE_THRESHOLD'), true);
    assert.equal(uiTableSrc.includes('getVisibleSelectionStats'), true);
    assert.equal(uiTableSrc.includes('clearSelection'), true);

    const largeUploads = Array.from({ length: 5000 }, (_, i) => {
      const uid = i < 1503 ? 'uid-a' : i < 3503 ? 'uid-b' : 'uid-c';
      return {
        id: `up-${i + 1}`,
        corpus_seq: i + 1,
        batch_id: `batch-${i + 1}`,
        uploaded_by: uid,
        original_filename: `corpus-${i + 1}.zip`,
        storage_path: `${uid}/corpus-${i + 1}.zip`,
        file_size_bytes: 120000,
        dataset_name: 'default-corpus',
        model_version: 'v1.0',
        status: 'queued',
        created_at: '2026-12-03T05:00:00Z',
        updated_at: '2026-12-03T05:00:00Z',
        uploader_profile: {
          id: uid,
          email: `${uid}@example.com`,
          full_name: uid.toUpperCase(),
          role: 'contributor',
        },
      };
    });
    const all5kIds = largeUploads.map((u) => u.id);

    const emptySel = new Set();
    assert.equal(bulkMod.clearSelection(emptySel), emptySel);
    assert.equal(bulkMod.deselectAllVisible(emptySel, all5kIds), emptySel);

    const tSelectStart = performance.now();
    const selAll5k = bulkMod.selectAllVisible(emptySel, all5kIds);
    const tSelectMs = performance.now() - tSelectStart;
    assert.equal(selAll5k.size, 5000);
    assert.equal(tSelectMs < 100, true, `Expected selectAllVisible(5000) < 100ms, got ${tSelectMs}`);

    // Re-selecting already-selected IDs must preserve Set identity (no wasted re-render)
    assert.equal(bulkMod.selectAllVisible(selAll5k, all5kIds), selAll5k);

    const statsAll5k = bulkMod.getVisibleSelectionStats(selAll5k, all5kIds);
    assert.deepEqual(statsAll5k, { visibleSelectedCount: 5000, allVisibleSelected: true });

    const tDeselectStart = performance.now();
    const deselAll5k = bulkMod.deselectAllVisible(selAll5k, all5kIds);
    const tDeselectMs = performance.now() - tDeselectStart;
    assert.equal(deselAll5k.size, 0);
    assert.equal(
      tDeselectMs < 100,
      true,
      `Expected deselectAllVisible(5000) < 100ms, got ${tDeselectMs}`
    );

    // Contributor-filtered selection (1,503 rows) + partial cross-contributor preservation
    const uidAUploads = bulkMod.filterUploadsForTable(largeUploads, {
      searchQuery: '',
      contributorIdFilter: 'uid-a',
      statusFilter: 'all',
      datasetFilter: 'all',
    });
    const uidAIds = uidAUploads.map((u) => u.id);
    assert.equal(uidAIds.length, 1503);

    const selUidA = bulkMod.toggleSelectAllVisible(emptySel, uidAIds);
    assert.equal(selUidA.size, 1503);
    assert.deepEqual(bulkMod.getVisibleSelectionStats(selUidA, uidAIds), {
      visibleSelectedCount: 1503,
      allVisibleSelected: true,
    });

    const minusOne = bulkMod.toggleSingleSelection(selUidA, uidAIds[0]);
    assert.deepEqual(bulkMod.getVisibleSelectionStats(minusOne, uidAIds), {
      visibleSelectedCount: 1502,
      allVisibleSelected: false,
    });
    const restoredUidA = bulkMod.toggleSingleSelection(minusOne, uidAIds[0]);
    assert.equal(restoredUidA.size, 1503);

    // Adding an item from uid-b and deselecting uid-a must preserve uid-b's selection
    const withUidB = bulkMod.toggleSingleSelection(restoredUidA, 'up-1600');
    assert.equal(withUidB.size, 1504);
    const afterUidADeselect = bulkMod.toggleSelectAllVisible(withUidB, uidAIds);
    assert.equal(afterUidADeselect.size, 1);
    assert.equal(afterUidADeselect.has('up-1600'), true);
    assert.equal(bulkMod.clearSelection(afterUidADeselect).size, 0);

    // ------------------------------------------------------------------
    // Scenario 18: Contributor vs Admin Role Grouping & Filtering
    // ------------------------------------------------------------------
    assert.equal(uiTableSrc.includes('groupContributorsByRole'), true);
    assert.equal(uiTableSrc.includes('contributorSections'), true);
    assert.equal(uiTableSrc.includes("label: 'Contributors'"), true);
    assert.equal(uiTableSrc.includes("label: 'Admins'"), true);

    const mixedContributors = [
      { id: 'c1', email: 'c1@example.com', full_name: 'Mushfiqur', role: 'contributor', upload_count: 634, total_size_bytes: 1000 },
      { id: 'a1', email: 'mahmud@example.com', full_name: 'Mahmud Hasan', role: 'admin', is_admin: true, upload_count: 53, total_size_bytes: 500 },
      { id: 'c2', email: 'c2@example.com', full_name: 'Jayeed Bin Siddique', role: 'contributor', is_admin: false, upload_count: 400, total_size_bytes: 800 },
      { id: 'a2', email: 'wasif@example.com', full_name: 'Wasif Abdullah Musa', role: 'ADMIN ', upload_count: 0, total_size_bytes: 0 },
    ];
    assert.equal(bulkMod.isAdminContributor(mixedContributors[0]), false);
    assert.equal(bulkMod.isAdminContributor(mixedContributors[1]), true);
    assert.equal(bulkMod.isAdminContributor(mixedContributors[2]), false);
    assert.equal(bulkMod.isAdminContributor(mixedContributors[3]), true);

    const grouped = bulkMod.groupContributorsByRole(mixedContributors);
    assert.deepEqual(
      grouped.regularContributors.map((c) => c.id),
      ['c1', 'c2']
    );
    assert.deepEqual(
      grouped.adminContributors.map((c) => c.id),
      ['a1', 'a2']
    );

    const mixedUploads = [
      { ...largeUploads[0], id: 'm1', uploaded_by: 'c1' },
      { ...largeUploads[1], id: 'm2', uploaded_by: 'a1' },
      { ...largeUploads[2], id: 'm3', uploaded_by: 'c2' },
    ];
    assert.deepEqual(
      bulkMod.filterUploadsForTable(mixedUploads, {
        searchQuery: '',
        contributorIdFilter: 'a1',
        statusFilter: 'all',
        datasetFilter: 'all',
      }).map((u) => u.id),
      ['m2']
    );
    assert.deepEqual(
      bulkMod.filterUploadsForTable(mixedUploads, {
        searchQuery: '',
        contributorIdFilter: 'c1',
        statusFilter: 'all',
        datasetFilter: 'all',
      }).map((u) => u.id),
      ['m1']
    );
    assert.equal(
      bulkMod.filterUploadsForTable(mixedUploads, {
        searchQuery: '',
        contributorIdFilter: 'all',
        statusFilter: 'all',
        datasetFilter: 'all',
      }).length,
      3
    );

    // ------------------------------------------------------------------
    // Scenario 19: Mobile In-Memory ZIP Snapshot & Transient Fetch Guard
    // ------------------------------------------------------------------
    assert.equal(dedupeMod.normalizeZipMimeType(''), 'application/zip');
    assert.equal(dedupeMod.normalizeZipMimeType('application/x-zip'), 'application/zip');
    assert.equal(
      dedupeMod.normalizeZipMimeType('application/x-zip-compressed; charset=utf-8'),
      'application/x-zip-compressed'
    );
    assert.equal(dedupeMod.normalizeZipMimeType('application/octet-stream'), 'application/octet-stream');

    assert.equal(dedupeMod.isTransientNetworkUploadError('Failed to fetch'), true);
    assert.equal(dedupeMod.isTransientNetworkUploadError('Storage upload timed out'), true);
    assert.equal(dedupeMod.isTransientNetworkUploadError('Row-level security policy violation'), false);

    const mockZipFile = new File([zip50a], 'corpus.zip', { type: 'application/x-zip' });
    const snapped = await dedupeMod.snapshotZipFileToMemory(mockZipFile);
    assert.equal(snapped.readError, null);
    assert.equal(snapped.sha256, sha50a);
    assert.equal(snapped.file.type, 'application/zip');
    assert.equal(snapped.file.size, zip50a.length);

    const unreadableSnap = await dedupeMod.snapshotZipFileToMemory({
      name: 'cloud.zip',
      type: 'application/zip',
      arrayBuffer: async () => {
        throw new Error('NotReadableError: The requested file could not be read');
      },
    });
    assert.match(unreadableSnap.readError, /NotReadableError/);

    const readErrClassified = dedupeMod.classifyIncomingFilesByHash(
      [
        {
          id: 'r-err',
          file: mockZipFile,
          name: 'cloud.zip',
          size: 1024,
          type: 'application/zip',
          sha256: null,
          readError: unreadableSnap.readError,
        },
      ],
      []
    );
    assert.equal(readErrClassified[0].status, 'failed');
    assert.match(readErrClassified[0].reason, /Could not read file/);

    const uploadZoneSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/UploadZone.tsx'),
      'utf8'
    );
    assert.equal(uploadZoneSrc.includes('await addFilesToQueue(files);'), true);
    assert.equal(uploadZoneSrc.includes('snapshotZipFileToMemory'), true);
    assert.equal(uploadZoneSrc.includes('Optional Dataset Metadata'), false);
    assert.equal(uploadZoneSrc.includes("const DEFAULT_DATASET_NAME = 'default-corpus'"), true);
    assert.equal(uploadZoneSrc.includes("const DEFAULT_MODEL_VERSION = 'v1.0'"), true);
    assert.equal(uploadZoneSrc.includes('Use Sample corpus.zip'), false);
    assert.equal(uploadZoneSrc.includes('handleCreateMockZip'), false);
    assert.equal(uploadZoneSrc.includes('Strict RLS Path'), false);
    assert.equal(uploadZoneSrc.includes('FolderLock'), false);
    assert.equal(uploadZoneSrc.includes('or click to select multiple files'), true);

    const navbarSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/Navbar.tsx'), 'utf8');
    assert.equal(navbarSrc.includes('/craftly-logo.png'), false);
    assert.equal(navbarSrc.includes('font-pacifico'), true);

    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    assert.equal(appSrc.includes('Storage RLS: auth.uid() Isolated'), false);
    assert.equal(appSrc.includes('Bucket Policy'), false);
    assert.equal(appSrc.includes('Ingest Target'), false);
    assert.equal(appSrc.includes('Your Role'), false);
    assert.equal(appSrc.includes('<footer'), false);

    const cliAccessSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/CliAccessCard.tsx'),
      'utf8'
    );
    assert.equal(cliAccessSrc.includes('Generate SHA-256 hashed API keys'), false);
    assert.equal(cliAccessSrc.includes('<CliKeysPanel'), true);
    assert.equal(cliAccessSrc.includes('<CliGuideTabs'), true);
    assert.equal(uploadZoneSrc.includes('leading-none'), true);

    // ------------------------------------------------------------------
    // Scenario 20: Contributor-only Signup & End-to-End Password Reset
    // ------------------------------------------------------------------
    const authHelpersBundle = path.join(tempRoot, 'authHelpers.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/lib/authHelpers.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: authHelpersBundle,
    });
    const authHelpers = await import(pathToFileURL(authHelpersBundle).href);

    const signupPayload = authHelpers.buildContributorSignupPayload(
      '  alice@example.com ',
      '  Alice Rivera '
    );
    assert.equal(signupPayload.email, 'alice@example.com');
    assert.equal(signupPayload.fullName, 'Alice Rivera');
    assert.equal('role' in signupPayload.metadata, false);

    const fallbackNamePayload = authHelpers.buildContributorSignupPayload('bob@example.com', '   ');
    assert.equal(fallbackNamePayload.fullName, 'bob');
    assert.equal('role' in fallbackNamePayload.metadata, false);

    assert.equal(
      authHelpers.isRecoveryCallbackUrl('https://example.com/#access_token=tok&type=recovery'),
      true
    );
    assert.equal(
      authHelpers.isRecoveryCallbackUrl('https://example.com/?code=abc&type=recovery'),
      true
    );
    assert.equal(
      authHelpers.isRecoveryCallbackUrl('https://example.com/#access_token=tok&type=signup'),
      false
    );
    assert.equal(authHelpers.isRecoveryCallbackUrl(''), false);

    assert.equal(
      authHelpers.validateNewPasswordPair('', ''),
      'Please enter a new password.'
    );
    assert.equal(
      authHelpers.validateNewPasswordPair('12345678901', '12345678901'),
      'Password must be at least 12 characters.'
    );
    assert.equal(
      authHelpers.validateNewPasswordPair('long-secret-12', 'long-secret-13'),
      'Passwords do not match. Please re-enter them.'
    );
    assert.equal(authHelpers.validateNewPasswordPair('long-secret-12', 'long-secret-12'), null);
    assert.equal(authHelpers.MIN_PASSWORD_LENGTH, 12);

    assert.equal(
      authHelpers.resolveAuthScreenMode({ isPasswordRecovery: true, requestedMode: 'signin' }),
      'update_password'
    );
    assert.equal(
      authHelpers.resolveAuthScreenMode({
        isPasswordRecovery: false,
        requestedMode: 'forgot_password',
      }),
      'forgot_password'
    );

    assert.equal(
      authHelpers.normalizeHttpOrigin('https://corpus.craftly.ai/reset/path/'),
      'https://corpus.craftly.ai'
    );
    assert.equal(authHelpers.normalizeHttpOrigin('javascript:alert(1)'), null);
    assert.equal(
      authHelpers.resolveAuthRedirectOrigin({
        configuredSiteUrl: 'https://corpus.craftly.ai/',
        windowOrigin: 'https://preview-branch-123.vercel.app',
      }),
      'https://corpus.craftly.ai'
    );
    assert.equal(
      authHelpers.resolveAuthRedirectOrigin({
        configuredSiteUrl: '',
        windowOrigin: 'https://corpus.craftly.ai',
      }),
      'https://corpus.craftly.ai'
    );
    assert.equal(
      authHelpers.resolveAuthRedirectOrigin({ configuredSiteUrl: '', windowOrigin: '' }),
      undefined
    );

    const authContextRedirectSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/context/AuthContext.tsx'),
      'utf8'
    );
    assert.equal(authContextRedirectSrc.includes('resolveAuthRedirectOrigin'), true);
    assert.equal(authContextRedirectSrc.includes('VITE_PUBLIC_SITE_URL'), true);

    const authScreenSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/AuthScreen.tsx'),
      'utf8'
    );
    assert.equal(authScreenSrc.includes('Account Role'), false);
    assert.equal(authScreenSrc.includes('Create Admin Account'), false);
    assert.equal(authScreenSrc.includes('setSelectedRole'), false);
    assert.equal(authScreenSrc.includes('Forgot password?'), true);
    assert.equal(authScreenSrc.includes('Reset Your Password'), true);
    assert.equal(authScreenSrc.includes('Send Reset Link'), true);
    assert.equal(authScreenSrc.includes('Set New Password'), true);
    assert.equal(authScreenSrc.includes('Save New Password'), true);
    assert.equal(authScreenSrc.includes('Back to Sign In'), true);

    const authContextSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/context/AuthContext.tsx'),
      'utf8'
    );
    assert.equal(authContextSrc.includes('resetPasswordForEmail'), true);
    assert.equal(authContextSrc.includes('updateUser'), true);
    assert.equal(authContextSrc.includes('PASSWORD_RECOVERY'), true);
    assert.equal(authContextSrc.includes('role: selectedRole'), false);

    assert.equal(appSrc.includes('{!user || isPasswordRecovery ? ('), true);
    assert.equal(appSrc.includes("isAuthView ? 'h-dvh overflow-hidden' : 'min-h-screen'"), true);
    assert.equal(authScreenSrc.includes('min-h-[calc(100vh-5rem)]'), false);
    assert.equal(authScreenSrc.includes('Encrypted session via Supabase Auth & RLS'), false);

    const schemaSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/schema.sql'),
      'utf8'
    );
    assert.equal(schemaSrc.includes("raw_user_meta_data->>'role'"), false);
    assert.equal(schemaSrc.includes('is_current_user_admin'), true);
    assert.equal(schemaSrc.includes('role = public.profiles.role'), true);

    // ------------------------------------------------------------------
    // Scenario 21: Security Hardening & DB Query Optimization Contracts
    // ------------------------------------------------------------------
    const storageDeleteAttempts = [];
    const spoofingAdapter = {
      async fetchTargetUploads() {
        return [
          {
            id: '11111111-1111-4111-8111-111111111199',
            uploaded_by: contribA,
            storage_path: `${contribB}/secret_victim.zip`,
          },
          {
            id: '11111111-1111-4111-8111-111111111198',
            uploaded_by: contribA,
            storage_path: `${contribA}/../${contribB}/escape.zip`,
          },
        ];
      },
      async removeStorageObjects(paths) {
        storageDeleteAttempts.push(...paths);
        return { removedCount: paths.length, error: null };
      },
      async deleteDbUploads() {
        return { deletedIds: [], dbDeletedCount: 0, indexBatchesDeletedCount: 0 };
      },
    };
    const spoofedDel = await deleteMod.runBatchDeleteUploads(spoofingAdapter, {
      uploadIds: [
        '11111111-1111-4111-8111-111111111199',
        '11111111-1111-4111-8111-111111111198',
      ],
      callerUserId: contribA,
      isAdmin: false,
    });
    assert.equal(storageDeleteAttempts.length, 0);
    assert.equal(spoofedDel.httpStatus, 403);

    const migrationSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261203173500_security_and_query_hardening.sql'),
      'utf8'
    );
    for (const sqlDoc of [schemaSrc, migrationSrc]) {
      assert.equal(sqlDoc.includes('private.is_current_user_admin()'), true);
      assert.equal(sqlDoc.includes('chk_corpus_uploads_storage_path_owner_zip'), true);
      assert.equal(sqlDoc.includes('get_corpus_upload_stats'), true);
      assert.equal(sqlDoc.includes('idx_corpus_uploads_batch_id'), true);
      assert.equal(
        sqlDoc.includes('idx_corpus_uploads_uploaded_by_trash_created_at') ||
          sqlDoc.includes('idx_corpus_uploads_uploaded_by_created_at'),
        true
      );
      assert.equal(sqlDoc.includes('idx_corpus_uploads_dataset_published_seq'), true);
      assert.equal(sqlDoc.includes('idx_corpus_uploads_active_sha256'), true);
      assert.equal(sqlDoc.includes('idx_corpus_staging_uploaded_by'), true);
      assert.equal(sqlDoc.includes('commit_screened_corpus_batch'), true);
      assert.equal(sqlDoc.includes('rollback_interrupted_corpus_commit'), true);
    }

    const corpusCliSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/corpus-cli/index.ts'),
      'utf8'
    );
    assert.equal(corpusCliSrc.includes('FROM') || corpusCliSrc.includes(".from('profiles')"), true);
    assert.equal(corpusCliSrc.includes("role || '').trim().toLowerCase() !== 'admin'"), true);
    assert.equal(corpusCliSrc.includes(".select('*')"), false);
    assert.equal(corpusCliSrc.includes('storage_path: archive.storage_path'), false);

    const corpusApiSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/corpus-api/index.ts'),
      'utf8'
    );
    assert.equal(corpusApiSrc.includes('get_corpus_upload_stats'), true);
    assert.equal(corpusApiSrc.includes(".from('corpus_uploads')\n        .select('*')"), false);
    assert.equal(corpusApiSrc.includes('storage_path: archive.storage_path'), false);

    const corpusUploadSrc = readCorpusUploadSource();
    assert.equal(corpusUploadSrc.includes('SAFE_BATCH_ID_REGEX'), true);
    assert.equal(corpusUploadSrc.includes('Only .zip corpus archives are accepted.'), true);

    const uploadsTableSrc = readUploadsModuleBundle();
    assert.equal(
      uploadsTableSrc.includes('status, error_message, created_at, updated_at'),
      false
    );
    assert.equal(uploadsTableSrc.includes('handleCancelBulkDelete'), true);
    assert.equal(migrationSrc.includes('ADD COLUMN IF NOT EXISTS updated_at'), true);

    // ------------------------------------------------------------------
    // Scenario 22: Soft Delete (Trash), View Trash, Restore & Permanent Delete
    // ------------------------------------------------------------------
    const trashHandlerBundle = path.join(tempRoot, 'trash_handler.mjs');
    await esbuild({
      entryPoints: [path.resolve('supabase/functions/corpus-upload/trash_handler.ts')],
      outfile: trashHandlerBundle,
      bundle: true,
      format: 'esm',
      platform: 'neutral',
      target: 'node20',
    });
    const trashMod = await import(pathToFileURL(trashHandlerBundle).href);

    const trashDbState = new Map([
      [
        'aaaa1111-1111-4111-8111-111111111101',
        { id: 'aaaa1111-1111-4111-8111-111111111101', uploaded_by: contribA, storage_path: `${contribA}/a1.zip`, is_trashed: false },
      ],
      [
        'bbbb2222-2222-4222-8222-222222222201',
        { id: 'bbbb2222-2222-4222-8222-222222222201', uploaded_by: contribB, storage_path: `${contribB}/b1.zip`, is_trashed: false },
      ],
    ]);
    let trashAdapterStorageRemoved = false;
    const mockTrashAdapter = {
      async fetchTargetUploads(ids) {
        return ids.map((id) => trashDbState.get(id)).filter(Boolean);
      },
      async updateTrashState(ids, _actorId, isTrashed) {
        for (const id of ids) {
          const row = trashDbState.get(id);
          if (row) row.is_trashed = isTrashed;
        }
        return { updatedIds: ids, updatedCount: ids.length, indexBatchesUpdatedCount: ids.length };
      },
    };

    // Contributor cannot trash ANY archive (neither another user's nor their own)
    const forbiddenTrash = await trashMod.runBatchTrashUploads(mockTrashAdapter, {
      uploadIds: ['bbbb2222-2222-4222-8222-222222222201'],
      callerUserId: contribA,
      isAdmin: false,
      isTrashed: true,
    });
    assert.equal(forbiddenTrash.httpStatus, 403);
    assert.equal(trashDbState.get('bbbb2222-2222-4222-8222-222222222201').is_trashed, false);

    const forbiddenOwnTrash = await trashMod.runBatchTrashUploads(mockTrashAdapter, {
      uploadIds: ['aaaa1111-1111-4111-8111-111111111101'],
      callerUserId: contribA,
      isAdmin: false,
      isTrashed: true,
    });
    assert.equal(forbiddenOwnTrash.httpStatus, 403);
    assert.equal(trashDbState.get('aaaa1111-1111-4111-8111-111111111101').is_trashed, false);

    // Admin moves archive to Trash without touching Storage
    const okTrash = await trashMod.runBatchTrashUploads(mockTrashAdapter, {
      uploadIds: ['aaaa1111-1111-4111-8111-111111111101'],
      callerUserId: contribB,
      isAdmin: true,
      isTrashed: true,
    });
    assert.equal(okTrash.httpStatus, 200);
    assert.equal(okTrash.body.ok, true);
    assert.equal(okTrash.body.isTrashed, true);
    assert.equal(trashDbState.get('aaaa1111-1111-4111-8111-111111111101').is_trashed, true);
    assert.equal(trashAdapterStorageRemoved, false);

    // Contributor cannot restore from Trash either
    const forbiddenRestore = await trashMod.runBatchTrashUploads(mockTrashAdapter, {
      uploadIds: ['aaaa1111-1111-4111-8111-111111111101'],
      callerUserId: contribA,
      isAdmin: false,
      isTrashed: false,
    });
    assert.equal(forbiddenRestore.httpStatus, 403);
    assert.equal(trashDbState.get('aaaa1111-1111-4111-8111-111111111101').is_trashed, true);

    // Admin can restore any user's archive back to active corpus
    const adminRestore = await trashMod.runBatchTrashUploads(mockTrashAdapter, {
      uploadIds: ['aaaa1111-1111-4111-8111-111111111101'],
      callerUserId: contribB,
      isAdmin: true,
      isTrashed: false,
    });
    assert.equal(adminRestore.httpStatus, 200);
    assert.equal(adminRestore.body.isTrashed, false);
    assert.equal(trashDbState.get('aaaa1111-1111-4111-8111-111111111101').is_trashed, false);

    // Frontend filtering cleanly separates Active vs Trash views & chunked trash supports cancellation
    const mixedRecords = [
      { ...syntheticUploads[0], is_trashed: false },
      { ...syntheticUploads[1], is_trashed: true, trashed_at: '2026-12-03T12:00:00Z' },
    ];
    assert.equal(
      bulkMod.filterUploadsForTable(mixedRecords, {
        searchQuery: '',
        contributorIdFilter: 'all',
        statusFilter: 'all',
        datasetFilter: 'all',
        trashView: 'active',
      }).length,
      1
    );
    assert.equal(
      bulkMod.filterUploadsForTable(mixedRecords, {
        searchQuery: '',
        contributorIdFilter: 'all',
        statusFilter: 'all',
        datasetFilter: 'all',
        trashView: 'trash',
      }).length,
      1
    );

    const trashCancelCtl = new AbortController();
    const trashChunkRes = await bulkMod.runChunkedTrashAction(
      visibleIds.slice(0, 50),
      async (chunk) => {
        trashCancelCtl.abort();
        return {
          ok: true,
          isTrashed: true,
          updatedIds: chunk,
          failedIds: [],
          updatedCount: chunk.length,
          indexBatchesUpdatedCount: chunk.length,
          errors: [],
        };
      },
      { isTrashed: true, chunkSize: 25, signal: trashCancelCtl.signal }
    );
    assert.equal(trashChunkRes.cancelled, true);
    assert.equal(trashChunkRes.updatedIds.length, 25);

    // Contract assertions across Trash migration, schema.sql, Edge Functions & UI
    const trashMigrationSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261203220000_corpus_trash_workflow.sql'),
      'utf8'
    );
    for (const sqlDoc of [schemaSrc, trashMigrationSrc]) {
      assert.equal(sqlDoc.includes('is_trashed BOOLEAN NOT NULL DEFAULT false'), true);
      assert.equal(sqlDoc.includes('trashed_at TIMESTAMPTZ NULL'), true);
      assert.equal(sqlDoc.includes('chk_corpus_uploads_trash_state'), true);
      assert.equal(sqlDoc.includes('trash_corpus_uploads_batch'), true);
      assert.equal(sqlDoc.includes('idx_corpus_uploads_trashed_at'), true);
    }
    assert.equal(corpusCliSrc.includes(".eq('is_trashed', false)"), true);
    assert.equal(corpusApiSrc.includes('trashed_count'), true);
    assert.equal(corpusUploadSrc.includes("action === 'trash' || action === 'restore'"), true);
    assert.equal(uploadsTableSrc.includes('Move to Trash'), true);
    assert.equal(uploadsTableSrc.includes('Restore ('), true);
    assert.equal(uploadsTableSrc.includes('Delete Permanently'), true);

    // ------------------------------------------------------------------
    // Scenario 23: Sequential # Display Numbering After Deletions, Trash, Sorting & Filtering
    // ------------------------------------------------------------------
    // Simulate 5 remaining active archives whose DB corpus_seq has historical gaps (1703..1707), plus 2 deleted/trashed items
    const gappedRecords = [
      { ...syntheticUploads[0], id: 'seq-1', original_filename: 'corpus (455).zip', corpus_seq: 1703, created_at: '2026-12-03T10:00:00Z', is_trashed: false },
      { ...syntheticUploads[0], id: 'seq-2', original_filename: 'corpus (454).zip', corpus_seq: 1704, created_at: '2026-12-03T10:01:00Z', is_trashed: false },
      { ...syntheticUploads[0], id: 'seq-3', original_filename: 'corpus (453).zip', corpus_seq: 1705, created_at: '2026-12-03T10:02:00Z', is_trashed: false },
      { ...syntheticUploads[0], id: 'seq-4', original_filename: 'corpus (452).zip', corpus_seq: 1706, created_at: '2026-12-03T10:03:00Z', is_trashed: false },
      { ...syntheticUploads[0], id: 'seq-5', original_filename: 'corpus (451).zip', corpus_seq: 1707, created_at: '2026-12-03T10:04:00Z', is_trashed: false },
      { ...syntheticUploads[0], id: 'seq-trashed', original_filename: 'corpus (999).zip', corpus_seq: 1600, created_at: '2026-12-03T09:00:00Z', is_trashed: true, trashed_at: '2026-12-03T11:00:00Z' },
    ];

    // Descending (newest first): 5 active archives display #5, #4, #3, #2, #1 (no #1707 gaps), filenames preserved
    const activeOnly = bulkMod.filterUploadsForTable(gappedRecords, {
      searchQuery: '',
      contributorIdFilter: 'all',
      statusFilter: 'all',
      datasetFilter: 'all',
      trashView: 'active',
    });
    const descOrdered = bulkMod.sortUploadsForDisplay(activeOnly, { sortOrder: 'desc', trashView: 'active' });
    const descSerials = bulkMod.computeSequentialSerialMap(descOrdered, 'desc');
    assert.deepEqual(
      descOrdered.map((r) => ({ seq: descSerials.get(r.id), file: r.original_filename })),
      [
        { seq: 5, file: 'corpus (451).zip' },
        { seq: 4, file: 'corpus (452).zip' },
        { seq: 3, file: 'corpus (453).zip' },
        { seq: 2, file: 'corpus (454).zip' },
        { seq: 1, file: 'corpus (455).zip' },
      ]
    );

    // Ascending (oldest first): 5 active archives display #1, #2, #3, #4, #5
    const ascOrdered = bulkMod.sortUploadsForDisplay(activeOnly, { sortOrder: 'asc', trashView: 'active' });
    const ascSerials = bulkMod.computeSequentialSerialMap(ascOrdered, 'asc');
    assert.deepEqual(
      ascOrdered.map((r) => descSerials.get(r.id)),
      [1, 2, 3, 4, 5]
    );
    assert.deepEqual(
      ascOrdered.map((r) => ascSerials.get(r.id)),
      [1, 2, 3, 4, 5]
    );

    // Deleting / trashing middle items (#3 / seq-3 and #4 / seq-4) re-indexes remaining 3 items to #3, #2, #1 cleanly
    const afterDelete = gappedRecords.filter((r) => r.id !== 'seq-3' && r.id !== 'seq-4' && !r.is_trashed);
    const afterOrdered = bulkMod.sortUploadsForDisplay(afterDelete, { sortOrder: 'desc', trashView: 'active' });
    const afterSerials = bulkMod.computeSequentialSerialMap(afterOrdered, 'desc');
    assert.deepEqual(
      afterOrdered.map((r) => ({ id: r.id, seq: afterSerials.get(r.id) })),
      [
        { id: 'seq-5', seq: 3 },
        { id: 'seq-2', seq: 2 },
        { id: 'seq-1', seq: 1 },
      ]
    );

    assert.equal(uploadsTableSrc.includes('computeSequentialSerialMap'), true);
    assert.equal(uploadsTableSrc.includes('sortUploadsForDisplay'), true);

    // ------------------------------------------------------------------
    // Scenario 24: Dedicated Training Queue vs All-Batches Testing & Completion CLI/API Flow
    // ------------------------------------------------------------------
    const queueRows = [
      {
        id: '10000000-0000-4000-8000-000000000001',
        batch_id: '20000000-0000-4000-8000-000000000001',
        corpus_seq: 1,
        original_filename: 'already_trained.zip',
        dataset_name: 'default-corpus',
        model_version: 'v1.0',
        status: 'completed',
        is_trashed: false,
        created_at: '2026-12-03T10:00:00Z',
        buf: buildValidZipBuffer('trained.txt', 'already trained'),
      },
      {
        id: '10000000-0000-4000-8000-000000000002',
        batch_id: '20000000-0000-4000-8000-000000000002',
        corpus_seq: 2,
        original_filename: 'train_q1.zip',
        dataset_name: 'default-corpus',
        model_version: 'v1.0',
        status: 'queued',
        is_trashed: false,
        created_at: '2026-12-03T10:01:00Z',
        buf: buildValidZipBuffer('q1.txt', 'queue batch 1'),
      },
      {
        id: '10000000-0000-4000-8000-000000000003',
        batch_id: '20000000-0000-4000-8000-000000000003',
        corpus_seq: 3,
        original_filename: 'train_q2.zip',
        dataset_name: 'default-corpus',
        model_version: 'v1.0',
        status: 'processing',
        is_trashed: false,
        created_at: '2026-12-03T10:02:00Z',
        buf: buildValidZipBuffer('q2.txt', 'queue batch 2'),
      },
      {
        id: '10000000-0000-4000-8000-000000000004',
        batch_id: '20000000-0000-4000-8000-000000000004',
        corpus_seq: 4,
        original_filename: 'trashed_q.zip',
        dataset_name: 'default-corpus',
        model_version: 'v1.0',
        status: 'queued',
        is_trashed: true,
        created_at: '2026-12-03T10:03:00Z',
        buf: buildValidZipBuffer('trashed.txt', 'should never enter training queue'),
      },
      {
        id: '10000000-0000-4000-8000-000000000005',
        batch_id: '20000000-0000-4000-8000-000000000005',
        corpus_seq: null,
        original_filename: 'failed_upload.zip',
        dataset_name: 'default-corpus',
        model_version: 'v1.0',
        status: 'failed',
        is_trashed: false,
        created_at: '2026-12-03T10:04:00Z',
        buf: buildValidZipBuffer('failed.txt', 'failed upload'),
      },
    ];
    for (const r of queueRows) {
      r.sha256 = sha256BufferHex(r.buf);
      r.file_size_bytes = r.buf.length;
    }

    let queuePort = 0;
    const queueServer = http.createServer(async (req, res) => {
      const url = new URL(req.url, `http://127.0.0.1:${queuePort}`);
      if (url.pathname.startsWith('/storage/')) {
        const bid = url.pathname.slice('/storage/'.length);
        const found = queueRows.find((r) => r.batch_id === bid);
        if (!found) {
          res.writeHead(404).end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/zip' }).end(found.buf);
        return;
      }

      if (url.pathname !== '/functions/v1/corpus-api') {
        res.writeHead(404).end(JSON.stringify({ error: 'Not found' }));
        return;
      }

      const auth = req.headers.authorization || '';
      if (auth !== `Bearer ${apiKey}`) {
        res.writeHead(401).end(JSON.stringify({ error: 'Unauthorized' }));
        return;
      }

      const action = (url.searchParams.get('action') || '').toLowerCase();
      if (req.method === 'POST' && (action === 'complete' || action === 'mark_status')) {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        const nextStatus = action === 'complete' ? 'completed' : body.status;
        const targetIds = new Set((body.batch_ids || []).map((s) => s.toLowerCase()));
        const updated = [];
        for (const r of queueRows) {
          if (!r.is_trashed && targetIds.has(r.batch_id.toLowerCase())) {
            r.status = nextStatus;
            updated.push({ id: r.id, batch_id: r.batch_id, corpus_seq: r.corpus_seq, status: r.status });
          }
        }
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(
          JSON.stringify({
            ok: true,
            action,
            status: nextStatus,
            updated_count: updated.length,
            updated_batches: updated,
          })
        );
        return;
      }

      if (action === 'stats') {
        const activePub = queueRows.filter((r) => !r.is_trashed && r.status !== 'failed');
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(
          JSON.stringify({
            total_count: activePub.length,
            training_queue_count: activePub.filter((r) => r.status === 'queued' || r.status === 'processing').length,
            queued_count: activePub.filter((r) => r.status === 'queued').length,
            processing_count: activePub.filter((r) => r.status === 'processing').length,
            completed_count: activePub.filter((r) => r.status === 'completed').length,
            trashed_count: queueRows.filter((r) => r.is_trashed).length,
            failed_count: queueRows.filter((r) => !r.is_trashed && r.status === 'failed').length,
          })
        );
        return;
      }

      if (action === 'training_queue' || action === 'list') {
        const isQueue = action === 'training_queue';
        const statusParam = (url.searchParams.get('status') || '').toLowerCase();
        const includeTrashed = url.searchParams.get('include_trashed') === '1';
        const includeFailed = url.searchParams.get('include_failed') === '1';
        let rows = queueRows.filter((r) => (isQueue || !includeTrashed ? !r.is_trashed : true));
        if (isQueue) {
          rows = rows.filter((r) => r.status === 'queued' || r.status === 'processing');
        } else if (statusParam === 'all') {
          if (!includeFailed) rows = rows.filter((r) => r.status !== 'failed');
        } else if (statusParam) {
          const allowed = new Set(statusParam.split(',').map((s) => s.trim()));
          rows = rows.filter((r) => allowed.has(r.status));
        } else {
          rows = rows.filter((r) => r.status !== 'failed');
        }

        const limit = Number(url.searchParams.get('limit') || '100') || 100;
        const offset = Number(url.searchParams.get('offset') || '0') || 0;
        const slice = rows.slice(offset, offset + limit);
        const hasMore = offset + slice.length < rows.length;
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(
          JSON.stringify({
            mode: isQueue ? 'training_queue' : statusParam === 'all' ? 'all_batches' : 'list',
            count: slice.length,
            total_count: rows.length,
            limit,
            offset,
            has_more: hasMore,
            corpora: slice.map((r) => ({
              id: r.id,
              batch_id: r.batch_id,
              corpus_seq: r.corpus_seq,
              filename: r.corpus_seq ? formatSerialFilename(r.corpus_seq) : null,
              original_filename: r.original_filename,
              dataset_name: r.dataset_name,
              model_version: r.model_version,
              file_size_bytes: r.file_size_bytes,
              sha256: r.sha256,
              status: r.status,
              is_trashed: r.is_trashed,
              created_at: r.created_at,
            })),
          })
        );
        return;
      }

      if (action === 'get') {
        const bid = url.searchParams.get('batch_id');
        const found = queueRows.find((r) => r.batch_id === bid && !r.is_trashed);
        if (!found) {
          res.writeHead(404).end(JSON.stringify({ error: 'Not found' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(
          JSON.stringify({
            batch_id: found.batch_id,
            corpus_seq: found.corpus_seq,
            filename: formatSerialFilename(found.corpus_seq),
            file_size_bytes: found.file_size_bytes,
            sha256: found.sha256,
            status: found.status,
            download_url: `http://127.0.0.1:${queuePort}/storage/${found.batch_id}`,
          })
        );
        return;
      }

      res.writeHead(400).end(JSON.stringify({ error: 'Unsupported action' }));
    });

    await new Promise((resolve) => queueServer.listen(0, '127.0.0.1', resolve));
    try {
      queuePort = queueServer.address().port;
      const qApiUrl = `http://127.0.0.1:${queuePort}/functions/v1/corpus-api`;
      const helpText = formatCliHelp();
      assert.equal(helpText.includes('--training-queue'), true);
      assert.equal(helpText.includes('--all-batches'), true);
      assert.equal(helpText.includes('--complete'), true);

      // 1) Stats show 2 items in Training Queue, 1 Completed, 1 Trashed
      const initialStats = await fetchCorpusStats({ apiUrl: qApiUrl, apiKey });
      assert.equal(initialStats.training_queue_count, 2);
      assert.equal(initialStats.completed_count, 1);
      assert.equal(initialStats.trashed_count, 1);

      // 2) Dedicated Training Queue pull downloads ONLY queued+processing non-trashed batches (seq 2 & 3)
      const trainDir = path.join(tempRoot, 'train_queue_out');
      const trainStateFile = path.join(trainDir, '.craftly-training-queue.json');
      const trainPull = await syncCorpus({
        apiUrl: qApiUrl,
        apiKey,
        outDir: trainDir,
        stateFile: trainStateFile,
        mode: 'training_queue',
      });
      assert.equal(trainPull.mode, 'training_queue');
      assert.equal(trainPull.newly_downloaded, 2);
      assert.equal(fs.existsSync(path.join(trainDir, 'corpus_000001.zip')), false);
      assert.equal(fs.existsSync(path.join(trainDir, 'corpus_000002.zip')), true);
      assert.equal(fs.existsSync(path.join(trainDir, 'corpus_000003.zip')), true);
      assert.equal(fs.existsSync(path.join(trainDir, 'corpus_000004.zip')), false);

      // 3) Testing / All-Batches pull fetches ALL active batches (seq 1, 2, 3) into a separate directory/state
      const testAllDir = path.join(tempRoot, 'test_all_out');
      const allBatchesPull = await syncCorpus({
        apiUrl: qApiUrl,
        apiKey,
        outDir: testAllDir,
        stateFile: path.join(testAllDir, '.craftly-all-batches.json'),
        mode: 'all_batches',
      });
      assert.equal(allBatchesPull.mode, 'all_batches');
      assert.equal(allBatchesPull.newly_downloaded, 3);
      assert.equal(fs.existsSync(path.join(testAllDir, 'corpus_000001.zip')), true);
      assert.equal(fs.existsSync(path.join(testAllDir, 'corpus_000002.zip')), true);
      assert.equal(fs.existsSync(path.join(testAllDir, 'corpus_000003.zip')), true);
      assert.equal(fs.existsSync(path.join(testAllDir, 'corpus_000004.zip')), false);

      // 4) Mark trained batches completed from the training queue state file -> training queue drains to 0
      const completeRes = await updateBatchStatus({
        apiUrl: qApiUrl,
        apiKey,
        status: 'completed',
        fromStateFile: trainStateFile,
      });
      assert.equal(completeRes.updated_count, 2);

      const postStats = await fetchCorpusStats({ apiUrl: qApiUrl, apiKey });
      assert.equal(postStats.training_queue_count, 0);
      assert.equal(postStats.completed_count, 3);

      const remainingQueueMeta = await listCorporaMetadata({
        apiUrl: qApiUrl,
        apiKey,
        mode: 'training_queue',
      });
      assert.equal(remainingQueueMeta.total_count, 0);

      const allActiveMeta = await listCorporaMetadata({
        apiUrl: qApiUrl,
        apiKey,
        mode: 'all_batches',
      });
      assert.equal(allActiveMeta.total_count, 3);
    } finally {
      queueServer.close();
    }

    assert.equal(corpusApiSrc.includes("subPath === '/training-queue'"), true);
    assert.equal(corpusApiSrc.includes("isCompleteRoute"), true);
    assert.equal(corpusApiSrc.includes("training_queue_count"), true);
    const cliAccessSrcForQueue = fs.readFileSync(
      path.resolve(process.cwd(), 'src/features/cli/cli.constants.ts'),
      'utf8'
    );
    assert.equal(cliAccessSrcForQueue.includes('--training-queue'), true);
    assert.equal(cliAccessSrcForQueue.includes('--all-batches'), true);
    assert.equal(cliAccessSrcForQueue.includes('action=training_queue'), true);

    // ------------------------------------------------------------------
    // Scenario 25: Explicit Training Tab, Send to Training, Mark Completed & Queue Isolation
    // ------------------------------------------------------------------
    const trainMigrationSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261203224500_explicit_training_queue_status.sql'),
      'utf8'
    );
    for (const sqlDoc of [schemaSrc, trainMigrationSrc]) {
      assert.equal(sqlDoc.includes('training_status TEXT NOT NULL DEFAULT'), true);
      assert.equal(sqlDoc.includes("CHECK (training_status IN ('none', 'in_training', 'completed'))"), true);
      assert.equal(sqlDoc.includes('set_corpus_training_status_batch'), true);
      assert.equal(
        sqlDoc.includes('idx_corpus_uploads_training_queue') &&
          sqlDoc.includes("training_status = 'in_training'"),
        true
      );
    }

    // Exercise runBatchTrainingStatusUpdate directly from bundled trash_handler.ts
    const trainingDbRows = [
      { id: '11111111-1111-4111-8111-111111111101', uploaded_by: 'u1', storage_path: 'u1/a.zip', status: 'queued', is_trashed: false, training_status: 'none' },
      { id: '11111111-1111-4111-8111-111111111102', uploaded_by: 'u2', storage_path: 'u2/b.zip', status: 'failed', is_trashed: false, training_status: 'none' },
      { id: '11111111-1111-4111-8111-111111111103', uploaded_by: 'u1', storage_path: 'u1/c.zip', status: 'queued', is_trashed: true, training_status: 'none' },
    ];
    const trainingAdapter = {
      async fetchTargetUploads(ids) {
        const wanted = new Set(ids.map((id) => id.toLowerCase()));
        return trainingDbRows.filter((r) => wanted.has(r.id));
      },
      async updateTrainingStatus(ids, _actor, nextTrainingStatus) {
        const updatedIds = [];
        for (const row of trainingDbRows) {
          if (ids.includes(row.id) && !row.is_trashed && row.status !== 'failed') {
            row.training_status = nextTrainingStatus;
            row.status =
              nextTrainingStatus === 'in_training'
                ? 'processing'
                : nextTrainingStatus === 'completed'
                  ? 'completed'
                  : 'queued';
            updatedIds.push(row.id);
          }
        }
        return { updatedIds, updatedCount: updatedIds.length };
      },
    };

    // Contributor cannot transition Training Queue
    const contribTrainTry = await trashMod.runBatchTrainingStatusUpdate(trainingAdapter, {
      uploadIds: [trainingDbRows[0].id],
      callerUserId: 'u1',
      isAdmin: false,
      trainingStatus: 'in_training',
    });
    assert.equal(contribTrainTry.httpStatus, 403);

    // Admin Send to Training skips failed & trashed items cleanly while updating active non-failed item
    const adminTrainRes = await trashMod.runBatchTrainingStatusUpdate(trainingAdapter, {
      uploadIds: trainingDbRows.map((r) => r.id),
      callerUserId: 'admin-1',
      isAdmin: true,
      trainingStatus: 'in_training',
    });
    assert.equal(adminTrainRes.httpStatus, 200);
    assert.equal(adminTrainRes.body.updatedCount, 1);
    assert.deepEqual(adminTrainRes.body.updatedIds, [trainingDbRows[0].id]);
    assert.equal(adminTrainRes.body.failedIds.length, 2);
    assert.equal(trainingDbRows[0].training_status, 'in_training');
    assert.equal(trainingDbRows[0].status, 'processing');

    // Mark Completed transitions from Training -> Completed
    const adminCompleteRes = await trashMod.runBatchTrainingStatusUpdate(trainingAdapter, {
      uploadIds: [trainingDbRows[0].id],
      callerUserId: 'admin-1',
      isAdmin: true,
      trainingStatus: 'completed',
    });
    assert.equal(adminCompleteRes.httpStatus, 200);
    assert.equal(trainingDbRows[0].training_status, 'completed');
    assert.equal(trainingDbRows[0].status, 'completed');

    // UI Tab Isolation: Active vs Training vs Trash
    const tabRecords = [
      { ...syntheticUploads[0], id: 'tab-active-1', created_at: '2026-12-03T10:00:00Z', status: 'queued', is_trashed: false, training_status: 'none' },
      { ...syntheticUploads[0], id: 'tab-active-done', created_at: '2026-12-03T10:01:00Z', status: 'completed', is_trashed: false, training_status: 'completed' },
      { ...syntheticUploads[0], id: 'tab-train-1', created_at: '2026-12-03T10:02:00Z', status: 'processing', is_trashed: false, training_status: 'in_training', training_queued_at: '2026-12-03T12:00:00Z' },
      { ...syntheticUploads[0], id: 'tab-train-2', created_at: '2026-12-03T10:03:00Z', status: 'processing', is_trashed: false, training_status: 'in_training', training_queued_at: '2026-12-03T12:05:00Z' },
      { ...syntheticUploads[0], id: 'tab-trash-1', created_at: '2026-12-03T10:04:00Z', status: 'queued', is_trashed: true, trashed_at: '2026-12-03T13:00:00Z', training_status: 'none' },
    ];
    const activeTabRows = bulkMod.filterUploadsForTable(tabRecords, {
      searchQuery: '',
      contributorIdFilter: 'all',
      statusFilter: 'all',
      datasetFilter: 'all',
      trashView: 'active',
    });
    assert.deepEqual(activeTabRows.map((r) => r.id), ['tab-active-1', 'tab-active-done']);

    const trainingTabRows = bulkMod.filterUploadsForTable(tabRecords, {
      searchQuery: '',
      contributorIdFilter: 'all',
      statusFilter: 'all',
      datasetFilter: 'all',
      trashView: 'training',
    });
    assert.deepEqual(trainingTabRows.map((r) => r.id), ['tab-train-1', 'tab-train-2']);

    const inTrainingStatusFilterRows = bulkMod.filterUploadsForTable(tabRecords, {
      searchQuery: '',
      contributorIdFilter: 'all',
      statusFilter: 'in_training',
      datasetFilter: 'all',
      trashView: 'training',
    });
    assert.deepEqual(inTrainingStatusFilterRows.map((r) => r.id), ['tab-train-1', 'tab-train-2']);

    // Chunked training action with AbortSignal cancels cleanly after first 25-item batch
    const trainCancelCtl = new AbortController();
    const bulkTrainRes = await bulkMod.runChunkedTrainingAction(
      visibleIds.slice(0, 50),
      async (chunk) => {
        trainCancelCtl.abort();
        return {
          ok: true,
          trainingStatus: 'in_training',
          updatedIds: chunk,
          failedIds: [],
          updatedCount: chunk.length,
          errors: [],
        };
      },
      { trainingStatus: 'in_training', chunkSize: 25, signal: trainCancelCtl.signal }
    );
    assert.equal(bulkTrainRes.cancelled, true);
    assert.equal(bulkTrainRes.updatedIds.length, 25);

    // Contributor / My Uploads view keeps all non-trashed uploads visible under Active (no Training tab)
    const contributorActiveRows = bulkMod.filterUploadsForTable(tabRecords, {
      searchQuery: '',
      contributorIdFilter: 'all',
      statusFilter: 'all',
      datasetFilter: 'all',
      trashView: 'active',
      includeTrainingInActive: true,
    });
    assert.deepEqual(
      contributorActiveRows.map((r) => r.id),
      ['tab-active-1', 'tab-active-done', 'tab-train-1', 'tab-train-2']
    );

    assert.equal(corpusUploadSrc.includes("action === 'training_status'"), true);
    assert.equal(corpusUploadSrc.includes('Forbidden: admin access is required to delete corpus archives.'), true);
    assert.equal(corpusUploadSrc.includes('Forbidden: admin access is required to move corpus archives to Trash.'), true);
    assert.equal(corpusApiSrc.includes(".eq('training_status', 'in_training')"), true);
    assert.equal(corpusApiSrc.includes("Forbidden: CLI key creator must hold admin role."), true);
    assert.equal(schemaSrc.includes("AND training_status = 'none'"), true);
    assert.equal(schemaSrc.includes('CREATE POLICY "Admins can delete uploads"'), true);
    assert.equal(schemaSrc.includes('CREATE POLICY "Admins can delete corpus objects"'), true);
    assert.equal(schemaSrc.includes('REVOKE ALL ON FUNCTION public.set_corpus_training_status_batch'), true);
    assert.equal(uploadsTableSrc.includes('const canManageTraining = Boolean(isAdmin && !adminFilterMineOnly)'), true);
    assert.equal(uploadsTableSrc.includes('{canManageTraining && ('), true);
    assert.equal(
      uploadsTableSrc.includes('{isAdmin && (uploadsLength > 0 || selectedIds.size > 0) && ('),
      true
    );
    assert.equal(uploadsTableSrc.includes('Training<span className="ml-1 opacity-70">{trainingCount.toLocaleString()}</span>'), true);
    assert.equal(uploadsTableSrc.includes('Send to Training'), true);
    assert.equal(uploadsTableSrc.includes('Mark Completed'), true);
    assert.equal(uploadsTableSrc.includes('Return to Active'), true);

    // ------------------------------------------------------------------
    // Scenario 26: Clock-Skew Session Calibration & Upload Preflight Session Guard
    // ------------------------------------------------------------------
    const clockOut = path.join(tempRoot, 'sessionClock.mjs');
    await esbuild({
      entryPoints: [path.resolve(process.cwd(), 'src/lib/sessionClock.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: clockOut,
    });
    const clockMod = await import(pathToFileURL(clockOut).href);

    const serverIat = 1796315528;
    const serverExp = serverIat + 3600;
    const clientSkewSec = 10692; // +178.2m ahead (Windows clock skew observed in Storage 403/429 incident)
    const skewedLocalNowSec = serverIat + clientSkewSec;
    const b64Url = (obj) =>
      Buffer.from(JSON.stringify(obj))
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
    const fakeJwt = `${b64Url({ alg: 'ES256', typ: 'JWT' })}.${b64Url({
      sub: '6aede8af-2a33-4604-a09d-63ed8e8d71d6',
      role: 'authenticated',
      iat: serverIat,
      exp: serverExp,
    })}.sig`;

    let capturedOffset = null;
    const memMap = new Map();
    const memStorage = {
      getItem: (k) => (memMap.has(k) ? memMap.get(k) : null),
      setItem: (k, v) => memMap.set(k, v),
      removeItem: (k) => memMap.delete(k),
    };
    const wrappedFetch = clockMod.createClockCalibratedFetch(
      async () =>
        new Response(
          JSON.stringify({
            access_token: fakeJwt,
            refresh_token: 'rt-1',
            expires_in: 3600,
            expires_at: serverExp,
            token_type: 'bearer',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        ),
      (offset) => {
        capturedOffset = offset;
      },
      () => skewedLocalNowSec * 1000
    );

    const authResp = await wrappedFetch(
      'https://vtvxsofkpbtreuzprfxg.supabase.co/auth/v1/token?grant_type=refresh_token',
      { method: 'POST' }
    );
    const calibratedJson = await authResp.json();
    assert.equal(capturedOffset, clientSkewSec);
    assert.equal(calibratedJson.access_token, fakeJwt);
    assert.equal(calibratedJson.expires_at, skewedLocalNowSec + 3600);
    assert.equal(calibratedJson.expires_at > skewedLocalNowSec, true);

    // Storage adapter repairs previously-saved uncalibrated session on read while leaving genuinely expired tokens expired
    memStorage.setItem(
      'sb-vtvxsofkpbtreuzprfxg-auth-token',
      JSON.stringify({ access_token: fakeJwt, expires_at: serverExp })
    );
    const clockStorage = clockMod.createClockAwareAuthStorage(memStorage, () => capturedOffset);
    const reloadedSession = JSON.parse(clockStorage.getItem('sb-vtvxsofkpbtreuzprfxg-auth-token'));
    assert.equal(reloadedSession.expires_at, serverExp + clientSkewSec);
    assert.equal(reloadedSession.access_token, fakeJwt);

    const oldJwt = `${b64Url({ alg: 'ES256', typ: 'JWT' })}.${b64Url({
      sub: '6aede8af-2a33-4604-a09d-63ed8e8d71d6',
      iat: serverIat - 10800,
      exp: serverIat - 7200,
    })}.sig`;
    memStorage.setItem(
      'sb-vtvxsofkpbtreuzprfxg-auth-token',
      JSON.stringify({ access_token: oldJwt, expires_at: serverIat - 7200 })
    );
    const reloadedExpired = JSON.parse(clockStorage.getItem('sb-vtvxsofkpbtreuzprfxg-auth-token'));
    assert.equal(reloadedExpired.expires_at < skewedLocalNowSec, true);

    const supabaseClientSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/supabase.ts'),
      'utf8'
    );
    const uploadZoneSrcForSession = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/UploadZone.tsx'),
      'utf8'
    );
    const authContextSrcForSession = fs.readFileSync(
      path.resolve(process.cwd(), 'src/context/AuthContext.tsx'),
      'utf8'
    );
    assert.equal(supabaseClientSrc.includes('createClockCalibratedFetch'), true);
    assert.equal(supabaseClientSrc.includes('createClockAwareAuthStorage'), true);
    assert.equal(uploadZoneSrcForSession.includes('supabase.auth.getSession()'), true);
    assert.equal(uploadZoneSrcForSession.includes('supabase.auth.refreshSession()'), true);
    assert.equal(authContextSrcForSession.includes("event === 'TOKEN_REFRESHED'"), true);
    assert.equal(uploadsTableSrc.includes('currentUserId'), true);

    // ------------------------------------------------------------------
    // Scenario 27: Quality Check Stage, API/CLI Compare/Fix & Promotion Workflow
    // ------------------------------------------------------------------
    const qcMigrationSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261203235500_quality_check_workflow.sql'),
      'utf8'
    );
    for (const sqlDoc of [schemaSrc, qcMigrationSql]) {
      assert.equal(sqlDoc.includes('in_quality_queue BOOLEAN NOT NULL DEFAULT false'), true);
      assert.equal(
        sqlDoc.includes("CHECK (quality_status IN ('unchecked', 'in_quality_check', 'needs_fix', 'quality_passed'))"),
        true
      );
      assert.equal(sqlDoc.includes('chk_corpus_uploads_queue_exclusivity'), true);
      assert.equal(sqlDoc.includes('set_corpus_quality_status_batch'), true);
      assert.equal(sqlDoc.includes('idx_corpus_uploads_quality_queue'), true);
      assert.equal(sqlDoc.includes("AND quality_status = 'unchecked'"), true);
      assert.equal(sqlDoc.includes('REVOKE ALL ON FUNCTION public.set_corpus_quality_status_batch'), true);
    }

    // Quality Check Edge handler: admin-only & state transition enforcement
    const qcDbRows = [
      {
        id: '22222222-2222-4222-8222-222222222201',
        uploaded_by: 'mushfiqur-1',
        storage_path: 'mushfiqur-1/a.zip',
        original_filename: 'corpus_m1.zip',
        status: 'queued',
        is_trashed: false,
        in_quality_queue: false,
        quality_status: 'unchecked',
        quality_notes: null,
        training_status: 'none',
      },
      {
        id: '22222222-2222-4222-8222-222222222202',
        uploaded_by: 'mushfiqur-1',
        storage_path: 'mushfiqur-1/b.zip',
        original_filename: 'corpus_m2.zip',
        status: 'failed',
        is_trashed: false,
        in_quality_queue: false,
        quality_status: 'unchecked',
        quality_notes: null,
        training_status: 'none',
      },
      {
        id: '22222222-2222-4222-8222-222222222203',
        uploaded_by: 'mushfiqur-1',
        storage_path: 'mushfiqur-1/c.zip',
        original_filename: 'corpus_m3.zip',
        status: 'queued',
        is_trashed: true,
        in_quality_queue: false,
        quality_status: 'unchecked',
        quality_notes: null,
        training_status: 'none',
      },
    ];
    const qcAdapter = {
      async fetchTargetUploads(ids) {
        const set = new Set(ids.map((id) => id.toLowerCase()));
        return qcDbRows.filter((r) => set.has(r.id.toLowerCase()));
      },
      async updateQualityStatus({
        uploadIds,
        inQualityQueue,
        qualityStatus,
        qualityNotes,
        updateNotes,
      }) {
        const updated = [];
        for (const id of uploadIds) {
          const row = qcDbRows.find((r) => r.id.toLowerCase() === id.toLowerCase());
          if (!row || row.is_trashed || row.status === 'failed') continue;
          if (typeof inQualityQueue === 'boolean') row.in_quality_queue = inQualityQueue;
          else if (qualityStatus === 'in_quality_check') row.in_quality_queue = true;
          else if (qualityStatus === 'unchecked') row.in_quality_queue = false;
          if (qualityStatus) row.quality_status = qualityStatus;
          if (updateNotes) row.quality_notes = qualityNotes;
          if (row.in_quality_queue && row.training_status === 'in_training') {
            row.training_status = 'none';
          }
          updated.push(row.id);
        }
        return { updatedIds: updated, updatedCount: updated.length };
      },
    };

    // Regular contributor cannot invoke Quality Check mutations
    const contribQcTry = await trashMod.runBatchQualityStatusUpdate(qcAdapter, {
      uploadIds: [qcDbRows[0].id],
      callerUserId: 'mushfiqur-1',
      isAdmin: false,
      inQualityQueue: true,
      qualityStatus: 'in_quality_check',
    });
    assert.equal(contribQcTry.httpStatus, 403);

    // Admin sends mixed selection: active succeeds, failed/trashed are rejected cleanly
    const adminQcEnqueue = await trashMod.runBatchQualityStatusUpdate(qcAdapter, {
      uploadIds: qcDbRows.map((r) => r.id),
      callerUserId: 'admin-1',
      isAdmin: true,
      inQualityQueue: true,
      qualityStatus: 'in_quality_check',
    });
    assert.equal(adminQcEnqueue.httpStatus, 200);
    assert.deepEqual(adminQcEnqueue.body.updatedIds, [qcDbRows[0].id]);
    assert.equal(adminQcEnqueue.body.failedIds.length, 2);
    assert.equal(qcDbRows[0].in_quality_queue, true);
    assert.equal(qcDbRows[0].quality_status, 'in_quality_check');

    // Mark needs_fix with notes while keeping item in Quality Check queue
    const adminNeedsFix = await trashMod.runBatchQualityStatusUpdate(qcAdapter, {
      uploadIds: [qcDbRows[0].id],
      callerUserId: 'admin-1',
      isAdmin: true,
      qualityStatus: 'needs_fix',
      qualityNotes: 'Repeated prefix detected',
      updateNotes: true,
    });
    assert.equal(adminNeedsFix.httpStatus, 200);
    assert.equal(qcDbRows[0].in_quality_queue, true);
    assert.equal(qcDbRows[0].quality_status, 'needs_fix');
    assert.equal(qcDbRows[0].quality_notes, 'Repeated prefix detected');

    // Mark quality_passed, then Move to Active (preserving quality_passed)
    const adminQcPassed = await trashMod.runBatchQualityStatusUpdate(qcAdapter, {
      uploadIds: [qcDbRows[0].id],
      callerUserId: 'admin-1',
      isAdmin: true,
      qualityStatus: 'quality_passed',
    });
    assert.equal(adminQcPassed.httpStatus, 200);
    assert.equal(qcDbRows[0].in_quality_queue, true);
    assert.equal(qcDbRows[0].quality_status, 'quality_passed');

    const adminMoveActive = await trashMod.runBatchQualityStatusUpdate(qcAdapter, {
      uploadIds: [qcDbRows[0].id],
      callerUserId: 'admin-1',
      isAdmin: true,
      inQualityQueue: false,
    });
    assert.equal(adminMoveActive.httpStatus, 200);
    assert.equal(qcDbRows[0].in_quality_queue, false);
    assert.equal(qcDbRows[0].quality_status, 'quality_passed');

    // Simulate filtering 550 Mushfiqur archives out of 800 total + Select All + Chunked QC transition
    const mushfiqurUploads = Array.from({ length: 800 }, (_, i) => {
      const isMushfiqur = i < 550;
      return {
        ...syntheticUploads[0],
        id: `qc-row-${String(i).padStart(4, '0')}`,
        batch_id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
        uploaded_by: isMushfiqur ? 'contrib-mushfiqur' : 'contrib-other',
        original_filename: `archive_${i + 1}.zip`,
        status: 'queued',
        is_trashed: false,
        in_quality_queue: false,
        quality_status: 'unchecked',
        training_status: 'none',
        created_at: new Date(Date.UTC(2026, 11, 3, 0, i)).toISOString(),
        uploader_profile: {
          id: isMushfiqur ? 'contrib-mushfiqur' : 'contrib-other',
          email: isMushfiqur ? 'mushfiqur@example.com' : 'other@example.com',
          full_name: isMushfiqur ? 'Mushfiqur Rahim' : 'Other Contributor',
          role: 'contributor',
        },
      };
    });
    const mushfiqurFiltered = bulkMod.filterUploadsForTable(mushfiqurUploads, {
      searchQuery: '',
      contributorIdFilter: 'contrib-mushfiqur',
      statusFilter: 'all',
      datasetFilter: 'all',
      trashView: 'active',
    });
    assert.equal(mushfiqurFiltered.length, 550);
    const mushfiqurSelected = bulkMod.selectAllVisible(
      new Set(),
      mushfiqurFiltered.map((u) => u.id)
    );
    assert.equal(mushfiqurSelected.size, 550);

    const bulkQcRes = await bulkMod.runChunkedQualityAction(
      Array.from(mushfiqurSelected),
      async (chunk) => ({
        ok: true,
        inQualityQueue: true,
        qualityStatus: 'in_quality_check',
        updatedIds: chunk,
        failedIds: [],
        updatedCount: chunk.length,
        errors: [],
      }),
      {
        inQualityQueue: true,
        qualityStatus: 'in_quality_check',
        chunkSize: 25,
      }
    );
    assert.equal(bulkQcRes.ok, true);
    assert.equal(bulkQcRes.updatedIds.length, 550);

    // 4-tab isolation check: Active vs Quality Check vs Training vs Trash
    const fourTabRecords = [
      { ...syntheticUploads[0], id: 't4-active', status: 'queued', is_trashed: false, in_quality_queue: false, quality_status: 'unchecked', training_status: 'none' },
      { ...syntheticUploads[0], id: 't4-qc-review', status: 'queued', is_trashed: false, in_quality_queue: true, quality_status: 'in_quality_check', training_status: 'none' },
      { ...syntheticUploads[0], id: 't4-qc-fix', status: 'queued', is_trashed: false, in_quality_queue: true, quality_status: 'needs_fix', quality_notes: 'Fix JSONL', training_status: 'none' },
      { ...syntheticUploads[0], id: 't4-qc-pass', status: 'queued', is_trashed: false, in_quality_queue: true, quality_status: 'quality_passed', training_status: 'none' },
      { ...syntheticUploads[0], id: 't4-train', status: 'processing', is_trashed: false, in_quality_queue: false, quality_status: 'quality_passed', training_status: 'in_training' },
      { ...syntheticUploads[0], id: 't4-trash', status: 'queued', is_trashed: true, in_quality_queue: false, quality_status: 'unchecked', training_status: 'none' },
    ];
    assert.deepEqual(
      bulkMod.filterUploadsForTable(fourTabRecords, {
        searchQuery: '', contributorIdFilter: 'all', statusFilter: 'all', datasetFilter: 'all', trashView: 'active',
      }).map((r) => r.id),
      ['t4-active']
    );
    assert.deepEqual(
      bulkMod.filterUploadsForTable(fourTabRecords, {
        searchQuery: '', contributorIdFilter: 'all', statusFilter: 'all', datasetFilter: 'all', trashView: 'quality_check',
      }).map((r) => r.id),
      ['t4-qc-review', 't4-qc-fix', 't4-qc-pass']
    );
    assert.deepEqual(
      bulkMod.filterUploadsForTable(fourTabRecords, {
        searchQuery: '', contributorIdFilter: 'all', statusFilter: 'needs_fix', datasetFilter: 'all', trashView: 'quality_check',
      }).map((r) => r.id),
      ['t4-qc-fix']
    );
    assert.deepEqual(
      bulkMod.filterUploadsForTable(fourTabRecords, {
        searchQuery: '', contributorIdFilter: 'all', statusFilter: 'all', datasetFilter: 'all', trashView: 'training',
      }).map((r) => r.id),
      ['t4-train']
    );

    // Mock HTTP server test for craftly-corpus CLI Quality Check API actions (pull queue, replace ZIP, mark passed, promote to Active)
    const qcMockKey = 'cfk_live_qc_test_key_0000000000000000000000000000';
    const origZipBuf = buildValidZipBuffer(
      'corpus.jsonl',
      JSON.stringify({ prompt: 'Old bad prefix sample', response: 'ok' }) + '\n'
    );
    const fixedZipBuf = buildValidZipBuffer(
      'corpus.jsonl',
      JSON.stringify({ prompt: 'Clean verified sample', response: 'ok' }) + '\n'
    );
    const qcMockState = {
      id: '33333333-3333-4333-8333-333333333301',
      batch_id: '44444444-4444-4444-8444-444444444401',
      corpus_seq: 701,
      uploaded_by: 'mushfiqur-1',
      contributor_name: 'Mushfiqur Rahim',
      contributor_email: 'mushfiqur@example.com',
      original_filename: 'mushfiqur_batch_1.zip',
      storage_path: 'mushfiqur-1/mushfiqur_batch_1.zip',
      file_size_bytes: origZipBuf.length,
      sha256: crypto.createHash('sha256').update(origZipBuf).digest('hex'),
      status: 'queued',
      training_status: 'none',
      in_quality_queue: true,
      quality_status: 'in_quality_check',
      quality_notes: null,
      zipBuf: origZipBuf,
    };

    const qcServer = http.createServer(async (req, res) => {
      const reqUrl = new URL(req.url, `http://${req.headers.host}`);
      if (reqUrl.pathname === '/qc-download/1') {
        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Length': String(qcMockState.zipBuf.length),
        });
        res.end(qcMockState.zipBuf);
        return;
      }
      if (reqUrl.pathname !== '/functions/v1/corpus-api') {
        res.writeHead(404).end(JSON.stringify({ error: 'Not found' }));
        return;
      }
      if ((req.headers.authorization || '') !== `Bearer ${qcMockKey}`) {
        res.writeHead(401).end(JSON.stringify({ error: 'Unauthorized' }));
        return;
      }
      const action = (reqUrl.searchParams.get('action') || '').toLowerCase();
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const rawBody = Buffer.concat(chunks);

      if (action === 'quality_queue') {
        const contrib = (reqUrl.searchParams.get('contributor') || '').toLowerCase();
        const matches =
          qcMockState.in_quality_queue &&
          (!contrib || qcMockState.contributor_name.toLowerCase().includes(contrib));
        const corpora = matches
          ? [
              {
                ...qcMockState,
                zipBuf: undefined,
                filename: formatSerialFilename(qcMockState.corpus_seq),
                download_url: `http://${req.headers.host}/qc-download/1`,
                expires_in_seconds: 120,
              },
            ]
          : [];
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ mode: 'quality_queue', count: corpora.length, total_count: corpora.length, has_more: false, corpora }));
        return;
      }
      if (action === 'quality_replace') {
        qcMockState.zipBuf = rawBody;
        qcMockState.file_size_bytes = rawBody.length;
        qcMockState.sha256 = crypto.createHash('sha256').update(rawBody).digest('hex');
        qcMockState.quality_status = reqUrl.searchParams.get('quality_status') || 'quality_passed';
        qcMockState.quality_notes = req.headers['x-quality-notes'] ? String(req.headers['x-quality-notes']) : qcMockState.quality_notes;
        if (reqUrl.searchParams.get('move_to_active') === '1') qcMockState.in_quality_queue = false;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, action: 'replace_archive', ...qcMockState, zipBuf: undefined }));
        return;
      }
      if (action === 'quality_status' || action === 'move_to_active' || action === 'send_to_quality_check') {
        const body = rawBody.length > 0 ? JSON.parse(rawBody.toString('utf8')) : {};
        if (typeof body.move_to_active === 'boolean') qcMockState.in_quality_queue = !body.move_to_active;
        else if (action === 'move_to_active') qcMockState.in_quality_queue = false;
        else if (action === 'send_to_quality_check') qcMockState.in_quality_queue = true;
        if (body.quality_status) qcMockState.quality_status = body.quality_status;
        if (body.quality_notes !== undefined) qcMockState.quality_notes = body.quality_notes;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, updated_count: 1, updated_batches: [{ ...qcMockState, zipBuf: undefined }] }));
        return;
      }
      res.writeHead(404).end(JSON.stringify({ error: `Unhandled action: ${action}` }));
    });

    await new Promise((resolve) => qcServer.listen(0, '127.0.0.1', resolve));
    try {
      const qcAddr = qcServer.address();
      const qcApiUrl = `http://127.0.0.1:${qcAddr.port}/functions/v1/corpus-api`;
      const qcPullDir = path.join(tempRoot, 'qc-pulled');
      const qcStateFile = path.join(qcPullDir, '.craftly-quality-check.json');

      const qcSyncRes = await syncCorpus({
        apiUrl: qcApiUrl,
        apiKey: qcMockKey,
        outDir: qcPullDir,
        stateFile: qcStateFile,
        mode: 'quality_queue',
        contributor: 'Mushfiqur',
      });
      assert.equal(qcSyncRes.mode, 'quality_queue');
      assert.equal(qcSyncRes.newly_downloaded, 1);

      const fixedZipFile = path.join(tempRoot, 'fixed_701.zip');
      fs.writeFileSync(fixedZipFile, fixedZipBuf);
      const replaceRes = await replaceQualityArchive({
        apiUrl: qcApiUrl,
        apiKey: qcMockKey,
        filePath: fixedZipFile,
        batchId: qcMockState.batch_id,
        qualityStatus: 'quality_passed',
        notes: 'Stripped repeated prompt prefix',
        moveToActive: false,
      });
      assert.equal(replaceRes.ok, true);
      assert.equal(replaceRes.quality_status, 'quality_passed');
      assert.equal(qcMockState.in_quality_queue, true);
      assert.equal(qcMockState.sha256, crypto.createHash('sha256').update(fixedZipBuf).digest('hex'));

      const promoteRes = await updateQualityStatus({
        apiUrl: qcApiUrl,
        apiKey: qcMockKey,
        action: 'move_to_active',
        moveToActive: true,
        fromStateFile: qcStateFile,
      });
      assert.equal(promoteRes.ok, true);
      assert.equal(promoteRes.updated_count, 1);
      assert.equal(qcMockState.in_quality_queue, false);
      assert.equal(qcMockState.quality_status, 'quality_passed');
    } finally {
      qcServer.close();
    }

    assert.equal(corpusUploadSrc.includes("action === 'quality_status'"), true);
    assert.equal(corpusUploadSrc.includes('Forbidden: admin access is required to manage Quality Check.'), true);
    assert.equal(corpusApiSrc.includes('isQualityQueueRoute'), true);
    assert.equal(corpusApiSrc.includes('isQualityReplaceRoute'), true);
    assert.equal(corpusApiSrc.includes(".eq('in_quality_queue', true)"), true);
    assert.equal(corpusApiSrc.includes(".eq('in_quality_queue', false)"), true);
    assert.equal(uploadsTableSrc.includes('Quality Check<span className="ml-1 opacity-70">{qualityCheckCount.toLocaleString()}</span>'), true);
    assert.equal(uploadsTableSrc.includes('Send to Quality Check'), true);
    assert.equal(uploadsTableSrc.includes('Mark Quality Passed'), true);
    assert.equal(uploadsTableSrc.includes('Move to Active'), true);
    assert.equal(uploadsTableSrc.includes("in_quality_queue: trainingStatus === 'in_training' ? false"), true);

    // ------------------------------------------------------------------
    // Scenario 28: Isolated Audit Reference ZIP, Agent Key Prompt & Training Notebook Guide
    // ------------------------------------------------------------------
    const auditRefMigrationSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261204003000_audit_reference_archives.sql'),
      'utf8'
    );
    for (const sqlDoc of [schemaSrc, auditRefMigrationSql]) {
      assert.equal(sqlDoc.includes("'corpus-audit-references'"), true);
      assert.equal(sqlDoc.includes('CREATE TABLE IF NOT EXISTS public.audit_reference_archives'), true);
      assert.equal(sqlDoc.includes('uq_audit_reference_archives_single_active'), true);
      assert.equal(sqlDoc.includes('Admins manage audit reference archives select'), true);
      assert.equal(sqlDoc.includes('Admins select audit reference objects'), true);
    }

    assert.equal(corpusUploadSrc.includes("action === 'audit_reference'"), true);
    assert.equal(corpusUploadSrc.includes('Forbidden: admin access is required to manage Audit Reference archives.'), true);
    assert.equal(corpusApiSrc.includes('fetchActiveAuditReference'), true);
    assert.equal(corpusApiSrc.includes("subPath === '/audit-reference'"), true);
    assert.equal(corpusApiSrc.includes("updatePatch.in_quality_queue = false"), true);
    assert.equal(uploadsTableSrc.includes('Upload Reference ZIP'), true);
    assert.equal(uploadsTableSrc.includes('Copy Agent Prompt'), true);
    assert.equal(uploadsTableSrc.includes('Training API / Notebook Guide'), true);

    // Test bundle of agentGuides.ts prompt & training notebook builders
    const guidesOut = path.join(tempRoot, 'agentGuides.mjs');
    await esbuild({
      entryPoints: [path.resolve(process.cwd(), 'src/lib/agentGuides.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: guidesOut,
    });
    const guidesMod = await import(pathToFileURL(guidesOut).href);

    const builtPrompt = guidesMod.buildAuditAgentPrompt({
      apiBaseUrl: 'https://vtvxsofkpbtreuzprfxg.supabase.co/functions/v1/corpus-api',
      cliKey: 'cfk_live_agent_test_key',
      referenceFilename: 'gold_reference_v21.zip',
      referenceSha256: 'abc123',
      auditCount: 550,
      contributorLabel: 'Mushfiqur Rahim',
    });
    assert.equal(builtPrompt.includes('cfk_live_agent_test_key'), true);
    assert.equal(builtPrompt.includes('gold_reference_v21.zip'), true);
    assert.equal(builtPrompt.includes('action=audit_reference'), true);
    assert.equal(builtPrompt.includes('action=quality_queue'), true);
    assert.equal(builtPrompt.includes('action=quality_replace'), true);

    const builtTraining = guidesMod.buildTrainingGuideSnippets({
      apiBaseUrl: 'https://vtvxsofkpbtreuzprfxg.supabase.co/functions/v1/corpus-api',
      cliKey: 'cfk_live_train_test_key',
    });
    assert.equal(builtTraining.notebookPython.includes('action=training_queue'), true);
    assert.equal(builtTraining.cliWorkflow.includes('--training-queue'), true);
    assert.equal(builtTraining.cliWorkflow.includes('--complete'), true);
    assert.equal(builtTraining.curlCheckAndComplete.includes('action=complete'), true);

    // CLI fetchAuditReference end-to-end test against isolated reference endpoint
    const refZipBuf = buildValidZipBuffer(
      'CASES.jsonl',
      JSON.stringify({ cid: 'ref-1', prompt: 'Reference case prompt', response: 'Reference answer' }) + '\n'
    );
    const refSha = crypto.createHash('sha256').update(refZipBuf).digest('hex');
    const refKey = 'cfk_live_ref_test_key_0000000000000000000000000000';
    const refServer = http.createServer((req, res) => {
      const reqUrl = new URL(req.url, `http://${req.headers.host}`);
      if (reqUrl.pathname === '/ref-dl/ref.zip') {
        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Length': String(refZipBuf.length),
        });
        res.end(refZipBuf);
        return;
      }
      if ((req.headers.authorization || '') !== `Bearer ${refKey}`) {
        res.writeHead(401).end(JSON.stringify({ error: 'Unauthorized' }));
        return;
      }
      if (reqUrl.searchParams.get('action') === 'audit_reference') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            ok: true,
            reference: {
              id: '55555555-5555-4555-8555-555555555501',
              original_filename: 'gold_reference_v21.zip',
              storage_path: 'references/gold_reference_v21.zip',
              bucket: 'corpus-audit-references',
              file_size_bytes: refZipBuf.length,
              sha256: refSha,
              download_url: `http://${req.headers.host}/ref-dl/ref.zip`,
              expires_in_seconds: 120,
            },
          })
        );
        return;
      }
      res.writeHead(404).end(JSON.stringify({ error: 'Not found' }));
    });
    await new Promise((resolve) => refServer.listen(0, '127.0.0.1', resolve));
    try {
      const refAddr = refServer.address();
      const refOutDir = path.join(tempRoot, 'ref-pulled');
      const refPull = await fetchAuditReference({
        apiUrl: `http://127.0.0.1:${refAddr.port}/functions/v1/corpus-api`,
        apiKey: refKey,
        outDir: refOutDir,
        download: true,
      });
      assert.equal(refPull.ok, true);
      assert.equal(refPull.verified_sha256, refSha);
      assert.equal(fs.existsSync(refPull.downloaded_to), true);
    } finally {
      refServer.close();
    }

    // ------------------------------------------------------------------
    // Scenario 30: Per-User SWR Uploads Cache, Role Isolation, Parallel Fetch & DB Stats RPC
    // ------------------------------------------------------------------
    const uploadsCacheBundle = path.join(tempRoot, 'uploadsCache.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/lib/uploadsCache.ts')],
      bundle: true,
      platform: 'neutral',
      format: 'esm',
      target: 'node20',
      outfile: uploadsCacheBundle,
    });
    const cacheMod = await import(pathToFileURL(uploadsCacheBundle).href);

    function createMockStorage(maxBytes = 2_000_000) {
      const map = new Map();
      return {
        get length() {
          return map.size;
        },
        key(index) {
          return Array.from(map.keys())[index] ?? null;
        },
        getItem(k) {
          return map.has(k) ? map.get(k) : null;
        },
        setItem(k, v) {
          const val = String(v);
          let total = val.length;
          for (const [ek, ev] of map.entries()) {
            if (ek !== k) total += ev.length;
          }
          if (total > maxBytes) {
            throw new Error('QuotaExceededError');
          }
          map.set(k, val);
        },
        removeItem(k) {
          map.delete(k);
        },
      };
    }

    const mockStorage = createMockStorage();
    const adminUid = '11111111-1111-4111-8111-111111111101';
    const contribUid = '22222222-2222-4222-8222-222222222202';
    const sampleContributors = [
      {
        id: contribUid,
        email: 'contrib@example.com',
        full_name: 'Contributor One',
        role: 'contributor',
        is_admin: false,
        upload_count: 1,
        total_size_bytes: 2048,
      },
    ];
    const sampleRows = [
      {
        ...syntheticUploads[0],
        id: 'swr-row-1',
        uploaded_by: contribUid,
        uploader_profile: {
          id: contribUid,
          email: 'contrib@example.com',
          full_name: 'Contributor One',
          role: 'contributor',
        },
      },
    ];

    const wroteAdmin = cacheMod.writeUploadsSnapshot(
      {
        userId: adminUid,
        scope: 'admin_all',
        isAdmin: true,
        uploads: sampleRows,
        contributors: sampleContributors,
        now: 1_700_000_000_000,
      },
      mockStorage
    );
    assert.equal(wroteAdmin, true);

    // Stripped redundant uploader_profile in serialized cache, then reconstructed cleanly on read
    const rawCached = JSON.parse(
      mockStorage.getItem(cacheMod.buildUploadsCacheKey(adminUid, 'admin_all'))
    );
    assert.equal('uploader_profile' in rawCached.uploads[0], false);

    const adminRead = cacheMod.readUploadsSnapshot(adminUid, 'admin_all', true, {
      storage: mockStorage,
      now: 1_700_000_060_000,
    });
    assert.ok(adminRead);
    assert.equal(adminRead.uploads.length, 1);
    assert.equal(adminRead.uploads[0].uploader_profile?.email, 'contrib@example.com');

    // Cross-user & role-downgrade isolation: contributor or different user CANNOT read admin snapshot
    assert.equal(
      cacheMod.readUploadsSnapshot(adminUid, 'admin_all', false, {
        storage: mockStorage,
        now: 1_700_000_060_000,
      }),
      null
    );
    assert.equal(
      cacheMod.readUploadsSnapshot(contribUid, 'admin_all', true, {
        storage: mockStorage,
        now: 1_700_000_060_000,
      }),
      null
    );

    // Expired cache (> maxAgeMs) is ignored and evicted
    assert.equal(
      cacheMod.readUploadsSnapshot(adminUid, 'admin_all', true, {
        storage: mockStorage,
        now: 1_700_000_000_000 + cacheMod.DEFAULT_UPLOADS_CACHE_MAX_AGE_MS + 1000,
      }),
      null
    );
    assert.equal(
      mockStorage.getItem(cacheMod.buildUploadsCacheKey(adminUid, 'admin_all')),
      null
    );

    // Sign-out clears user snapshots
    cacheMod.writeUploadsSnapshot(
      {
        userId: adminUid,
        scope: 'admin_all',
        isAdmin: true,
        uploads: sampleRows,
        contributors: sampleContributors,
        now: 1_700_000_000_000,
      },
      mockStorage
    );
    cacheMod.clearUploadsSnapshots(adminUid, mockStorage);
    assert.equal(mockStorage.length, 0);

    // Verify fast non-blocking cached auth hydration, parallel SWR fetch & DB RPC/indexes
    const uploadsTableLatestSrc = readUploadsModuleBundle();
    const authContextLatestSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/context/AuthContext.tsx'),
      'utf8'
    );
    const schemaLatestSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/schema.sql'),
      'utf8'
    );
    const fastMigrationSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'supabase/migrations/20261204223000_fast_oversight_indexes_and_stats_rpc.sql'
      ),
      'utf8'
    );
    const scale1mMigrationSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'supabase/migrations/20261205120000_scale_1m_indexes_counters_and_pagination.sql'
      ),
      'utf8'
    );
    const corpusUploadLatestSrc = readCorpusUploadSource();
    assert.equal(authContextLatestSrc.includes('clearUploadsSnapshots'), true);
    assert.equal(authContextLatestSrc.includes('if (hasCachedProfile)'), true);
    assert.equal(uploadsTableLatestSrc.includes('readUploadsSnapshot'), true);
    assert.equal(uploadsTableLatestSrc.includes('writeUploadsSnapshot'), true);
    assert.equal(uploadsTableLatestSrc.includes('fetchCorpusUploadsPageRpc('), true);
    assert.equal(uploadsTableLatestSrc.includes('fetchEdgeContributorsDirectory('), true);
    assert.equal(schemaLatestSrc.includes('get_corpus_contributor_stats'), true);
    assert.equal(schemaLatestSrc.includes('idx_corpus_uploads_active_uploader_bytes'), true);
    assert.equal(fastMigrationSrc.includes('get_corpus_contributor_stats'), true);
    assert.equal(fastMigrationSrc.includes('idx_audit_reference_archives_uploaded_by'), true);

    // ------------------------------------------------------------------
    // Scenario 31: 1M+ Scale Server-Side Pagination, O(1) Oversight Counters,
    // Trigram/Composite Indexes & Bounded SWR Cache
    // ------------------------------------------------------------------
    const oneMillionTotal = 1_000_000;
    const page1Ids = Array.from({ length: bulkMod.SERVER_PAGE_SIZE }, (_, i) => ({
      id: `p1-${i}`,
    }));
    const page2Ids = Array.from({ length: bulkMod.SERVER_PAGE_SIZE }, (_, i) => ({
      id: `p2-${i}`,
    }));
    const lastPartialPageIds = Array.from({ length: 50 }, (_, i) => ({
      id: `plast-${i}`,
    }));

    const descPage1Serials = bulkMod.computePaginatedSerialMap(
      page1Ids,
      oneMillionTotal,
      0,
      'desc'
    );
    assert.equal(descPage1Serials.get('p1-0'), 1_000_000);
    assert.equal(descPage1Serials.get('p1-99'), 999_901);

    const descPage2Serials = bulkMod.computePaginatedSerialMap(
      page2Ids,
      oneMillionTotal,
      100,
      'desc'
    );
    assert.equal(descPage2Serials.get('p2-0'), 999_900);
    assert.equal(descPage2Serials.get('p2-99'), 999_801);

    const descLastSerials = bulkMod.computePaginatedSerialMap(
      lastPartialPageIds,
      oneMillionTotal,
      999_950,
      'desc'
    );
    assert.equal(descLastSerials.get('plast-0'), 50);
    assert.equal(descLastSerials.get('plast-49'), 1);

    const ascPage3Serials = bulkMod.computePaginatedSerialMap(
      page2Ids,
      oneMillionTotal,
      200,
      'asc'
    );
    assert.equal(ascPage3Serials.get('p2-0'), 201);
    assert.equal(ascPage3Serials.get('p2-99'), 300);

    // Bounded v2 SWR cache must never persist more than SERVER_PAGE_SIZE (100) rows
    const oversizedRows = Array.from({ length: 250 }, (_, i) => ({
      ...syntheticUploads[0],
      id: `scale-row-${i}`,
      uploaded_by: contribUid,
    }));
    const oneMillionSummary = {
      tab_counts: {
        active: 1_000_000,
        quality_check: 250,
        training: 1500,
        trashed: 42,
      },
      status_counts: {
        all: 1_000_000,
        queued: 999_500,
        in_quality_check: 0,
        needs_fix: 100,
        quality_passed: 300,
        in_training: 0,
        completed: 95,
        failed: 5,
      },
      filtered_total: 1_000_000,
      datasets: ['default-corpus'],
    };
    const scaleCacheStorage = createMockStorage();
    assert.equal(
      cacheMod.writeUploadsSnapshot(
        {
          userId: adminUid,
          scope: 'admin_all',
          isAdmin: true,
          uploads: oversizedRows,
          contributors: sampleContributors,
          summary: oneMillionSummary,
          now: 1_700_000_000_000,
        },
        scaleCacheStorage
      ),
      true
    );
    const rawScalePayload = JSON.parse(
      scaleCacheStorage.getItem(cacheMod.buildUploadsCacheKey(adminUid, 'admin_all'))
    );
    assert.equal(rawScalePayload.version, 2);
    assert.equal(rawScalePayload.uploads.length, bulkMod.SERVER_PAGE_SIZE);
    const hydratedScaleSnap = cacheMod.readUploadsSnapshot(adminUid, 'admin_all', true, {
      storage: scaleCacheStorage,
      now: 1_700_000_010_000,
    });
    assert.ok(hydratedScaleSnap);
    assert.equal(hydratedScaleSnap.uploads.length, bulkMod.SERVER_PAGE_SIZE);
    assert.equal(hydratedScaleSnap.summary?.tab_counts.active, 1_000_000);
    assert.equal(hydratedScaleSnap.summary?.filtered_total, 1_000_000);

    // Contract checks for 1M+ SQL migration, schema.sql, Edge Function & UI pagination
    for (const sqlDoc of [schemaLatestSrc, scale1mMigrationSrc]) {
      assert.equal(sqlDoc.includes('pg_trgm'), true);
      assert.equal(sqlDoc.includes('idx_corpus_uploads_filename_trgm'), true);
      assert.equal(sqlDoc.includes('idx_corpus_uploads_active_tab_created_at'), true);
      assert.equal(sqlDoc.includes('idx_corpus_uploads_qc_tab_sort'), true);
      assert.equal(sqlDoc.includes('idx_corpus_uploads_training_tab_sort'), true);
      assert.equal(sqlDoc.includes('idx_corpus_uploads_trash_tab_sort'), true);
      assert.equal(sqlDoc.includes('corpus_oversight_counters'), true);
      assert.equal(sqlDoc.includes('trg_corpus_uploads_counters_ins'), true);
      assert.equal(sqlDoc.includes('list_corpus_uploads_page'), true);
      assert.equal(sqlDoc.includes('list_corpus_upload_ids'), true);
      assert.equal(sqlDoc.includes('get_corpus_oversight_summary'), true);
      assert.equal(sqlDoc.includes('run_corpus_storage_and_index_audit'), true);
    }
    assert.equal(corpusUploadLatestSrc.includes("rpc('run_corpus_storage_and_index_audit')"), true);
    assert.equal(uploadsTableLatestSrc.includes("rpc('list_corpus_uploads_page'"), true);
    assert.equal(uploadsTableLatestSrc.includes("rpc('get_corpus_oversight_summary'"), true);
    assert.equal(uploadsTableLatestSrc.includes("rpc('list_corpus_upload_ids'"), true);
    assert.equal(uploadsTableLatestSrc.includes('computePaginatedSerialMap'), true);
    assert.equal(uploadsTableLatestSrc.includes('SERVER_PAGE_SIZE'), true);

    // ------------------------------------------------------------------
    // Scenario 32: Transient Network Retry & Friendly Error Formatting (CliAccessCard)
    // ------------------------------------------------------------------
    const networkRetryBundle = path.join(tempRoot, 'networkRetry.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/lib/networkRetry.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: networkRetryBundle,
    });
    const retryMod = await import(pathToFileURL(networkRetryBundle).href);

    // Retries transient "Failed to fetch" and HTTP 503, then succeeds on 3rd attempt
    let attemptCount = 0;
    const retryRes = await retryMod.fetchWithNetworkRetry(
      'https://example.supabase.co/functions/v1/corpus-upload?action=cli_keys',
      {},
      {
        retries: 2,
        retryDelaysMs: [1, 1],
        sleepImpl: async () => {},
        fetchImpl: async () => {
          attemptCount += 1;
          if (attemptCount === 1) throw new TypeError('Failed to fetch');
          if (attemptCount === 2) return new Response('gateway busy', { status: 503 });
          return new Response(JSON.stringify({ keys: [] }), { status: 200 });
        },
      }
    );
    assert.equal(attemptCount, 3);
    assert.equal(retryRes.status, 200);

    // Does NOT retry non-transient errors (e.g. validation/auth errors)
    let authFailAttempts = 0;
    await assert.rejects(
      () =>
        retryMod.fetchWithNetworkRetry(
          'https://example.supabase.co/functions/v1/corpus-upload?action=cli_keys',
          {},
          {
            retries: 2,
            retryDelaysMs: [1, 1],
            sleepImpl: async () => {},
            fetchImpl: async () => {
              authFailAttempts += 1;
              throw new Error('Unauthorized CLI session');
            },
          }
        ),
      /Unauthorized CLI session/
    );
    assert.equal(authFailAttempts, 1);

    // Translates raw "Failed to fetch" / offline / timeout errors into actionable guidance
    const offlineMsg = retryMod.formatNetworkAwareError(
      new TypeError('Failed to fetch'),
      'Fallback',
      { isOnline: false }
    );
    assert.equal(offlineMsg.includes('offline'), true);
    assert.equal(offlineMsg, 'Your browser appears to be offline. Reconnect to the internet and click Retry.');

    const socketResetMsg = retryMod.formatNetworkAwareError(
      new TypeError('Failed to fetch'),
      'Fallback',
      { isOnline: true }
    );
    assert.equal(socketResetMsg.includes('Network connection interrupted'), true);
    assert.equal(socketResetMsg === 'Failed to fetch', false);

    assert.equal(
      retryMod.isRetryableDatabaseTimeoutError({
        code: '57014',
        message: 'canceling statement due to statement timeout',
      }),
      true
    );
    assert.equal(
      retryMod.formatNetworkAwareError(
        new Error('canceling statement due to statement timeout'),
        'Fallback'
      ),
      'Database query timed out under load. Wait a moment and click Retry.'
    );

    let dbAttempts = 0;
    const retryResult = await retryMod.runQueryWithRetry(
      async () => {
        dbAttempts += 1;
        if (dbAttempts === 1) {
          throw { code: '57014', message: 'canceling statement due to statement timeout' };
        }
        return 'ok';
      },
      { retries: 2, retryDelaysMs: [0, 0], sleepImpl: async () => {} }
    );
    assert.equal(retryResult, 'ok');
    assert.equal(dbAttempts, 2);

    let nonRetryAttempts = 0;
    await assert.rejects(
      () =>
        retryMod.runQueryWithRetry(
          async () => {
            nonRetryAttempts += 1;
            throw new Error('permission denied for table uploads');
          },
          { retries: 2, retryDelaysMs: [0, 0], sleepImpl: async () => {} }
        ),
      /permission denied/
    );
    assert.equal(nonRetryAttempts, 1);

    const cliAccessLatestSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/CliAccessCard.tsx'),
      'utf8'
    );
    assert.equal(cliAccessLatestSrc.includes('fetchWithNetworkRetry'), true);
    assert.equal(cliAccessLatestSrc.includes('formatNetworkAwareError'), true);
    assert.equal(cliAccessLatestSrc.includes('postCliKeysAction'), true);
    assert.equal(cliAccessLatestSrc.includes('runQueryWithRetry'), true);
    assert.equal(
      cliAccessLatestSrc.includes('Create scoped API keys for training notebooks'),
      false
    );

    const uploadsTableTimeoutSrc = readUploadsModuleBundle();
    assert.equal(uploadsTableTimeoutSrc.includes('runQueryWithRetry'), true);
    assert.equal(uploadsTableTimeoutSrc.includes('handleManualRefresh'), true);

    // ------------------------------------------------------------------
    // Scenario 33: Profile Name Editing & Avatar Storage Helpers + Policies
    // ------------------------------------------------------------------
    const profileHelpersBundle = path.join(tempRoot, 'profileHelpers.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/lib/profileHelpers.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: profileHelpersBundle,
    });
    const profileMod = await import(pathToFileURL(profileHelpersBundle).href);

    assert.equal(profileMod.normalizeDisplayName('  Mahmud\n\tHasan  ').value, 'Mahmud Hasan');
    assert.equal(profileMod.normalizeDisplayName('  Mahmud  ').error, null);
    assert.ok(profileMod.normalizeDisplayName('   ').error);
    assert.ok(profileMod.normalizeDisplayName('A'.repeat(100)).error);

    assert.equal(profileMod.validateAvatarFile({ type: 'image/png', size: 120_000 }).ok, true);
    assert.equal(profileMod.validateAvatarFile({ type: 'image/webp', size: 256_000 }).ok, true);
    // Reject SVG to prevent stored XSS and oversized files
    assert.equal(profileMod.validateAvatarFile({ type: 'image/svg+xml', size: 1024 }).ok, false);
    assert.equal(profileMod.validateAvatarFile({ type: 'image/jpeg', size: 15 * 1024 * 1024 }).ok, false);

    const avatarPath = profileMod.buildAvatarStoragePath(adminUid, 'image/webp', 1_700_000_000, 'abcd1234');
    assert.equal(avatarPath, `${adminUid}/avatar_1700000000_abcd1234.webp`);
    const pubAvatarUrl = `https://example.supabase.co/storage/v1/object/public/profile-avatars/${avatarPath}?t=1`;
    assert.equal(profileMod.extractAvatarStoragePath(pubAvatarUrl), avatarPath);
    assert.equal(
      profileMod.extractAvatarStoragePath(
        'https://example.supabase.co/storage/v1/object/public/profile-avatars/../secret.png'
      ),
      null
    );

    const profileMigrationSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261208120000_profile_avatar_and_name_editing.sql'),
      'utf8'
    );
    const fixProfilesRlsSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261208121500_fix_profiles_update_rls_recursion.sql'),
      'utf8'
    );
    const latestSchemaSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/schema.sql'),
      'utf8'
    );
    for (const sqlDoc of [profileMigrationSql, latestSchemaSql]) {
      assert.equal(sqlDoc.includes('ADD COLUMN IF NOT EXISTS avatar_url'), true);
      assert.equal(sqlDoc.includes('profile-avatars'), true);
      assert.equal(sqlDoc.includes('Users upload own avatar objects'), true);
      assert.equal(sqlDoc.includes('Users update own avatar objects'), true);
      assert.equal(sqlDoc.includes('Users delete own avatar objects or admins delete any'), true);
    }
    for (const rlsDoc of [fixProfilesRlsSql, latestSchemaSql]) {
      assert.equal(rlsDoc.includes('private.current_user_profile_role()'), true);
      assert.equal(rlsDoc.includes('FROM public.profiles p WHERE p.id'), false);
    }

    const authContextLatestSrc2 = fs.readFileSync(
      path.resolve(process.cwd(), 'src/context/AuthContext.tsx'),
      'utf8'
    );
    const navbarLatestSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/Navbar.tsx'),
      'utf8'
    );
    const appLatestSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/App.tsx'),
      'utf8'
    );
    const profileModalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/ProfileModal.tsx'),
      'utf8'
    );
    const cropEditorSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/AvatarCropEditor.tsx'),
      'utf8'
    );
    assert.equal(authContextLatestSrc2.includes('updateProfile'), true);
    assert.equal(authContextLatestSrc2.includes('avatar_url'), true);
    assert.equal(navbarLatestSrc.includes('onOpenProfileModal'), true);
    assert.equal(navbarLatestSrc.includes('UserAvatar'), true);
    assert.equal(appLatestSrc.includes('ProfileModal'), true);
    assert.equal(profileModalSrc.includes('Profile Settings'), true);
    assert.equal(profileModalSrc.includes('Edit / Crop'), true);
    assert.equal(profileModalSrc.includes('AvatarCropEditor'), true);
    assert.equal(cropEditorSrc.includes('exportCroppedAvatarFile'), true);
    assert.equal(cropEditorSrc.includes('renderAvatarToCanvas'), true);
    assert.equal(uploadsTableLatestSrc.includes('avatarUrl={c.avatar_url}'), true);
    assert.equal(uploadsTableLatestSrc.includes('avatarUrl={selectedContributor.avatar_url}'), true);
    assert.equal(uploadsTableLatestSrc.includes('refreshContributorsDirectory'), true);

    const avatarCacheSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/avatarCache.ts'),
      'utf8'
    );
    const userAvatarSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/UserAvatar.tsx'),
      'utf8'
    );
    const durableMigrationSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261208130000_durable_profile_avatars_and_self_heal.sql'),
      'utf8'
    );
    assert.equal(avatarCacheSrc.includes('getInstantAvatarSrc'), true);
    assert.equal(avatarCacheSrc.includes('primeAvatarCacheFromBlob'), true);
    assert.equal(userAvatarSrc.includes('RETRY_DELAYS_MS'), true);
    assert.equal(userAvatarSrc.includes("loading: 'eager'"), true);
    assert.equal(authContextLatestSrc2.includes('if (avatarFile || removeAvatar)'), true);
    assert.equal(durableMigrationSrc.includes('ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles'), true);
    assert.equal(schemaLatestSrc.includes('ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles'), true);

    // Interactive Crop, Rotation, Zoom & Filter transform math checks
    assert.equal(profileMod.normalizeRotationDeg(-90), 270);
    assert.equal(profileMod.normalizeRotationDeg(450), 90);
    assert.deepEqual(profileMod.getEffectiveImageDimensions(1200, 800, 0), { width: 1200, height: 800 });
    assert.deepEqual(profileMod.getEffectiveImageDimensions(1200, 800, 90), { width: 800, height: 1200 });

    // 448x224 landscape in 224x224 crop: baseScale = 1, dispW = 448, dispH = 224 -> maxOffsetX = 112, maxOffsetY = 0
    const landscapeClamp = profileMod.clampCropOffsets({
      offsetX: 999,
      offsetY: 50,
      naturalWidth: 448,
      naturalHeight: 224,
      cropSize: 224,
      zoom: 1,
      rotationDeg: 0,
    });
    assert.equal(landscapeClamp.offsetX, 112);
    assert.equal(landscapeClamp.offsetY, 0);

    // At 2x zoom on a rotated 90deg image: dispW = 224*2 = 448, dispH = 448*2 = 896 -> maxOffsetX = 112, maxOffsetY = 336
    const rotatedZoomClamp = profileMod.clampCropOffsets({
      offsetX: -500,
      offsetY: -500,
      naturalWidth: 448,
      naturalHeight: 224,
      cropSize: 224,
      zoom: 2,
      rotationDeg: 90,
    });
    assert.equal(rotatedZoomClamp.offsetX, -112);
    assert.equal(rotatedZoomClamp.offsetY, -336);
    assert.equal(profileMod.buildCssFilterString('original', 100), 'none');
    assert.equal(profileMod.buildCssFilterString('bw', 110).includes('grayscale(1)'), true);
    assert.equal(profileMod.buildCssFilterString('bw', 110).includes('brightness(1.10)'), true);

    // ------------------------------------------------------------------
    // Scenario 34: Canonical Serial Storage Naming, Staging Move & Rollback
    // ------------------------------------------------------------------
    const serialStorageBundle = path.join(tempRoot, 'serial_storage.mjs');
    await esbuild({
      entryPoints: [path.resolve('supabase/functions/corpus-upload/serial_storage.ts')],
      outfile: serialStorageBundle,
      bundle: true,
      format: 'esm',
      platform: 'neutral',
      target: 'node20',
    });
    const serialMod = await import(pathToFileURL(serialStorageBundle).href);

    assert.equal(serialMod.formatCanonicalSerialFilename(1), 'corpus_000001.zip');
    assert.equal(serialMod.formatCanonicalSerialFilename(3646), 'corpus_003646.zip');
    assert.equal(serialMod.formatCanonicalSerialFilename(0), null);
    assert.equal(
      serialMod.buildCanonicalSerialStoragePath(contribA, 42),
      `${contribA}/corpus_000042.zip`
    );
    assert.equal(
      serialMod.isCanonicalSerialStoragePath(`${contribA}/corpus_000042.zip`, contribA, 42),
      true
    );
    assert.equal(
      serialMod.isCanonicalSerialStoragePath(`${contribA}/1796712795033_corpus.zip`, contribA, 42),
      false
    );

    const mockBucketObjects = new Set([
      `${contribA}/.staging_batch-1.zip`,
      `${contribB}/old_name.zip`,
    ]);
    const mockDbSerialRows = new Map([
      [
        'u-1',
        {
          id: 'u-1',
          batch_id: 'batch-1',
          uploaded_by: contribA,
          corpus_seq: 12,
          original_filename: 'custom name (final).zip',
          storage_path: `${contribA}/.staging_batch-1.zip`,
          status: 'queued',
        },
      ],
      [
        'u-2',
        {
          id: 'u-2',
          batch_id: 'batch-2',
          uploaded_by: contribB,
          corpus_seq: 13,
          original_filename: 'old_name.zip',
          storage_path: `${contribB}/old_name.zip`,
          status: 'queued',
        },
      ],
      [
        'u-3',
        {
          id: 'u-3',
          batch_id: 'batch-3',
          uploaded_by: contribA,
          corpus_seq: null,
          original_filename: 'bad.zip',
          storage_path: `${contribA}/.staging_bad.zip`,
          status: 'failed',
        },
      ],
    ]);

    let failDbUpdateOnce = false;
    const mockSerialAdapter = {
      async fetchUploadById(id) {
        return mockDbSerialRows.get(id) ?? null;
      },
      async moveStorageObject(fromPath, toPath) {
        if (!mockBucketObjects.has(fromPath)) {
          return { ok: false, error: 'Source not found' };
        }
        if (mockBucketObjects.has(toPath)) {
          return { ok: false, alreadyExists: true, error: 'Destination already exists' };
        }
        mockBucketObjects.delete(fromPath);
        mockBucketObjects.add(toPath);
        return { ok: true };
      },
      async storageObjectExists(p) {
        return mockBucketObjects.has(p);
      },
      async updateStoragePathInDb(id, newPath, expectedOldPath) {
        if (failDbUpdateOnce) {
          return { ok: false, error: 'Simulated DB update failure' };
        }
        const row = mockDbSerialRows.get(id);
        if (!row || row.storage_path !== expectedOldPath) {
          return { ok: false, error: 'Row mismatch' };
        }
        row.storage_path = newPath;
        return { ok: true };
      },
    };

    const fin1 = await serialMod.finalizeSerialStorageObject(mockSerialAdapter, 'u-1');
    assert.equal(fin1.ok, true);
    assert.equal(fin1.storage_path, `${contribA}/corpus_000012.zip`);
    assert.equal(mockBucketObjects.has(`${contribA}/corpus_000012.zip`), true);
    assert.equal(mockBucketObjects.has(`${contribA}/.staging_batch-1.zip`), false);
    assert.equal(mockDbSerialRows.get('u-1').original_filename, 'custom name (final).zip');

    // Rollback check if DB update fails after storage move
    failDbUpdateOnce = true;
    const fin2Fail = await serialMod.finalizeSerialStorageObject(mockSerialAdapter, 'u-2');
    assert.equal(fin2Fail.ok, false);
    assert.equal(mockBucketObjects.has(`${contribB}/old_name.zip`), true);
    assert.equal(mockBucketObjects.has(`${contribB}/corpus_000013.zip`), false);
    failDbUpdateOnce = false;

    const fin2Ok = await serialMod.finalizeSerialStorageObject(mockSerialAdapter, 'u-2');
    assert.equal(fin2Ok.ok, true);
    assert.equal(fin2Ok.storage_path, `${contribB}/corpus_000013.zip`);

    // Failed row must be safely skipped
    const fin3 = await serialMod.finalizeSerialStorageObject(mockSerialAdapter, 'u-3');
    assert.equal(fin3.ok, true);
    assert.equal(fin3.skipped, true);

    const serialMigrationSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261208140000_canonical_serial_storage_paths.sql'),
      'utf8'
    );
    const uploadZoneLatestSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/UploadZone.tsx'),
      'utf8'
    );
    const corpusUploadLatestSrc2 = readCorpusUploadSource();
    assert.equal(serialMigrationSql.includes('canonical_corpus_storage_path'), true);
    assert.equal(serialMigrationSql.includes('update_corpus_serial_storage_path'), true);
    assert.equal(schemaLatestSrc.includes('canonical_corpus_storage_path'), true);
    assert.equal(corpusUploadLatestSrc2.includes("action === 'finalize_serial_storage'"), true);
    assert.equal(corpusUploadLatestSrc2.includes("action === 'backfill_serial_storage'"), true);
    assert.equal(uploadZoneLatestSrc.includes('finalize_serial_storage'), true);
    assert.equal(uploadZoneLatestSrc.includes('.staging_'), true);
    assert.equal(uploadsTableLatestSrc.includes('corpus_${String(corpusSeq).padStart(6, \'0\')}.zip'), true);

    // Scenario 35: Million-scale Global Disk Serials, Admin Global View vs Contributor 1..K View
    assert.equal(bulkMod.formatGlobalSerialFilename(1), 'corpus_000001.zip');
    assert.equal(bulkMod.formatGlobalSerialFilename(3647), 'corpus_003647.zip');
    assert.equal(bulkMod.formatGlobalSerialFilename(999999), 'corpus_999999.zip');
    assert.equal(bulkMod.formatGlobalSerialFilename(1000000), 'corpus_1000000.zip');
    assert.equal(bulkMod.formatGlobalSerialFilename(2500000), 'corpus_2500000.zip');
    assert.equal(serialMod.formatCanonicalSerialFilename(1000000), 'corpus_1000000.zip');

    // Admin Oversight view displays global #corpus_seq & canonical corpus_XXXXXX.zip while keeping orig name
    const adminRowView = bulkMod.resolveArchiveDisplayInfo(
      {
        id: 'row-700',
        corpus_seq: 3647,
        contributor_seq: null,
        original_filename: 'my custom archive (48).zip',
      },
      { isAdminOversight: true, fallbackSerial: 1 }
    );
    assert.equal(adminRowView.displaySerial, 3647);
    assert.equal(adminRowView.primaryFilename, 'corpus_003647.zip');
    assert.equal(adminRowView.secondaryOriginalFilename, 'my custom archive (48).zip');
    assert.equal(adminRowView.downloadFilename, 'corpus_003647.zip');

    // Contributor Dashboard view shows strict per-contributor 1..K serial (e.g. 700 / 800) without global seq leak
    const contrib700View = bulkMod.resolveArchiveDisplayInfo(
      {
        id: 'row-700',
        corpus_seq: 3647,
        contributor_seq: 700,
        original_filename: 'my custom archive (48).zip',
      },
      { isAdminOversight: false, fallbackSerial: 1 }
    );
    assert.equal(contrib700View.displaySerial, 700);
    assert.equal(contrib700View.primaryFilename, 'my custom archive (48).zip');
    assert.equal(contrib700View.secondaryOriginalFilename, null);
    assert.equal(contrib700View.downloadFilename, 'my custom archive (48).zip');

    const globalContribMigrationSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261208150000_global_admin_and_contributor_serials.sql'),
      'utf8'
    );
    assert.equal(globalContribMigrationSql.includes('WHEN length(p_seq::text) >= 6'), true);
    assert.equal(globalContribMigrationSql.includes('contributor_seq BIGINT'), true);
    assert.equal(globalContribMigrationSql.includes('mine_serials AS ('), true);
    assert.equal(schemaLatestSrc.includes('WHEN length(p_seq::text) >= 6'), true);
    assert.equal(schemaLatestSrc.includes('contributor_seq BIGINT'), true);
    assert.equal(uploadsTableLatestSrc.includes('resolveArchiveDisplayInfo'), true);

    // Scenario 36: Gapless Compaction & Collision-Free Two-Phase Storage Re-Alignment
    const compactBucket = new Set([
      `${contribA}/corpus_000004.zip`,
      `${contribA}/corpus_000005.zip`,
      `${contribA}/corpus_000006.zip`,
    ]);
    const compactRows = new Map([
      [
        'c-4',
        {
          id: 'c-4',
          batch_id: 'b-4',
          uploaded_by: contribA,
          corpus_seq: 4,
          original_filename: 'f4.zip',
          storage_path: `${contribA}/corpus_000004.zip`,
          status: 'queued',
          is_trashed: false,
        },
      ],
      [
        'c-5',
        {
          id: 'c-5',
          batch_id: 'b-5',
          uploaded_by: contribA,
          corpus_seq: 5,
          original_filename: 'f5.zip',
          storage_path: `${contribA}/corpus_000005.zip`,
          status: 'queued',
          is_trashed: false,
        },
      ],
      [
        'c-6',
        {
          id: 'c-6',
          batch_id: 'b-6',
          uploaded_by: contribA,
          corpus_seq: 6,
          original_filename: 'f6.zip',
          storage_path: `${contribA}/corpus_000006.zip`,
          status: 'queued',
          is_trashed: false,
        },
      ],
    ]);

    const compactAdapter = {
      async fetchUploadById(id) {
        return compactRows.get(id) ?? null;
      },
      async moveStorageObject(fromPath, toPath) {
        if (!compactBucket.has(fromPath)) return { ok: false, error: 'Missing source' };
        if (compactBucket.has(toPath)) return { ok: false, alreadyExists: true, error: 'Already exists' };
        compactBucket.delete(fromPath);
        compactBucket.add(toPath);
        return { ok: true };
      },
      async storageObjectExists(p) {
        return compactBucket.has(p);
      },
      async updateStoragePathInDb(id, newPath, expectedOldPath) {
        const row = compactRows.get(id);
        if (!row || row.storage_path !== expectedOldPath) return { ok: false, error: 'Mismatch' };
        row.storage_path = newPath;
        return { ok: true };
      },
    };

    // Trash item #2 (`c-5`) -> parks to `.trashed_b-5.zip`, then compact `c-6` down to #2 (corpus_000002.zip) and `c-4` to #1 (corpus_000001.zip)
    const parkRes = await serialMod.parkTrashedStorageObjects(compactAdapter, [compactRows.get('c-5')]);
    assert.equal(parkRes.parkedCount, 1);
    assert.equal(compactRows.get('c-5').storage_path, `${contribA}/.trashed_b-5.zip`);
    compactRows.get('c-5').is_trashed = true;
    compactRows.get('c-5').corpus_seq = null;
    compactRows.get('c-4').corpus_seq = 1;
    compactRows.get('c-6').corpus_seq = 2;

    const shiftDownRes = await serialMod.realignNonCanonicalStorageBatch(
      compactAdapter,
      [compactRows.get('c-4'), compactRows.get('c-6')],
      { concurrency: 2 }
    );
    assert.equal(shiftDownRes.ok, true);
    assert.equal(shiftDownRes.failed, 0);
    assert.equal(compactRows.get('c-4').storage_path, `${contribA}/corpus_000001.zip`);
    assert.equal(compactRows.get('c-6').storage_path, `${contribA}/corpus_000002.zip`);

    // Simulate shift-up / swap cycle (e.g. Restore pushes #1->#2 and #2->#3 while destinations are occupied)
    compactRows.get('c-6').corpus_seq = 1; // currently at corpus_000002.zip -> wants corpus_000001.zip (occupied!)
    compactRows.get('c-4').corpus_seq = 2; // currently at corpus_000001.zip -> wants corpus_000002.zip (occupied!)
    const swapRes = await serialMod.realignNonCanonicalStorageBatch(
      compactAdapter,
      [compactRows.get('c-6'), compactRows.get('c-4')],
      { concurrency: 2 }
    );
    assert.equal(swapRes.ok, true);
    assert.equal(swapRes.failed, 0);
    assert.equal(compactRows.get('c-6').storage_path, `${contribA}/corpus_000001.zip`);
    assert.equal(compactRows.get('c-4').storage_path, `${contribA}/corpus_000002.zip`);

    const compactMigrationSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261208160000_gapless_serial_compaction.sql'),
      'utf8'
    );
    const lookupMigrationSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261208161500_non_canonical_storage_lookup_rpc.sql'),
      'utf8'
    );
    assert.equal(compactMigrationSql.includes('compact_corpus_upload_sequences'), true);
    assert.equal(compactMigrationSql.includes('trg_compact_corpus_seq_on_change'), true);
    assert.equal(lookupMigrationSql.includes('list_non_canonical_storage_uploads'), true);
    assert.equal(schemaLatestSrc.includes('compact_corpus_upload_sequences'), true);
    assert.equal(schemaLatestSrc.includes('list_non_canonical_storage_uploads'), true);
    assert.equal(uploadsTableLatestSrc.includes('drainRemainingSerialStorageAlignment'), true);

    // Permanent serials (CORPUS-NOTE-16DEC): no renumbering, no reuse.
    const permanentSerialSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261216130000_permanent_corpus_serials.sql'),
      'utf8'
    );
    assert.equal(permanentSerialSql.includes('DROP TRIGGER IF EXISTS trg_compact_corpus_seq_on_change'), true);
    assert.equal(permanentSerialSql.includes('NEW.corpus_seq := OLD.corpus_seq;'), true);
    assert.equal(permanentSerialSql.includes('corpus_seq_high_water'), true);
    assert.equal(permanentSerialSql.includes('SELECT public.corpus_seq_issued_max() INTO v_base_seq;'), true);
    assert.equal(permanentSerialSql.includes('ROW_NUMBER() OVER (ORDER BY u.created_at ASC, u.id ASC)::BIGINT AS target_seq'), false);
    assert.equal(schemaLatestSrc.includes('21. Permanent corpus serials'), true);
    assert.equal(schemaLatestSrc.includes('SELECT public.corpus_seq_issued_max() INTO v_base_seq;'), true);

    // -------------------------------------------------------------------------
    // 25. API Health Check & .env Secret Masking Verification
    // -------------------------------------------------------------------------
    const sampleCliSecret = 'cfk_live_supersecret_key_value_987654';
    const maskedCliSecret = maskSecret(sampleCliSecret);
    assert.equal(maskedCliSecret.includes('supersecret'), false);
    assert.equal(maskedCliSecret.startsWith('cfk_live'), true);
    assert.equal(maskSecret(''), '(empty)');
    assert.equal(
      resolveFunctionsBaseUrl({ supabaseUrl: 'https://demo.supabase.co/' }),
      'https://demo.supabase.co/functions/v1'
    );
    assert.equal(
      resolveFunctionsBaseUrl({ corpusUrl: 'https://demo.supabase.co/functions/v1/corpus-api/' }),
      'https://demo.supabase.co/functions/v1'
    );

    const mockEnvFile = path.join(tempRoot, 'health-test.env');
    fs.writeFileSync(
      mockEnvFile,
      [
        'VITE_SUPABASE_URL=https://demo.supabase.co',
        'VITE_SUPABASE_ANON_KEY=anon_secret_token_should_be_masked',
        'CRAFTLY_CLI_KEY=',
      ].join('\n'),
      'utf8'
    );

    const healthFetchCalls = [];
    const mockHealthFetch = async (url, init = {}) => {
      const u = String(url);
      healthFetchCalls.push({ url: u, method: init.method || 'GET', auth: init.headers?.Authorization || '' });
      if (u.endsWith('/auth/v1/settings')) {
        return new Response(JSON.stringify({ external: {} }), { status: 200 });
      }
      if (u.includes('/corpus-api?action=health')) {
        if (!init.headers?.Authorization) {
          return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
        }
        return new Response(JSON.stringify({ ok: true, service: 'craftly-corpus-api' }), { status: 200 });
      }
      if (u.includes('/corpus-api?action=stats')) {
        return new Response(
          JSON.stringify({ total_count: 5, highest_corpus_seq: 5, queued_count: 1, completed_count: 4 }),
          { status: 200 }
        );
      }
      if (u.includes('/corpus-api?action=list')) {
        return new Response(
          JSON.stringify({
            corpora: [
              {
                corpus_seq: 5,
                filename: 'corpus_000005.zip',
                storage_path: 'u1/corpus_000005.zip',
              },
            ],
            total_count: 1,
            has_more: false,
          }),
          { status: 200 }
        );
      }
      if (u.includes('/corpus-api?action=get&seq=5')) {
        return new Response(JSON.stringify({ download_url: 'https://storage.local/signed/corpus_000005.zip' }), {
          status: 200,
        });
      }
      if (u === 'https://storage.local/signed/corpus_000005.zip') {
        return new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), { status: 206 });
      }
      if (u.includes('/corpus-api?action=training_queue') || u.includes('/corpus-api?action=quality_queue')) {
        return new Response(JSON.stringify({ corpora: [], total_count: 0, has_more: false }), { status: 200 });
      }
      if (u.includes('/corpus-cli?action=latest')) {
        return new Response(JSON.stringify({ corpus_seq: 5, filename: 'corpus_000005.zip' }), { status: 200 });
      }
      if (u.endsWith('/corpus-upload')) {
        return new Response(JSON.stringify({ code: 'generation_plan', training_authorized: false }), {
          status: 200,
        });
      }
      if (u.includes('/corpus-upload?action=contributors')) {
        return new Response(JSON.stringify({ contributors: [{ id: 'u1' }] }), { status: 200 });
      }
      if (u.includes('/corpus-upload?action=align_serial_storage')) {
        return new Response(
          JSON.stringify({
            ok: true,
            dry_run: true,
            total_published: 5,
            total_non_canonical_before: 0,
            processed: 0,
            remaining_non_canonical: 0,
            done: true,
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ error: 'Unhandled mock URL' }), { status: 404 });
    };

    const unconfiguredReport = await runApiHealthCheck({
      env: {},
      envPath: mockEnvFile,
      fetchImpl: mockHealthFetch,
    });
    assert.equal(unconfiguredReport.ready_for_authenticated_checks, false);
    assert.equal(unconfiguredReport.ok, true);
    assert.equal(unconfiguredReport.warnings.length, 1);

    fs.writeFileSync(
      mockEnvFile,
      [
        'VITE_SUPABASE_URL=https://demo.supabase.co',
        'VITE_SUPABASE_ANON_KEY=anon_secret_token_should_be_masked',
        `CRAFTLY_CLI_KEY=${sampleCliSecret}`,
      ].join('\n'),
      'utf8'
    );
    const fullHealthReport = await runApiHealthCheck({
      env: {},
      envPath: mockEnvFile,
      fetchImpl: mockHealthFetch,
    });
    assert.equal(fullHealthReport.ready_for_authenticated_checks, true);
    assert.equal(fullHealthReport.ok, true);
    assert.equal(fullHealthReport.warnings.length, 0);
    assert.equal(fullHealthReport.checks.length, 12);
    const serializedHealth = JSON.stringify(fullHealthReport);
    assert.equal(serializedHealth.includes(sampleCliSecret), false);
    assert.equal(serializedHealth.includes('anon_secret_token_should_be_masked'), false);
    assert.equal(
      healthFetchCalls.some((c) => c.url.includes('/corpus-upload?action=align_serial_storage') && c.method === 'POST'),
      true
    );

    // -------------------------------------------------------------------------
    // 26. Automated Maintenance Runner & Self-Healing Drain Verification
    // -------------------------------------------------------------------------
    let alignRound = 0;
    let backfillRound = 0;
    const mockMaintainFetch = async (url, init = {}) => {
      const u = String(url);
      if (u.includes('/corpus-upload?action=align_serial_storage')) {
        const body = init.body ? JSON.parse(String(init.body)) : {};
        if (body.dry_run) {
          return new Response(
            JSON.stringify({
              ok: true,
              dry_run: true,
              renamed: 2,
              parked: 0,
              skipped: 0,
              failed: 0,
              remaining_non_canonical: 2,
              done: false,
            }),
            { status: 200 }
          );
        }
        alignRound += 1;
        if (alignRound === 1) {
          // Simulate collision pass where items park cleanly and must continue
          return new Response(
            JSON.stringify({
              ok: true,
              dry_run: false,
              renamed: 0,
              parked: 2,
              skipped: 0,
              failed: 0,
              remaining_non_canonical: 2,
              done: false,
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            ok: true,
            dry_run: false,
            renamed: 2,
            parked: 0,
            skipped: 0,
            failed: 0,
            remaining_non_canonical: 0,
            done: true,
          }),
          { status: 200 }
        );
      }
      if (u.includes('/corpus-api?action=stats')) {
        return new Response(JSON.stringify({ total_count: 2, missing_sha256_count: 3 }), { status: 200 });
      }
      if (u.includes('/corpus-api?action=backfill')) {
        backfillRound += 1;
        if (backfillRound === 1) {
          return new Response(
            JSON.stringify({ ok: true, backfilled_sha256: 2, remaining_sha256: 1, errors: [] }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({ ok: true, backfilled_sha256: 1, remaining_sha256: 0, errors: [] }),
          { status: 200 }
        );
      }
      if (u.includes('/corpus-upload?action=cleanup_orphaned_storage')) {
        const body = init.body ? JSON.parse(String(init.body)) : {};
        if (body.dry_run) {
          return new Response(
            JSON.stringify({ ok: true, dry_run: true, total_orphans_before: 4, deleted: 0, remaining_orphans: 4, done: false }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({ ok: true, dry_run: false, total_orphans_before: 4, deleted: 4, remaining_orphans: 0, done: true }),
          { status: 200 }
        );
      }
      if (u.includes('/corpus-upload?action=reconcile')) {
        return new Response(
          JSON.stringify({
            ok: true,
            index_status: 'ready',
            processed_count: 2,
            reconciled_count: 2,
            skipped_count: 0,
            deferred_count: 0,
            remaining_unindexed: 0,
            has_more: false,
            errors: [],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ error: 'Unexpected URL' }), { status: 404 });
    };

    const dryMaintain = await runCorpusMaintenance({
      env: { VITE_SUPABASE_URL: 'https://demo.supabase.co', CRAFTLY_CLI_KEY: sampleCliSecret },
      fetchImpl: mockMaintainFetch,
      dryRun: true,
    });
    assert.equal(dryMaintain.ok, true);
    assert.equal(dryMaintain.align_storage.remaining_non_canonical, 2);
    assert.equal(dryMaintain.backfill_sha256.remaining_sha256, 3);
    assert.equal(JSON.stringify(dryMaintain).includes(sampleCliSecret), false);

    const fullMaintain = await runCorpusMaintenance({
      env: { VITE_SUPABASE_URL: 'https://demo.supabase.co', CRAFTLY_CLI_KEY: sampleCliSecret },
      fetchImpl: mockMaintainFetch,
      pruneOrphans: true,
      reconcile: true,
      dryRun: false,
    });
    assert.equal(fullMaintain.ok, true);
    assert.equal(fullMaintain.align_storage.rounds, 2);
    assert.equal(fullMaintain.align_storage.parked, 2);
    assert.equal(fullMaintain.align_storage.renamed, 2);
    assert.equal(fullMaintain.align_storage.done, true);
    assert.equal(fullMaintain.backfill_sha256.rounds, 2);
    assert.equal(fullMaintain.backfill_sha256.backfilled, 3);
    assert.equal(fullMaintain.backfill_sha256.remaining_sha256, 0);
    assert.equal(fullMaintain.backfill_sha256.done, true);
    assert.equal(fullMaintain.prune_orphans.deleted, 4);
    assert.equal(fullMaintain.prune_orphans.remaining_orphans, 0);
    assert.equal(fullMaintain.prune_orphans.done, true);
    assert.equal(fullMaintain.reconcile_index.reconciled, 2);
    assert.equal(fullMaintain.reconcile_index.index_status, 'ready');
    assert.equal(fullMaintain.reconcile_index.done, true);
    const orphanMigrationSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261208175500_orphaned_storage_cleanup_rpc.sql'),
      'utf8'
    );
    assert.equal(orphanMigrationSql.includes('list_orphaned_corpus_storage_objects'), true);
    const auditReadySql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261208181000_promote_ready_on_zero_drift_audit.sql'),
      'utf8'
    );
    assert.equal(auditReadySql.includes("ELSE 'ready'"), true);

    // -------------------------------------------------------------------------
    // 27. K-Anonymity Leaked Password Check (HIBP) Verification
    // -------------------------------------------------------------------------
    const hibpRequests = [];
    const hibpSafeSha1 = crypto.createHash('sha1').update('P@ssw0rd123').digest('hex').toUpperCase();
    const hibpPrefix = hibpSafeSha1.slice(0, 5);
    const hibpSuffix = hibpSafeSha1.slice(5);
    const mockHibpFetch = async (url) => {
      hibpRequests.push(String(url));
      if (String(url).endsWith(`/range/${hibpPrefix}`)) {
        return new Response(`00000000000000000000000000000000000:0\n${hibpSuffix}:42\n`, { status: 200 });
      }
      return new Response('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA:0\n', { status: 200 });
    };

    const breachedCheck = await authHelpers.checkLeakedPasswordHibp('P@ssw0rd123', {
      fetchImpl: mockHibpFetch,
    });
    assert.equal(breachedCheck.leaked, true);
    assert.equal(breachedCheck.checked, true);
    assert.equal(breachedCheck.count, 42);
    assert.equal(hibpRequests[0], `https://api.pwnedpasswords.com/range/${hibpPrefix}`);
    assert.equal(hibpRequests[0].includes('P@ssw0rd123'), false);

    const uniqueCheck = await authHelpers.checkLeakedPasswordHibp('Craftly-Unique-99421!', {
      fetchImpl: mockHibpFetch,
    });
    assert.equal(uniqueCheck.leaked, false);
    assert.equal(uniqueCheck.checked, true);

    const offlineFailOpen = await authHelpers.checkLeakedPasswordHibp('Craftly-Offline-Check!', {
      fetchImpl: async () => {
        throw new Error('Network unreachable');
      },
    });
    assert.equal(offlineFailOpen.leaked, false);
    assert.equal(offlineFailOpen.checked, false);
    const latestUploadFnSrc = readCorpusUploadSource();
    assert.equal(latestUploadFnSrc.includes('auto_drain'), true);

    // -------------------------------------------------------------------------
    // 28. Minimalist Black-and-White Sidebar Workspace & Metrics Verification
    // -------------------------------------------------------------------------
    const workspaceNavBundle = path.join(tempRoot, 'workspaceNav.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/lib/workspaceNav.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: workspaceNavBundle,
    });
    const workspaceNavMod = await import(pathToFileURL(workspaceNavBundle).href);
    assert.deepEqual(
      workspaceNavMod.WORKSPACE_NAV_ITEMS.map((i) => i.label),
      ['Home', 'Work', 'Notifications', 'Chat', 'Department', 'Support', 'Training', 'Review', 'Agent', 'API & CLI', 'Sign-ups', 'Feedback']
    );
    // Review is admin-only: contributors never see it in the navigation.
    assert.deepEqual(
      workspaceNavMod.visibleNavItems(false).map((i) => i.label),
      ['Home', 'Work', 'Notifications', 'Chat', 'Department', 'Support', 'Training', 'Agent', 'API & CLI', 'Feedback']
    );
    assert.equal(workspaceNavMod.visibleNavItems(true).some((i) => i.id === 'review'), true);
    // Sign-ups is admin-only too.
    assert.equal(workspaceNavMod.visibleNavItems(true).some((i) => i.id === 'signups'), true);
    assert.equal(workspaceNavMod.resolveWorkspaceSectionFromHash('#signups'), 'signups');
    assert.deepEqual(
      workspaceNavMod.TRAINING_SUB_OPTIONS.map((o) => o.label),
      ['Corpus Generator']
    );
    assert.equal(workspaceNavMod.resolveWorkspaceSectionFromHash('#training'), 'training');
    assert.equal(workspaceNavMod.resolveWorkspaceSectionFromHash('#corpus'), 'training');
    assert.equal(workspaceNavMod.resolveWorkspaceSectionFromHash('#Feedback'), 'feedback');
    assert.equal(workspaceNavMod.resolveWorkspaceSectionFromHash('#developer'), 'developer');
    assert.equal(workspaceNavMod.resolveWorkspaceSectionFromHash('#api'), 'developer');
    assert.equal(workspaceNavMod.resolveWorkspaceSectionFromHash('#unknown'), 'home');
    assert.equal(workspaceNavMod.resolveWorkspaceSectionFromHash(''), 'home');
    assert.equal(workspaceNavMod.getGreetingByHour(9), 'Good Morning');
    assert.equal(workspaceNavMod.getGreetingByHour(14), 'Good Afternoon');
    assert.equal(workspaceNavMod.getGreetingByHour(20), 'Good Evening');
    assert.equal(
      workspaceNavMod.resolveWorkspaceRoleTitle({
        isAdmin: true,
        isResolvingProfile: false,
        displayName: 'Mahmud Hasan',
      }),
      'Interim CEO'
    );
    assert.equal(
      workspaceNavMod.resolveWorkspaceRoleTitle({
        isAdmin: false,
        isResolvingProfile: false,
        displayName: 'Alex Contributor',
      }),
      'Contributor'
    );
    assert.equal(
      workspaceNavMod.resolveWorkspaceRoleTitle({
        isAdmin: true,
        isResolvingProfile: false,
        metadataTitle: 'Operations Lead',
        displayName: 'Alex Admin',
      }),
      'Operations Lead'
    );

    const fixedNowMs = Date.parse('2026-12-08T12:00:00.000Z');
    const sampleWorkspaceRows = [
      {
        id: 'r1',
        batch_id: 'b1',
        uploaded_by: 'u1',
        original_filename: 'corpus_1.zip',
        storage_path: 'u1/corpus_000001.zip',
        corpus_seq: 1,
        file_size_bytes: 1000,
        status: 'completed',
        training_status: 'completed',
        quality_status: 'quality_passed',
        is_trashed: false,
        created_at: '2026-12-08T10:00:00.000Z',
      },
      {
        id: 'r2',
        batch_id: 'b2',
        uploaded_by: 'u1',
        original_filename: 'corpus_2.zip',
        storage_path: 'u1/corpus_000002.zip',
        corpus_seq: 2,
        file_size_bytes: 3000,
        status: 'queued',
        training_status: 'none',
        quality_status: 'needs_fix',
        is_trashed: false,
        created_at: '2026-12-07T09:00:00.000Z',
      },
      {
        id: 'r3',
        batch_id: 'b3',
        uploaded_by: 'u1',
        original_filename: 'corpus_3.zip',
        storage_path: 'u1/.trashed_b3.zip',
        corpus_seq: null,
        file_size_bytes: 9999,
        status: 'queued',
        is_trashed: true,
        created_at: '2026-12-07T08:00:00.000Z',
      },
    ];
    const attSummary = workspaceNavMod.buildAttendanceSummary(sampleWorkspaceRows, {
      days: 7,
      nowMs: fixedNowMs,
    });
    assert.equal(attSummary.activeDaysCount, 2);
    assert.equal(attSummary.totalSubmissions, 2);
    assert.equal(attSummary.currentStreakDays, 2);

    const perfSummary = workspaceNavMod.buildPerformanceMetrics(sampleWorkspaceRows, {
      nowMs: fixedNowMs,
    });
    assert.equal(perfSummary.totalActive, 2);
    assert.equal(perfSummary.completedCount, 1);
    assert.equal(perfSummary.queuedCount, 1);
    assert.equal(perfSummary.needsFixCount, 1);
    assert.equal(perfSummary.completionRatePct, 50);
    assert.equal(perfSummary.distinctActiveDays, 2);
    assert.equal(perfSummary.distinctTaskDays, 1);
    assert.equal(perfSummary.performanceSignalPct > 0, true);
    assert.equal(perfSummary.series.length, 14);
    assert.equal(perfSummary.totalBytes, 4000);
    assert.equal(perfSummary.avgBytes, 2000);

    const sidebarSrc = fs.readFileSync(path.resolve('src/components/WorkspaceSidebar.tsx'), 'utf8');
    const sectionsSrc = fs.readFileSync(path.resolve('src/components/WorkspaceSections.tsx'), 'utf8');
    const appUpdatedSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    for (const uiSrc of [sidebarSrc, sectionsSrc]) {
      assert.equal(/bg-gradient-|from-|to-|indigo-|purple-|pink-|emerald-|sky-/.test(uiSrc), false);
    }
    assert.equal(sidebarSrc.includes('WORKSPACE'), true);
    assert.equal(sectionsSrc.includes('Total Attendance'), true);
    assert.equal(sectionsSrc.includes('Total Task Days'), true);
    assert.equal(sectionsSrc.includes('Performance Signal'), true);
    assert.equal(sectionsSrc.includes('Performance Graph'), true);
    assert.equal(appUpdatedSrc.includes('WorkspaceSidebar'), true);
    assert.equal(appUpdatedSrc.includes('TrainingSectionShell'), true);
    assert.equal(appUpdatedSrc.includes('min-w-0'), true);
    assert.equal(sectionsSrc.includes('DEPARTMENTS'), true);
    assert.equal(sectionsSrc.includes('DEPARTMENT RANK'), true);
    assert.equal(sectionsSrc.includes('Accepted work'), true);

    // -------------------------------------------------------------------------
    // 29. Five Canonical Departments & CEO vs. Assigned-Department Access
    // -------------------------------------------------------------------------
    const deptBundle = path.join(tempRoot, 'workspaceDepartments.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/lib/workspaceDepartments.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: deptBundle,
    });
    const deptMod = await import(pathToFileURL(deptBundle).href);

    assert.deepEqual(
      deptMod.CANONICAL_DEPARTMENTS.map((d) => d.label),
      ['Operations', 'Marketing', 'Human Resources', 'Finance', 'Public Relations']
    );
    assert.equal(deptMod.normalizeDepartmentId('pr'), 'public_relations');
    assert.equal(deptMod.normalizeDepartmentId('HR'), 'human_resources');

    // CEO sees and switches across all five departments
    const ceoAccess = deptMod.resolveDepartmentAccess({
      profile: {
        id: 'ceo-1',
        email: 'ceo@craftly.ai',
        full_name: 'Craftly CEO',
        role: 'admin',
        department: 'operations',
        position_title: 'Chief Executive Officer',
        is_ceo: true,
      },
      isAdmin: true,
      displayName: 'Craftly CEO',
    });
    assert.equal(ceoAccess.isCeo, true);
    assert.equal(ceoAccess.canAccessAllDepartments, true);
    assert.equal(ceoAccess.visibleDepartments.length, 5);
    assert.equal(ceoAccess.canAccessDepartment('finance'), true);
    assert.equal(ceoAccess.canAccessDepartment('public_relations'), true);
    assert.equal(
      ceoAccess.allowedResourceTabs.map((t) => t.id).includes('applicants'),
      true
    );

    assert.equal(deptMod.isCeoPosition('Interim CEO'), true);
    const interimCeoAccess = deptMod.resolveDepartmentAccess({
      profile: {
        id: 'interim-ceo-1',
        email: 'iammahmudhasanofficial@gmail.com',
        full_name: 'Mahmud Hasan',
        role: 'admin',
        department: 'operations',
        position_title: 'Interim CEO',
        is_ceo: true,
      },
      isAdmin: true,
      displayName: 'Mahmud Hasan',
    });
    assert.equal(interimCeoAccess.isCeo, true);
    assert.equal(interimCeoAccess.positionTitle, 'Interim CEO');
    assert.equal(interimCeoAccess.canAccessAllDepartments, true);
    assert.equal(interimCeoAccess.canManageResources, true);
    assert.equal(interimCeoAccess.visibleDepartments.length, 5);
    const interimCeoRoster = deptMod.buildDepartmentMembersForView({
      departmentId: 'operations',
      access: interimCeoAccess,
      currentUserId: 'interim-ceo-1',
      currentUserName: 'Mahmud Hasan',
      currentUserEmail: 'iammahmudhasanofficial@gmail.com',
    });
    assert.equal(interimCeoRoster[0].departmentLabel, 'Craftly');

    const interimCeoMigrationSrc = fs.readFileSync(
      path.resolve('supabase/migrations/20261209050000_interim_ceo_full_access.sql'),
      'utf8'
    );
    assert.equal(interimCeoMigrationSrc.includes("'interim ceo'"), true);
    assert.equal(interimCeoMigrationSrc.includes("position_title = 'Interim CEO'"), true);
    assert.equal(schemaLatestSrc.includes("'interim ceo'"), true);

    // Non-CEO COO / Admin scoped strictly to their assigned department
    const cooAccess = deptMod.resolveDepartmentAccess({
      profile: {
        id: 'coo-1',
        email: 'mahmud@craftly.ai',
        full_name: 'Mahmud Hasan',
        role: 'admin',
        department: 'operations',
        position_title: 'Chief Operational Officer',
        is_ceo: false,
      },
      isAdmin: true,
      displayName: 'Mahmud Hasan',
    });
    assert.equal(cooAccess.isCeo, false);
    assert.equal(cooAccess.canAccessAllDepartments, false);
    assert.equal(cooAccess.assignedDepartment, 'operations');
    assert.deepEqual(
      cooAccess.visibleDepartments.map((d) => d.id),
      ['operations']
    );
    assert.equal(cooAccess.canAccessDepartment('operations'), true);
    assert.equal(cooAccess.canAccessDepartment('marketing'), false);
    assert.equal(cooAccess.canViewAllDepartmentMembers, true);

    // Non-CEO Contributor scoped strictly to assigned department & restricted from applicants/org roster
    const contributorAccess = deptMod.resolveDepartmentAccess({
      profile: {
        id: 'contrib-1',
        email: 'member@craftly.ai',
        full_name: 'Marketing Member',
        role: 'contributor',
        department: 'marketing',
        position_title: 'Contributor',
        is_ceo: false,
      },
      isAdmin: false,
      displayName: 'Marketing Member',
    });
    assert.equal(contributorAccess.isCeo, false);
    assert.equal(contributorAccess.canAccessAllDepartments, false);
    assert.deepEqual(
      contributorAccess.visibleDepartments.map((d) => d.id),
      ['marketing']
    );
    assert.equal(contributorAccess.canAccessDepartment('finance'), false);
    assert.equal(contributorAccess.canViewAllDepartmentMembers, false);
    assert.equal(
      contributorAccess.allowedResourceTabs.map((t) => t.id).includes('applicants'),
      false
    );

    const scopedContribRoster = deptMod.buildDepartmentMembersForView({
      departmentId: 'marketing',
      access: contributorAccess,
      currentUserId: 'contrib-1',
      currentUserName: 'Marketing Member',
      currentUserEmail: 'member@craftly.ai',
    });
    assert.equal(scopedContribRoster.length, 1);
    assert.equal(scopedContribRoster[0].departmentId, 'marketing');

    assert.deepEqual(
      deptMod.DEPARTMENT_RESOURCE_TABS.map((t) => t.label),
      ['Analytics', 'Members', 'Projects', 'Applicants', 'Playbook', 'Blockers']
    );
    assert.equal(
      contributorAccess.allowedResourceTabs.map((t) => t.label).includes('Analytics'),
      true
    );
    assert.equal(
      contributorAccess.allowedResourceTabs.map((t) => t.label).includes('Playbook'),
      true
    );

    // Per-department Executive Handbook & generated valid %PDF-1.4 verification across all 5 departments
    for (const dept of deptMod.CANONICAL_DEPARTMENTS) {
      const pbView = deptMod.buildDepartmentPlaybookView({ departmentId: dept.id });
      assert.equal(pbView.handbookTitle, `${dept.label} Executive Handbook`);
      assert.equal(pbView.handbookSubtitle, `Workspace product manual for ${dept.label} executives.`);
      assert.equal(pbView.filename, `${dept.label} Department - Executive.PDF`);
      assert.equal(pbView.isCustomUploaded, false);

      const pdfBytes = deptMod.buildDepartmentHandbookPdfBytes(dept.id);
      const pdfText = Buffer.from(pdfBytes).toString('utf8');
      assert.equal(pdfText.startsWith('%PDF-1.4\n'), true);
      assert.equal(pdfText.includes(`${dept.label} Executive Handbook`), true);
      assert.equal(pdfText.trimEnd().endsWith('%%EOF'), true);
    }

    const customOpsPlaybook = deptMod.buildDepartmentPlaybookView({
      departmentId: 'operations',
      livePlaybook: {
        department_id: 'operations',
        title: 'Operations Executive Handbook',
        subtitle: 'Workspace product manual for Operations executives.',
        filename: 'Operations Department - Executive.PDF',
        storage_path: 'operations/Operations-Department-Executive.pdf',
        file_size_bytes: 39014,
      },
    });
    assert.equal(customOpsPlaybook.isCustomUploaded, true);
    assert.equal(customOpsPlaybook.fileSizeLabel, '38.1 KB');
    assert.equal(
      deptMod.buildDepartmentPlaybookStoragePath('human_resources', 'HR Guide.pdf'),
      'human_resources/HR-Guide.pdf'
    );

    const opsAnalytics = deptMod.buildDepartmentAnalytics({
      departmentId: 'operations',
      members: deptMod.buildDepartmentMembersForView({
        departmentId: 'operations',
        access: cooAccess,
        currentUserId: 'coo-1',
        currentUserName: 'Mahmud Hasan',
      }),
      resources: deptMod.buildDepartmentResourcesForView({
        departmentId: 'operations',
        access: cooAccess,
      }),
    });
    assert.equal(opsAnalytics.memberCount >= 1, true);
    assert.equal(opsAnalytics.activeProjectsCount >= 1, true);

    const deptLibSrc = fs.readFileSync(path.resolve('src/lib/workspaceDepartments.ts'), 'utf8');
    assert.equal(deptLibSrc.includes('Department operating guidance and field resources.'), true);
    assert.equal(sectionsSrc.includes('playbookView.pageSubtitle'), true);
    assert.equal(sectionsSrc.includes('Download PDF'), true);

    const latestSchemaWithDepts = fs.readFileSync(path.resolve('supabase/schema.sql'), 'utf8');
    const deptMigrationSrc = fs.readFileSync(
      path.resolve('supabase/migrations/20261209010000_departments_and_ceo_access.sql'),
      'utf8'
    );
    const playbookMigrationSrc = fs.readFileSync(
      path.resolve('supabase/migrations/20261209020000_department_playbooks_storage.sql'),
      'utf8'
    );
    for (const sqlDoc of [latestSchemaWithDepts, deptMigrationSrc]) {
      assert.equal(sqlDoc.includes('public.departments'), true);
      assert.equal(sqlDoc.includes('public.department_resources'), true);
      assert.equal(sqlDoc.includes('private.is_current_user_ceo()'), true);
      assert.equal(sqlDoc.includes('private.current_user_department()'), true);
      assert.equal(sqlDoc.includes('public.get_department_members'), true);
      assert.equal(sqlDoc.includes('public_relations'), true);
      assert.equal(sqlDoc.includes("raw_user_meta_data->>'role'"), false);
    }
    for (const pbSqlDoc of [latestSchemaWithDepts, playbookMigrationSrc]) {
      assert.equal(pbSqlDoc.includes('public.department_playbooks'), true);
      assert.equal(pbSqlDoc.includes("'department-playbooks'"), true);
    }

    // -------------------------------------------------------------------------
    // 30. Live Bug Reports, Feature Requests & Realtime Sync Verification
    // -------------------------------------------------------------------------
    const feedbackBundle = path.join(tempRoot, 'workspaceFeedback.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/lib/workspaceFeedback.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: feedbackBundle,
    });
    const feedbackMod = await import(pathToFileURL(feedbackBundle).href);

    assert.deepEqual(
      feedbackMod.FEEDBACK_KIND_OPTIONS.map((k) => k.label),
      ['Bug Report', 'Feature Request']
    );
    assert.equal(
      feedbackMod.getFeedbackKindMeta('bug_report').emptyPrompt,
      'Choose a bug report to review its status.'
    );
    assert.equal(
      feedbackMod.getFeedbackKindMeta('feature_request').emptyPrompt,
      'Choose a feature request to review its status.'
    );

    const shortErr = feedbackMod.validateFeedbackDraft({ title: 'ab', description: '' });
    assert.equal(shortErr.ok, false);
    const validDraft = feedbackMod.validateFeedbackDraft({
      title: '  Sidebar active indicator lag  ',
      description: 'Observed on mobile toggle.',
    });
    assert.equal(validDraft.ok, true);
    assert.equal(validDraft.title, 'Sidebar active indicator lag');

    let fbList = [];
    const fb1 = {
      id: 'fb-1',
      kind: 'bug_report',
      title: 'Position revoke confirmation missing',
      description: 'Needs confirmation dialog.',
      priority: 'high',
      status: 'open',
      admin_note: null,
      department_id: 'operations',
      submitted_by: 'user-1',
      submitter_name: 'Mahmud Hasan',
      submitter_role_title: 'Chief Operational Officer',
      reviewed_by: null,
      reviewed_at: null,
      created_at: '2026-12-09T00:10:00.000Z',
      updated_at: '2026-12-09T00:10:00.000Z',
    };
    const fb2 = {
      ...fb1,
      id: 'fb-2',
      kind: 'feature_request',
      title: 'Export training CSV summary',
      priority: 'medium',
      created_at: '2026-12-09T00:20:00.000Z',
      updated_at: '2026-12-09T00:20:00.000Z',
    };

    fbList = feedbackMod.applyFeedbackRealtimeEvent(fbList, {
      eventType: 'INSERT',
      newRow: fb1,
    });
    fbList = feedbackMod.applyFeedbackRealtimeEvent(fbList, {
      eventType: 'INSERT',
      newRow: fb2,
    });
    // Duplicate INSERT idempotency
    fbList = feedbackMod.applyFeedbackRealtimeEvent(fbList, {
      eventType: 'INSERT',
      newRow: fb2,
    });
    assert.equal(fbList.length, 2);
    assert.equal(fbList[0].id, 'fb-2');

    fbList = feedbackMod.applyFeedbackRealtimeEvent(fbList, {
      eventType: 'UPDATE',
      newRow: {
        ...fb1,
        status: 'resolved',
        admin_note: 'Fixed in release.',
        updated_at: '2026-12-09T00:30:00.000Z',
      },
    });
    const updatedFb1 = fbList.find((i) => i.id === 'fb-1');
    assert.equal(updatedFb1.status, 'resolved');
    assert.equal(updatedFb1.admin_note, 'Fixed in release.');

    fbList = feedbackMod.applyFeedbackRealtimeEvent(fbList, {
      eventType: 'DELETE',
      oldRow: { id: 'fb-2' },
    });
    assert.equal(fbList.length, 1);
    assert.equal(fbList[0].id, 'fb-1');

    assert.equal(
      feedbackMod.isCliBugReport({
        kind: 'bug_report',
        title: '[CLI] Upload timeout',
        description: 'Details',
      }),
      true
    );
    assert.equal(
      feedbackMod.isCliBugReport({
        kind: 'bug_report',
        title: 'Custom crash summary',
        description: `User note\n\n${feedbackMod.CLI_DIAGNOSTICS_MARKER}\nCommand: craftly-corpus --sync`,
      }),
      true
    );
    assert.equal(
      feedbackMod.isCliBugReport({
        kind: 'feature_request',
        title: '[CLI] Idea',
        description: feedbackMod.CLI_DIAGNOSTICS_MARKER,
      }),
      false
    );

    assert.equal(sectionsSrc.includes('FEEDBACK'), true);
    assert.equal(sectionsSrc.includes('Bug reports and feature requests.'), true);
    assert.equal(sectionsSrc.includes('workspace_feedback_realtime'), true);
    assert.equal(sectionsSrc.includes('postgres_changes'), true);

    const feedbackMigrationSrc = fs.readFileSync(
      path.resolve('supabase/migrations/20261209030000_workspace_feedback_realtime.sql'),
      'utf8'
    );
    for (const fbSqlDoc of [latestSchemaWithDepts, feedbackMigrationSrc]) {
      assert.equal(fbSqlDoc.includes('public.workspace_feedback'), true);
      assert.equal(fbSqlDoc.includes('REPLICA IDENTITY FULL'), true);
      assert.equal(fbSqlDoc.includes('ALTER PUBLICATION supabase_realtime ADD TABLE public.workspace_feedback'), true);
      assert.equal(fbSqlDoc.includes('(select auth.uid()) = submitted_by'), true);
    }

    const latestAuthCtxSrc = fs.readFileSync(path.resolve('src/context/AuthContext.tsx'), 'utf8');
    const latestAuthScreenSrc = fs.readFileSync(path.resolve('src/components/AuthScreen.tsx'), 'utf8');
    assert.equal(
      latestAuthCtxSrc.includes('Authentication request timed out (Supabase Auth service unreachable).'),
      true
    );
    const signInBlock = latestAuthCtxSrc.slice(
      latestAuthCtxSrc.indexOf('const signIn ='),
      latestAuthCtxSrc.indexOf('const signUp =')
    );
    assert.equal(signInBlock.includes('await fetchProfileSafely'), false);
    assert.equal(signInBlock.includes('void fetchProfileSafely(data.user)'), true);
    assert.equal(latestAuthScreenSrc.includes('HTTP 522/544'), true);

    // -------------------------------------------------------------------------
    // 31. Account Profile, Security Credentials & Department Shift Verification
    // -------------------------------------------------------------------------
    assert.equal(workspaceNavMod.resolveWorkspaceSectionFromHash('#account'), 'account');
    assert.equal(workspaceNavMod.resolveWorkspaceSectionFromHash('#profile'), 'account');
    assert.equal(workspaceNavMod.resolveWorkspaceSectionFromHash('#menu'), 'menu');

    const accountLibBundle = path.join(tempRoot, 'accountProfile.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/lib/accountProfile.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: accountLibBundle,
    });
    const accountLibMod = await import(pathToFileURL(accountLibBundle).href);

    assert.deepEqual(
      accountLibMod.SECURITY_CREDENTIAL_ROWS.map((r) => r.title),
      [
        'Legal Agreement Paper',
        'Invitation',
        'Department Shift',
      ]
    );

    const agreementBytes = accountLibMod.buildLegalAgreementPdfBytes({
      fullName: 'Mahmud Hasan',
      positionTitle: 'Chief Operational Officer',
      departmentLabel: 'Operations',
      email: 'mah5472651@gmail.com',
      phone: '01313861223',
    });
    const agreementText = Buffer.from(agreementBytes).toString('utf8');
    assert.equal(agreementText.startsWith('%PDF-1.4\n'), true);
    assert.equal(agreementText.includes('Mahmud Hasan'), true);
    assert.equal(agreementText.includes('Chief Operational Officer'), true);
    assert.equal(agreementText.trimEnd().endsWith('%%EOF'), true);

    const keyBundle = await accountLibMod.generatePrivateKeyBundle({
      ownerName: 'Mahmud Hasan',
      ownerEmail: 'mah5472651@gmail.com',
      department: 'operations',
      positionTitle: 'Chief Operational Officer',
    });
    assert.equal(keyBundle.keyId.startsWith('craftly_key_'), true);
    assert.equal(/^[0-9a-f]{64}$/.test(keyBundle.fingerprintSha256), true);
    assert.equal(keyBundle.revokesPriorKeys, true);
    assert.equal(keyBundle.secretKeyBase64Url.length >= 40, true);
    assert.equal(
      accountLibMod.buildPersonalInvitationLink('https://craftly.ai/', 'user1234567890'),
      'https://craftly.ai/?invite=user123456'
    );

    const accountComponentSrc = fs.readFileSync(
      path.resolve('src/components/AccountProfileSection.tsx'),
      'utf8'
    );
    const latestSidebarForAccountSrc = fs.readFileSync(
      path.resolve('src/components/WorkspaceSidebar.tsx'),
      'utf8'
    );
    assert.equal(
      /bg-gradient-|from-|to-|indigo-|purple-|pink-|emerald-|sky-/.test(accountComponentSrc),
      false
    );
    assert.equal(accountComponentSrc.includes('REGISTERED PHONE'), true);
    assert.equal(accountComponentSrc.includes('WORKSPACE EMAIL'), true);
    assert.equal(accountComponentSrc.includes('Security & Workspace Credentials'), true);
    assert.equal(latestSidebarForAccountSrc.includes("onSelectSection('account')"), true);
    assert.equal(latestSidebarForAccountSrc.includes("activeSection === 'account'"), true);
    assert.equal(latestSidebarForAccountSrc.includes('<UserAvatar'), true);
    assert.equal(accountComponentSrc.includes('<UserAvatar'), true);
    const latestUserAvatarSrc = fs.readFileSync(path.resolve('src/components/UserAvatar.tsx'), 'utf8');
    assert.equal(latestUserAvatarSrc.includes('(!hasValidImg || !imgLoaded)'), true);
    assert.equal(latestUserAvatarSrc.includes('e.currentTarget.naturalWidth > 0'), true);

    const shiftMigrationSrc = fs.readFileSync(
      path.resolve('supabase/migrations/20261209040000_account_profile_credentials_and_shifts.sql'),
      'utf8'
    );
    for (const shiftSqlDoc of [latestSchemaWithDepts, shiftMigrationSrc]) {
      assert.equal(shiftSqlDoc.includes('public.department_shift_requests'), true);
      assert.equal(shiftSqlDoc.includes('(select auth.uid()) = requester_id'), true);
      assert.equal(shiftSqlDoc.includes('(select private.is_current_user_ceo())'), true);
    }

    assert.equal(
      dedupeMod.isDatabaseOrGatewayTimeoutError('The connection to the database timed out'),
      true
    );
    assert.equal(dedupeMod.isDatabaseOrGatewayTimeoutError('Storage upload timed out'), true);
    assert.equal(dedupeMod.isDatabaseOrGatewayTimeoutError('Failed to fetch'), false);
    assert.equal(
      dedupeMod
        .formatUploadFailureReason('The connection to the database timed out')
        .includes('Supabase database or storage is temporarily unreachable'),
      true
    );
    assert.equal(
      dedupeMod.formatUploadFailureReason('Failed to fetch').includes('check network/VPN connection'),
      true
    );
    const latestUploadZoneSrc = fs.readFileSync(path.resolve('src/components/UploadZone.tsx'), 'utf8');
    assert.equal(latestUploadZoneSrc.includes('const CONCURRENCY_LIMIT = 1;'), true);

    // -------------------------------------------------------------------------
    // 36. Work View (ACTIONS & MY RECORDS, Submit Task, Attendance, Leave & Home Consistency)
    // -------------------------------------------------------------------------
    const workBundle = path.join(tempRoot, 'workspaceWork.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/lib/workspaceWork.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: workBundle,
    });
    const workMod = await import(pathToFileURL(workBundle).href);

    assert.deepEqual(
      workMod.WORK_ACTIONS_NAV.map((i) => i.label),
      ['Submit Task', 'Request Leave']
    );
    assert.deepEqual(
      workMod.WORK_RECORDS_NAV.map((i) => i.label),
      ['Attendance Marked', 'Task History', 'Attendance History']
    );

    assert.equal(
      typeof workMod.validateWorkTaskSubmission({ notes: '   ', files: [] }),
      'string'
    );
    assert.equal(
      workMod.validateWorkTaskSubmission({ notes: 'Completed audit review', files: [] }),
      null
    );
    assert.equal(
      workMod.validateWorkTaskSubmission({
        notes: '',
        files: [{ name: 'evidence.zip', size: 1024 }],
      }),
      null
    );
    assert.equal(
      typeof workMod.validateLeaveRequest({
        startDate: '2026-12-10',
        endDate: '2026-12-09',
        reason: 'Medical appointment',
      }),
      'string'
    );
    assert.equal(
      workMod.validateLeaveRequest({
        startDate: '2026-12-10',
        endDate: '2026-12-11',
        reason: 'Family travel',
      }),
      null
    );

    const workFixedNowMs = Date.parse('2026-12-09T10:00:00.000Z');
    const unifiedWorkMetrics = workMod.mergeWorkIntoHomeMetrics({
      uploadRows: sampleWorkspaceRows,
      workTasks: [
        {
          id: 'wt-1',
          submitted_by: 'u1',
          submitter_name: 'Mahmud Hasan',
          department_id: 'operations',
          notes: 'Reviewed queue batch',
          attachments: [{ name: 'summary.pdf', size_bytes: 2048, mime_type: 'application/pdf' }],
          status: 'accepted',
          reviewed_by: 'u1',
          reviewed_at: '2026-12-09T09:00:00.000Z',
          created_at: '2026-12-09T08:30:00.000Z',
          updated_at: '2026-12-09T09:00:00.000Z',
        },
      ],
      attendanceRecords: [
        {
          id: 'wa-1',
          user_id: 'u1',
          user_name: 'Mahmud Hasan',
          department_id: 'operations',
          attendance_date: '2026-12-09',
          status: 'present',
          note: 'Online',
          marked_at: '2026-12-09T08:00:00.000Z',
        },
      ],
      currentUserId: 'u1',
      nowMs: workFixedNowMs,
    });
    assert.equal(unifiedWorkMetrics.totalAttendanceDays, 3);
    assert.equal(unifiedWorkMetrics.totalTaskDays, 2);
    assert.equal(unifiedWorkMetrics.acceptedTasksCount, 1);
    assert.equal(unifiedWorkMetrics.series.length, 14);
    assert.equal(unifiedWorkMetrics.attendanceHistoryEntries[0].dateKey, '2026-12-09');
    assert.equal(unifiedWorkMetrics.attendanceHistoryEntries[0].source, 'Check-In + Work');

    const latestWorkSectionsSrc = fs.readFileSync(
      path.resolve('src/components/WorkspaceSections.tsx'),
      'utf8'
    );
    assert.equal(latestWorkSectionsSrc.includes('ACTIONS'), true);
    assert.equal(latestWorkSectionsSrc.includes('MY RECORDS'), true);
    assert.equal(latestWorkSectionsSrc.includes('Submit Task'), true);
    assert.equal(latestWorkSectionsSrc.includes('Request Leave'), true);
    assert.equal(latestWorkSectionsSrc.includes('Attendance Marked'), true);
    assert.equal(latestWorkSectionsSrc.includes('Task History'), true);
    assert.equal(latestWorkSectionsSrc.includes('Attendance History'), true);
    assert.equal(latestWorkSectionsSrc.includes('Upload files'), true);
    assert.equal(latestWorkSectionsSrc.includes('Presence, task submissions, attendance, leave, and personal records.'), true);

    const workMigrationSrc = fs.readFileSync(
      path.resolve('supabase/migrations/20261209060000_work_tasks_attendance_leaves.sql'),
      'utf8'
    );
    const workSchemaSrc = fs.readFileSync(path.resolve('supabase/schema.sql'), 'utf8');
    for (const workSqlDoc of [workSchemaSrc, workMigrationSrc]) {
      assert.equal(workSqlDoc.includes('public.work_tasks'), true);
      assert.equal(workSqlDoc.includes('public.work_attendance'), true);
      assert.equal(workSqlDoc.includes('public.work_leave_requests'), true);
      assert.equal(workSqlDoc.includes('work-attachments'), true);
    }

    // -------------------------------------------------------------------------
    // 37. Hierarchical Unit Chat (Default Superior Unit + Down Arrow to Own Unit)
    // -------------------------------------------------------------------------
    const chatBundle = path.join(tempRoot, 'workspaceChat.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/lib/workspaceChat.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: chatBundle,
    });
    const chatMod = await import(pathToFileURL(chatBundle).href);

    assert.equal(chatMod.getInitialChatUnitIndex(), 0);
    const ceoChatUnits = chatMod.resolveUserChatUnits({
      userId: 'ceo-uid-1',
      displayName: 'Mahmud Hasan',
      isAdmin: true,
      profile: {
        id: 'ceo-uid-1',
        full_name: 'Mahmud Hasan',
        role: 'admin',
        department: 'operations',
        position_title: 'Interim CEO',
        is_ceo: true,
      },
      teamProfiles: [
        {
          id: 'ceo-uid-1',
          full_name: 'Mahmud Hasan',
          role: 'admin',
          department: 'operations',
          position_title: 'Interim CEO',
          is_ceo: true,
        },
        {
          id: 'wasif-uid',
          full_name: 'Wasif Abdullah Musa',
          role: 'admin',
          department: 'operations',
          position_title: 'Contributor',
          is_ceo: false,
        },
        {
          id: 'contrib-uid-1',
          full_name: 'Towfiq Ahmed Bhuiyan',
          role: 'contributor',
          department: 'operations',
          position_title: 'Contributor',
          is_ceo: false,
        },
      ],
    });

    assert.equal(ceoChatUnits.length, 2);
    // Index 0 = Default Superior Unit: Chairman Wasif Abdullah Musa's Unit
    assert.equal(ceoChatUnits[0].title, "Wasif Abdullah Musa's Unit");
    assert.equal(ceoChatUnits[0].level, 'superior');
    assert.deepEqual(
      ceoChatUnits[0].members.map((m) => m.roleLabel),
      ['Chairman', 'Vice Chairman', 'Managing Director', 'Male CEO', 'Female CEO']
    );
    assert.equal(ceoChatUnits[0].members[0].name, 'Wasif Abdullah Musa');
    assert.equal(
      chatMod.buildUnitMembersSummaryText(ceoChatUnits[0].members),
      'Wasif Abdullah Musa (Chairman), Vice Chairman, Managing Director, Mahmud Hasan (Male CEO), Female CEO'
    );

    // The unit header shows a folding member list, not a long line of names that pushes the thread down.
    const chatSectionSrc = fs.readFileSync(path.resolve('src/features/workspace/sections/ChatSection.tsx'), 'utf8');
    assert.match(chatSectionSrc, /<ChatUnitMembers/);
    assert.doesNotMatch(chatSectionSrc, /buildUnitMembersSummaryText/);
    const unitMembersSrc = fs.readFileSync(path.resolve('src/features/workspace/components/ChatUnitMembers.tsx'), 'utf8');
    assert.match(unitMembersSrc, /aria-expanded=\{open\}/, 'the member list opens and closes');
    assert.match(unitMembersSrc, /max-h-\[[^\]]+\] overflow-y-auto/, 'a long member list scrolls inside its panel');

    // Down arrow switches to user's own unit (Mahmud Hasan's Unit) without listing Chairman underneath
    const downIdx = chatMod.stepChatUnitIndex(0, 'down', ceoChatUnits.length);
    assert.equal(downIdx, 1);
    assert.equal(ceoChatUnits[downIdx].title, "Mahmud Hasan's Unit");
    assert.equal(ceoChatUnits[downIdx].level, 'own');
    assert.equal(
      ceoChatUnits[downIdx].members.some((m) => m.name === 'Towfiq Ahmed Bhuiyan'),
      true
    );
    assert.equal(
      ceoChatUnits[downIdx].members.some((m) => m.name === 'Wasif Abdullah Musa'),
      false
    );

    // Up arrow navigates cleanly back to superior unit
    const upIdx = chatMod.stepChatUnitIndex(downIdx, 'up', ceoChatUnits.length);
    assert.equal(upIdx, 0);
    assert.equal(ceoChatUnits[upIdx].title, "Wasif Abdullah Musa's Unit");

    // Per-unit Realtime isolation check
    const chairMsg = {
      id: 'chat-m1',
      unit_key: chatMod.CHAIRMAN_UNIT_KEY,
      unit_title: "Wasif Abdullah Musa's Unit",
      sender_id: 'ceo-uid-1',
      sender_name: 'Mahmud Hasan',
      sender_avatar_url: null,
      sender_role_title: 'Interim CEO',
      body: 'Quarterly executive briefing posted.',
      reply_to_id: null,
      reply_preview: null,
      bump_count: 0,
      bumped_by: [],
      seen_by: ['ceo-uid-1'],
      bumped_at: null,
      created_at: '2026-12-09T02:00:00.000Z',
      updated_at: '2026-12-09T02:00:00.000Z',
    };
    const otherUnitMsg = {
      ...chairMsg,
      id: 'chat-m2',
      unit_key: chatMod.EXECUTIVE_OPS_UNIT_KEY,
      body: 'Ops team update',
    };
    const afterChairInsert = chatMod.applyUnitChatRealtimeEvent(
      [],
      { eventType: 'INSERT', newRow: chairMsg },
      chatMod.CHAIRMAN_UNIT_KEY
    );
    const afterIgnoredCrossUnit = chatMod.applyUnitChatRealtimeEvent(
      afterChairInsert,
      { eventType: 'INSERT', newRow: otherUnitMsg },
      chatMod.CHAIRMAN_UNIT_KEY
    );
    assert.equal(afterIgnoredCrossUnit.length, 1);
    assert.equal(afterIgnoredCrossUnit[0].id, 'chat-m1');

    assert.equal(latestWorkSectionsSrc.includes('Write a message'), true);
    assert.equal(latestWorkSectionsSrc.includes('Switch up to superior unit'), true);
    assert.equal(latestWorkSectionsSrc.includes('Switch down to your own unit'), true);
    assert.equal(latestWorkSectionsSrc.includes('bump_unit_chat_message'), true);
    assert.equal(latestWorkSectionsSrc.includes('mark_unit_chat_seen'), true);

    const chatMigrationSrc = fs.readFileSync(
      path.resolve('supabase/migrations/20261209070000_unit_hierarchy_chat.sql'),
      'utf8'
    );
    for (const chatSqlDoc of [workSchemaSrc, chatMigrationSrc]) {
      assert.equal(chatSqlDoc.includes('public.unit_chat_messages'), true);
      assert.equal(chatSqlDoc.includes('public.bump_unit_chat_message'), true);
      assert.equal(chatSqlDoc.includes('public.mark_unit_chat_seen'), true);
      assert.equal(
        chatSqlDoc.includes('ALTER PUBLICATION supabase_realtime ADD TABLE public.unit_chat_messages'),
        true
      );
    }

    // -------------------------------------------------------------------------
    // 38. Live Corpus Generation Leaderboard (Visible to Admin & Contributor)
    // -------------------------------------------------------------------------
    const leaderboardBundle = path.join(tempRoot, 'workspaceLeaderboard.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/lib/workspaceLeaderboard.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: leaderboardBundle,
    });
    const leaderboardMod = await import(pathToFileURL(leaderboardBundle).href);

    const rankedInitial = leaderboardMod.rankLeaderboardEntries(
      [
        {
          user_id: 'u-b',
          display_name: 'Nadia Islam',
          position_title: 'Contributor',
          active_count: 120,
          completed_count: 80,
          total_size_bytes: 2 * 1024 * 1024,
          last_upload_at: '2026-12-09T03:00:00.000Z',
        },
        {
          user_id: 'u-a',
          display_name: 'Mahmud Hasan',
          position_title: 'Interim CEO',
          active_count: 280,
          completed_count: 200,
          total_size_bytes: 5 * 1024 * 1024,
          last_upload_at: '2026-12-09T04:00:00.000Z',
        },
        {
          user_id: 'u-zero',
          display_name: 'Inactive Account',
          active_count: 0,
          completed_count: 0,
          total_size_bytes: 0,
          last_upload_at: null,
        },
      ],
      'u-b'
    );

    assert.equal(rankedInitial.contributorCount, 2);
    assert.equal(rankedInitial.totalArchives, 400);
    assert.equal(rankedInitial.topEntry?.user_id, 'u-a');
    assert.equal(rankedInitial.topEntry?.rank, 1);
    assert.equal(rankedInitial.topEntry?.barPct, 100);
    assert.equal(rankedInitial.currentUserEntry?.user_id, 'u-b');
    assert.equal(rankedInitial.currentUserEntry?.rank, 2);
    assert.equal(rankedInitial.currentUserEntry?.sharePct, 30);
    assert.equal(rankedInitial.currentUserEntry?.isCurrentUser, true);
    assert.equal(leaderboardMod.formatLeaderboardBytes(5 * 1024 * 1024), '5.00 MB');

    const afterLiveIncrement = leaderboardMod.applyLeaderboardRealtimeEvent(rankedInitial.entries, {
      eventType: 'UPDATE',
      newRow: {
        user_id: 'u-b',
        display_name: 'Nadia Islam',
        position_title: 'Contributor',
        active_count: 320,
        completed_count: 100,
        total_size_bytes: 6 * 1024 * 1024,
      },
    });
    const rerankedAfterUpdate = leaderboardMod.rankLeaderboardEntries(afterLiveIncrement, 'u-b');
    assert.equal(rerankedAfterUpdate.totalArchives, 600);
    assert.equal(rerankedAfterUpdate.topEntry?.user_id, 'u-b');
    assert.equal(rerankedAfterUpdate.currentUserEntry?.rank, 1);

    const afterDeleteRow = leaderboardMod.applyLeaderboardRealtimeEvent(afterLiveIncrement, {
      eventType: 'DELETE',
      oldRow: { user_id: 'u-a' },
    });
    assert.equal(afterDeleteRow.length, 1);
    assert.equal(afterDeleteRow[0].user_id, 'u-b');

    const mappedContributors = leaderboardMod.mapContributorsToLeaderboardRows([
      {
        id: 'u-admin',
        full_name: 'Mahmud Hasan',
        avatar_url: null,
        role: 'admin',
        is_admin: true,
        upload_count: 383,
        total_size_bytes: 34 * 1024 * 1024,
      },
      {
        id: 'u-contrib-1',
        full_name: 'Fahmid Hasan Taohid',
        avatar_url: null,
        role: 'contributor',
        is_admin: false,
        upload_count: 206,
        total_size_bytes: 17 * 1024 * 1024,
      },
      {
        id: 'u-empty',
        full_name: 'No Uploads',
        role: 'contributor',
        upload_count: 0,
        total_size_bytes: 0,
      },
    ]);
    assert.equal(mappedContributors.length, 2);
    assert.equal(mappedContributors[0].user_id, 'u-admin');
    assert.equal(mappedContributors[0].position_title, 'Admin');
    assert.equal(mappedContributors[1].user_id, 'u-contrib-1');
    assert.equal(mappedContributors[1].position_title, 'Contributor');

    const rankedIncludingAdmins = leaderboardMod.rankLeaderboardEntries(
      mappedContributors,
      'u-contrib-1'
    );
    assert.equal(rankedIncludingAdmins.contributorCount, 2);
    assert.equal(rankedIncludingAdmins.totalArchives, 589);
    assert.equal(rankedIncludingAdmins.topEntry?.user_id, 'u-admin');
    assert.equal(rankedIncludingAdmins.currentUserEntry?.rank, 2);

    const leaderboardCardSrc = fs.readFileSync(
      path.resolve('src/components/CorpusLeaderboardCard.tsx'),
      'utf8'
    );
    assert.equal(leaderboardCardSrc.includes('Live Corpus Leaderboard'), true);
    assert.equal(leaderboardCardSrc.includes('Total Corpus Generated'), true);
    assert.equal(leaderboardCardSrc.includes('corpus_leaderboard_stats'), true);
    assert.equal(leaderboardCardSrc.includes('action=leaderboard'), true);
    assert.equal(leaderboardCardSrc.includes('seedInitialLeaderboardRows'), true);
    assert.equal(leaderboardCardSrc.includes('subscribeContributorsLeaderboardSync'), true);
    assert.equal(leaderboardCardSrc.includes('Top Contributor'), false);
    assert.equal(leaderboardCardSrc.includes('Your Standing'), false);
    assert.equal(leaderboardCardSrc.includes('>LIVE<'), false);
    assert.equal(leaderboardCardSrc.includes('1st Place'), true);
    assert.equal(leaderboardCardSrc.includes('2nd Place'), true);
    assert.equal(leaderboardCardSrc.includes('3rd Place'), true);
    assert.equal(leaderboardCardSrc.includes('runQueryWithRetry'), false);
    for (const bannedToken of ['bg-gradient-', 'indigo-', 'purple-', 'pink-']) {
      assert.equal(leaderboardCardSrc.includes(bannedToken), false);
    }

    const uploadsTableSyncSrc = readUploadsModuleBundle();
    assert.equal(uploadsTableSyncSrc.includes('emitContributorsLeaderboardSync'), true);

    const appTrainingSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    const leaderboardMountIdx = appTrainingSrc.indexOf('<CorpusLeaderboardCard');
    assert.equal(leaderboardMountIdx > 0, true);
    // CLI keys live on their own API & CLI page, not inside Training.
    assert.match(appTrainingSrc, /\{activeSection === 'developer' && \(\s*<CliAccessSection isAdmin=\{isAdmin\}>\s*<CliAccessCard \/>/);
    assert.equal(appTrainingSrc.slice(appTrainingSrc.indexOf('<TrainingSectionShell'), appTrainingSrc.indexOf('</TrainingSectionShell>')).includes('<CliAccessCard'), false);

    const edgeFnLeaderboardSrc = readCorpusUploadSource();
    assert.equal(edgeFnLeaderboardSrc.includes("action === 'leaderboard'"), true);
    assert.equal(edgeFnLeaderboardSrc.includes('listPublicLeaderboardEntries'), true);
    assert.equal(edgeFnLeaderboardSrc.includes("req.method === 'GET' && action"), true);
    assert.equal(edgeFnLeaderboardSrc.includes('adminUserIds'), false);

    const leaderboardMigrationSrc = fs.readFileSync(
      path.resolve('supabase/migrations/20261209090000_corpus_live_leaderboard.sql'),
      'utf8'
    );
    for (const lbSqlDoc of [workSchemaSrc, leaderboardMigrationSrc]) {
      assert.equal(lbSqlDoc.includes('public.corpus_leaderboard_stats'), true);
      assert.equal(lbSqlDoc.includes('public.get_corpus_leaderboard'), true);
      assert.equal(lbSqlDoc.includes('trg_corpus_uploads_leaderboard_ins'), true);
      assert.equal(lbSqlDoc.includes('Authenticated users read live corpus leaderboard'), true);
      assert.equal(
        lbSqlDoc.includes("lower(trim(COALESCE(p.role, 'contributor'))) <> 'admin'"),
        false
      );
      assert.equal(
        lbSqlDoc.includes('ALTER PUBLICATION supabase_realtime ADD TABLE public.corpus_leaderboard_stats'),
        true
      );
    }

    // -------------------------------------------------------------------------
    // 39. Pipelined Fast Bulk Upload (8x Storage + 2x DB Lock Guard + 6x Finalize)
    // -------------------------------------------------------------------------
    const limiter = dedupeMod.createConcurrencyLimiter(2);
    let activeWorkers = 0;
    let maxObservedWorkers = 0;
    const orderDone = [];
    await Promise.all(
      [1, 2, 3, 4, 5].map((idx) =>
        limiter(async () => {
          activeWorkers += 1;
          maxObservedWorkers = Math.max(maxObservedWorkers, activeWorkers);
          await new Promise((r) => setTimeout(r, 8));
          activeWorkers -= 1;
          orderDone.push(idx);
        })
      )
    );
    assert.equal(maxObservedWorkers, 2);
    assert.equal(orderDone.length, 5);

    const fastUploadZoneSrc = fs.readFileSync(path.resolve('src/components/UploadZone.tsx'), 'utf8');
    assert.equal(fastUploadZoneSrc.includes('const STORAGE_UPLOAD_CONCURRENCY = 12;'), true);
    assert.equal(fastUploadZoneSrc.includes('const FINALIZE_CONCURRENCY = 6;'), true);
    assert.equal(fastUploadZoneSrc.includes('const DB_COMMIT_BATCH_SIZE = 20;'), true);
    assert.equal(fastUploadZoneSrc.includes('const FINALIZE_BATCH_SIZE = 25;'), true);
    assert.equal(fastUploadZoneSrc.includes('createConcurrencyLimiter(CONCURRENCY_LIMIT)'), true);
    assert.equal(fastUploadZoneSrc.includes('submit_corpus_uploads_batch'), true);
    assert.equal(fastUploadZoneSrc.includes('finalize_serial_storage_batch'), true);
    assert.equal(fastUploadZoneSrc.includes('upload-shimmer-dark'), true);
    assert.equal(fastUploadZoneSrc.includes('upload-shimmer-light'), true);
    assert.equal(fastUploadZoneSrc.includes('10–100 CASES • {CORPUS_SIZE_RANGE_LABEL}'), true);
    assert.equal(fastUploadZoneSrc.includes('r12.1-zip/1'), true);
    assert.equal(fastUploadZoneSrc.includes('uploadBadgePop'), true);

    // -------------------------------------------------------------------------
    // 40. Inner ZIP Content Dedupe, Cancel Upload Controls & O(1) Trigger Migration
    // -------------------------------------------------------------------------
    const zipInspectBundle = path.join(tempRoot, 'zipContentInspect.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/lib/zipContentInspect.ts')],
      outfile: zipInspectBundle,
      bundle: true,
      platform: 'node',
      format: 'esm',
    });
    const zipInspectMod = await import(pathToFileURL(zipInspectBundle).href);

    // Two ZIPs with identical inner files (stored vs deflated, different outer ZIP bytes)
    const entryText = '{"id":"case-1","text":"hello world"}\n';
    const deflatedZipA = buildValidZipBuffer('CASES.jsonl', entryText);
    const wrappedZipB = buildValidZipBuffer('folder_a/CASES.jsonl', entryText);
    const modifiedZipC = buildValidZipBuffer('CASES.jsonl', '{"id":"case-1","text":"different"}\n');

    const fpA = await zipInspectMod.inspectZipContentBytes(new Uint8Array(deflatedZipA));
    const fpB = await zipInspectMod.inspectZipContentBytes(new Uint8Array(wrappedZipB));
    const fpC = await zipInspectMod.inspectZipContentBytes(new Uint8Array(modifiedZipC));
    assert.ok(fpA.contentSha256 && fpA.contentSha256.length === 64);
    assert.notEqual(fpA.contentSha256, fpB.contentSha256);
    assert.notEqual(fpA.contentSha256, fpC.contentSha256);

    // Same inner entries in reversed central-directory order -> identical contentSha256
    const buildMultiZip = (orderedEntries) => {
      const locals = [];
      const cds = [];
      let off = 0;
      for (const [name, content] of orderedEntries) {
        const nb = Buffer.from(name, 'utf8');
        const rb = Buffer.from(content, 'utf8');
        const cb = zlib.deflateRawSync(rb);
        const c32 = crc32(rb);
        const lfh = Buffer.alloc(30 + nb.length);
        lfh.writeUInt32LE(0x04034b50, 0);
        lfh.writeUInt16LE(20, 4);
        lfh.writeUInt16LE(8, 8);
        lfh.writeUInt32LE(c32, 14);
        lfh.writeUInt32LE(cb.length, 18);
        lfh.writeUInt32LE(rb.length, 22);
        lfh.writeUInt16LE(nb.length, 26);
        nb.copy(lfh, 30);
        const cd = Buffer.alloc(46 + nb.length);
        cd.writeUInt32LE(0x02014b50, 0);
        cd.writeUInt16LE(20, 4);
        cd.writeUInt16LE(20, 6);
        cd.writeUInt16LE(8, 10);
        cd.writeUInt32LE(c32, 16);
        cd.writeUInt32LE(cb.length, 20);
        cd.writeUInt32LE(rb.length, 24);
        cd.writeUInt16LE(nb.length, 28);
        cd.writeUInt32LE(off, 42);
        nb.copy(cd, 46);
        locals.push(lfh, cb);
        cds.push(cd);
        off += lfh.length + cb.length;
      }
      const cdBuf = Buffer.concat(cds);
      const eocd = Buffer.alloc(22);
      eocd.writeUInt32LE(0x06054b50, 0);
      eocd.writeUInt16LE(orderedEntries.length, 8);
      eocd.writeUInt16LE(orderedEntries.length, 10);
      eocd.writeUInt32LE(cdBuf.length, 12);
      eocd.writeUInt32LE(off, 16);
      return new Uint8Array(Buffer.concat([...locals, cdBuf, eocd]));
    };

    const reordered1 = buildMultiZip([
      ['a.txt', 'alpha'],
      ['b.txt', 'beta'],
    ]);
    const reordered2 = buildMultiZip([
      ['b.txt', 'beta'],
      ['a.txt', 'alpha'],
    ]);
    assert.notEqual(sha256BufferHex(Buffer.from(reordered1)), sha256BufferHex(Buffer.from(reordered2)));
    const fpR1 = await zipInspectMod.inspectZipContentBytes(reordered1);
    const fpR2 = await zipInspectMod.inspectZipContentBytes(reordered2);
    assert.equal(fpR1.contentSha256, fpR2.contentSha256);
    assert.equal(
      await workerMod.computeZipContentSha256(reordered1),
      fpR1.contentSha256
    );

    const innerDedupeClassified = dedupeMod.classifyIncomingFilesByHash(
      [
        {
          id: 'k1',
          file: reordered1,
          name: 'batch_a.zip',
          size: reordered1.length,
          type: 'application/zip',
          sha256: sha256BufferHex(Buffer.from(reordered1)),
          contentSha256: fpR1.contentSha256,
          v21CaseRawHashes: ['case_raw_1'],
        },
        {
          id: 'k2',
          file: reordered2,
          name: 'batch_b.zip',
          size: reordered2.length,
          type: 'application/zip',
          sha256: sha256BufferHex(Buffer.from(reordered2)),
          contentSha256: fpR2.contentSha256,
          v21CaseRawHashes: ['case_raw_2'],
        },
        {
          id: 'k3',
          file: modifiedZipC,
          name: 'batch_c.zip',
          size: modifiedZipC.length,
          type: 'application/zip',
          sha256: sha256BufferHex(modifiedZipC),
          contentSha256: fpC.contentSha256,
          v21CaseRawHashes: ['case_raw_1'],
        },
      ],
      []
    );
    assert.equal(innerDedupeClassified[0].status, 'queued');
    assert.equal(innerDedupeClassified[1].status, 'skipped_duplicate');
    assert.equal(innerDedupeClassified[2].status, 'skipped_duplicate');

    assert.equal(
      dedupeMod.classifyUniqueViolationError('duplicate_corpus_sha256: Archive already uploaded').status,
      'skipped_duplicate'
    );
    assert.equal(
      dedupeMod.classifyUniqueViolationError('duplicate_corpus_content_sha256: Identical inner archive data already uploaded').status,
      'skipped_duplicate'
    );
    assert.equal(fastUploadZoneSrc.includes('Cancel Upload'), true);
    assert.equal(fastUploadZoneSrc.includes('Cancel Remaining'), true);
    assert.equal(fastUploadZoneSrc.includes('check_corpus_duplicates_batch'), true);
    assert.equal(fastUploadZoneSrc.includes('content_sha256'), true);

    // -------------------------------------------------------------------------
    // 41. r12.1-zip/1 Strict Validator (Browser + Edge Worker) & 5 MB Gate
    // -------------------------------------------------------------------------
    const r12ClientBundle = path.join(tempRoot, 'r12Validator.mjs');
    const r12WorkerBundle = path.join(tempRoot, 'r12Worker.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/lib/r12Validator.ts')],
      outfile: r12ClientBundle,
      bundle: true,
      platform: 'node',
      format: 'esm',
    });
    await esbuild({
      entryPoints: [path.resolve('supabase/functions/corpus-upload/r12_worker.ts')],
      outfile: r12WorkerBundle,
      bundle: true,
      platform: 'node',
      format: 'esm',
    });
    const r12ClientMod = await import(pathToFileURL(r12ClientBundle).href);
    const r12WorkerMod = await import(pathToFileURL(r12WorkerBundle).href);

    const buildR12Fixture = (overrides = {}) => {
      const batchId = overrides.batchId ?? 'r12-smoke-batch-001';
      const e1Path = 'exhibits/b001-0001/e1.txt';
      const w1Path = 'exhibits/b001-0002/w1.txt';
      const w2Path = 'exhibits/b001-0002/w2.txt';
      const progPath = 'programs/b001-0003/solve.py';
      const checkerPath = 'programs/b001-0004/checker.py';
      const attemptPath = 'programs/b001-0004/attempt1.py';

      const e1Text =
        overrides.e1Text ?? 'Stipend register, March 2026\nKarim: 5600\nNusrat: 5650\nJahid: 5000\nDraft footer: pending cafeteria voucher.';
      const e2Path = 'exhibits/b001-0001/e2.txt';
      const e2Text = 'Superseded February draft: total stipend estimate was 14000.';
      const w1Text =
        overrides.w1Text ?? 'হালনাগাদ: ১ নভেম্বর ২০২৬। শনিবার: সকাল ১০টা থেকে বিকেল ৪টা।';
      const w2Text =
        overrides.w2Text ?? '২০২৩ সালের ভ্রমণ: গ্রন্থাগার শনিবার সকাল ৯টায় খোলে।';
      const mathE1Path = 'exhibits/b001-0003/doc.txt';
      const mathE1Text = 'প্রতিবেদন ৩: প্রতি একক দর ১২৫ টাকা এবং পরিমাণ ৪ একক। পুরনো খসড়া: ১১০ টাকা।';
      const mathE2Path = 'exhibits/b001-0003/errata.txt';
      const mathE2Text = 'সংশোধনী: মোট খরচ বের করতে ১২৫ × ৪ হিসাব করতে হবে।';
      const discE1Path = 'exhibits/b001-0004/spec.txt';
      const discE1Text = 'Find min partition cost over [2, 3]; optimal cost is 5. Unrelated note: draft tag v0.';
      const discE2Path = 'exhibits/b001-0004/notes.txt';
      const discE2Text = 'Verification constraint: items {2, 3} sum to 5.';
      const checkerSrc = 'def score(x): return sum(x)\nassert score([2, 3]) == 5\n';
      const attemptSrc = 'def solve(): return [1, 1]\n';

      const pyCode3 = 'print(125 * 4)';
      const pyCode4 = 'print(sum([2, 3]))';
      const calcExpr = '5600+5650+5000';
      const spanOf = (fullTxt, exId, q) => {
        const idx = Array.from(fullTxt).indexOf(q[0]) >= 0 ? fullTxt.indexOf(q) : 0;
        const cpStart = idx >= 0 ? Array.from(fullTxt.slice(0, idx)).length : 0;
        const cpLen = Array.from(q).length;
        return { exhibit_id: exId, quote: q, char_start: cpStart, char_end: cpStart + cpLen };
      };
      const bnDigit = (n) => String(n).replace(/[0-9]/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);
      const filesMap = new Map([
        [e1Path, e1Text],
        [e2Path, e2Text],
        [w1Path, w1Text],
        [w2Path, w2Text],
        [mathE1Path, mathE1Text],
        [mathE2Path, mathE2Text],
        [discE1Path, discE1Text],
        [discE2Path, discE2Text],
        [checkerPath, checkerSrc],
        [attemptPath, attemptSrc],
      ]);

      const defaultCases = [
        {
          case_id: 'b001-0001',
          variant_of: null,
          family_id: 'fam-b001-stipend',
          template_id: 'tpl-tools-chain-v2',
          split: 'train',
          script: 'latin',
          skill: 'tools_chain',
          approach: 'python.compute',
          approach_why: 'Needs multi-step register lookup before exact addition.',
          rights_status: 'cleared_original_work',
          review: { reviewer: 'craftly-qa-01', date: '2026-12-13', verdict: 'approved' },
          tools_used: [{ name: 'gemini-2.5-pro', purpose: 'drafting' }],
          task: 'tools.chain',
          language: 'en',
          difficulty: 3,
          messages: [
            { role: 'system', content: 'You are a careful auditor. Plan each step, compare sources, cite as [exhibit_id].' },
            { role: 'user', content: 'What was the total stipend paid in March, per the verified register?' },
            {
              role: 'assistant',
              content: 'Checking verified March stipend register [e1] first.',
              reasoning_content: 'Start by fetching e1, cross-check e2 draft, then calculate exact total.',
              tool_calls: [{ id: 'c1', name: overrides.badToolName ?? 'doc.read', arguments: { exhibit_id: 'e1', pages: '1' } }],
            },
            // A recorded failure carries its status (intake contract), so the replay keeps it as written.
            { role: 'tool', tool_call_id: 'c1', status: 'timeout', content: '{"error":"timeout"}' },
            { role: 'assistant', content: 'Retrying e1 lookup.', tool_calls: [{ id: 'c2', name: 'doc.read', arguments: { exhibit_id: 'e1', pages: '1' } }] },
            { role: 'tool', tool_call_id: 'c2', content: e1Text },
            { role: 'assistant', content: 'Checking draft e2 to verify superseded figure.', tool_calls: [{ id: 'c2b', name: 'doc.read', arguments: { exhibit_id: 'e2', pages: '1' } }] },
            { role: 'tool', tool_call_id: 'c2b', content: e2Text },
            { role: 'assistant', content: 'Summing stipends via calc.', tool_calls: [{ id: 'c3', name: 'calc', arguments: { expression: calcExpr } }] },
            {
              role: 'tool',
              tool_call_id: 'c3',
              content: '16250',
              execution_receipt: {
                tool_name: 'calc',
                expression: calcExpr,
                code_sha256: sha256BufferHex(Buffer.from(calcExpr, 'utf8')),
                verified_result: 16250,
                stdout: '16250',
                exit_code: 0,
                result_sha256: sha256BufferHex(Buffer.from('16250', 'utf8')),
              },
            },
            { role: 'assistant', content: 'The verified March register lists three stipends (5,600 + 5,650 + 5,000) totalling 16,250 [e1], superseding February draft 14,000 [e2].' },
          ],
          exhibits: [
            { exhibit_id: 'e1', kind: 'document', path: e1Path, source_url: null, retrieved_at: null, licence: 'craftly-team', first_visible_turn: 1, invented: true },
            { exhibit_id: 'e2', kind: 'document', path: e2Path, source_url: null, retrieved_at: null, licence: 'craftly-team', first_visible_turn: 1, invented: true },
          ],
          answer: '16,250',
          check: { type: 'number', value: 16250 },
          passages: [
            { passage_id: 'p1', ...spanOf(e1Text, 'e1', 'Karim: 5600\nNusrat: 5650\nJahid: 5000') },
            { passage_id: 'p2', ...spanOf(e2Text, 'e2', e2Text) },
          ],
          facts: [
            { fact_id: 'f1', passage_id: 'p1', statement: 'Stipends sum to 16250', status: 'in_force' },
            { fact_id: 'f2', passage_id: 'p2', statement: 'Draft listed 14000', status: 'superseded' },
          ],
          claims: [{ claim_id: 'cl1', statement: 'March total stipend is 16250', fact_ids: ['f1', 'f2'], supported: true }],
          conflicts: [{ conflict_id: 'cf1', topic: 'March total', fact_ids: ['f1', 'f2'], resolution: 'e1 supersedes e2' }],
          hypotheses: [{ hyp_id: 'h1', statement: 'Sum is 16250', status: 'supported' }],
          obligations: [{ obl_id: 'ob1', slot: 'march_total', state: 'delivered', witness: 'e1' }],
          citations: [
            { claim: 'three stipends totalling 16,250', ...spanOf(e1Text, 'e1', 'Karim: 5600\nNusrat: 5650\nJahid: 5000') },
            { claim: 'superseded february draft', ...spanOf(e2Text, 'e2', e2Text) },
          ],
          noise: [{ ...spanOf(e1Text, 'e1', 'Draft footer: pending cafeteria voucher.'), relevant: false }],
        },
        {
          case_id: 'b001-0002',
          variant_of: null,
          family_id: 'fam-b001-library',
          template_id: 'tpl-research-conflict-v2',
          split: 'train',
          script: 'latin',
          skill: 'research',
          approach: 'fetch_and_cite',
          approach_why: 'Must compare official library site against outdated 2023 blog.',
          rights_status: 'cleared_original_work',
          review: { reviewer: 'craftly-qa-01', date: '2026-12-13', verdict: 'approved' },
          tools_used: [{ name: 'gemini-2.5-pro', purpose: 'drafting' }],
          task: 'research.web',
          language: 'bn',
          difficulty: 3,
          messages: [
            { role: 'user', content: 'নীলগঞ্জ পৌর গ্রন্থাগার শনিবার কখন খোলে?' },
            { role: 'assistant', content: 'ওয়েব সার্চ করে সরকারি সাইট ও অন্য উৎস দেখছি।', tool_calls: [{ id: 's1', name: 'web.search', arguments: { query: 'নীলগঞ্জ পৌর গ্রন্থাগার শনিবার' } }] },
            {
              role: 'tool',
              tool_call_id: 's1',
              content:
                '[{"title":"গ্রন্থাগারের সময়সূচি","url":"https://library.nilganj.example/hours","snippet":"শনিবার..."},{"title":"নীলগঞ্জ ভ্রমণ ব্লগ","url":"https://blog.example/nilganj","snippet":"গ্রন্থাগার..."}]',
            },
            { role: 'assistant', content: 'সরকারি পাতাটি যাচাই করছি।', tool_calls: [{ id: 'f1', name: 'web.fetch', arguments: { url: 'https://library.nilganj.example/hours' } }] },
            { role: 'tool', tool_call_id: 'f1', content: w1Text },
            { role: 'assistant', content: 'তুলনার জন্য ব্লগ পাতাটি পড়ছি।', tool_calls: [{ id: 'f2', name: 'web.fetch', arguments: { url: 'https://blog.example/nilganj' } }] },
            { role: 'tool', tool_call_id: 'f2', content: w2Text },
            {
              role: 'assistant',
              content:
                'গ্রন্থাগারের নিজস্ব ওয়েবসাইট অনুযায়ী শনিবার সকাল ১০টায় খোলে এবং বিকেল ৪টায় বন্ধ হয় [w1]। একটি ব্লগে সকাল ৯টা লেখা আছে, তবে সেটি ২০২৩ সালের পুরনো তথ্য [w2]।',
            },
          ],
          exhibits: [
            {
              exhibit_id: 'w1',
              kind: 'web_page',
              path: w1Path,
              source_url: 'https://library.nilganj.example/hours',
              retrieved_at: '2026-12-01',
              licence: 'craftly-team',
              first_visible_turn: null,
              invented: overrides.w1Invented ?? true,
            },
            {
              exhibit_id: 'w2',
              kind: 'web_page',
              path: w2Path,
              source_url: 'https://blog.example/nilganj',
              retrieved_at: '2026-12-01',
              licence: 'craftly-team',
              first_visible_turn: null,
              invented: true,
            },
          ],
          answer: 'সকাল ১০টা',
          check: { type: 'citations', required: ['w1'], contains: ['১০টা'] },
          passages: [
            { passage_id: 'p1', ...spanOf(w1Text, 'w1', 'শনিবার: সকাল ১০টা থেকে বিকেল ৪টা') },
            { passage_id: 'p2', ...spanOf(w2Text, 'w2', w2Text) },
          ],
          facts: [
            { fact_id: 'f1', passage_id: 'p1', statement: 'শনিবার সকাল ১০টায় খোলে', status: 'in_force' },
            { fact_id: 'f2', passage_id: 'p2', statement: '২০২৩ ব্লগে সকাল ৯টা', status: 'superseded' },
          ],
          claims: [{ claim_id: 'cl1', statement: 'শনিবার সকাল ১০টায় খোলে', fact_ids: ['f1', 'f2'], supported: true }],
          conflicts: [{ conflict_id: 'cf1', topic: 'খোলার সময়', fact_ids: ['f1', 'f2'], resolution: '২০২৬ সাইট গৃহীত' }],
          hypotheses: [{ hyp_id: 'h1', statement: 'সকাল ১০টা সঠিক', status: 'supported' }],
          obligations: [{ obl_id: 'ob1', slot: 'opening_hour', state: 'delivered', witness: 'w1' }],
          citations: [
            { claim: 'শনিবার সকাল ১০টায় খোলে', ...(overrides.badQuote ? { exhibit_id: 'w1', quote: overrides.badQuote, char_start: 0, char_end: 5 } : spanOf(w1Text, 'w1', 'শনিবার: সকাল ১০টা থেকে বিকেল ৪টা')) },
            { claim: 'ব্লগে সকাল ৯টা, ২০২৩ সালের', ...spanOf(w2Text, 'w2', '২০২৩ সালের ভ্রমণ: গ্রন্থাগার শনিবার সকাল ৯টায় খোলে।') },
          ],
          noise: [{ ...spanOf(w2Text, 'w2', '২০২৩ সালের ভ্রমণ: গ্রন্থাগার শনিবার সকাল ৯টায় খোলে।'), relevant: true }],
        },
        {
          case_id: 'b001-0003',
          variant_of: null,
          family_id: 'fam-b001-math',
          template_id: 'tpl-math-py-v2',
          split: 'train',
          script: 'latin',
          skill: 'math_python',
          approach: 'python.compute',
          approach_why: 'Needs verified Python computation after reading errata.',
          rights_status: 'cleared_original_work',
          review: { reviewer: 'craftly-qa-01', date: '2026-12-13', verdict: 'approved' },
          tools_used: [{ name: 'gemini-2.5-pro', purpose: 'drafting' }],
          task: 'reasoning.math',
          language: 'bn',
          difficulty: 3,
          messages: [
            { role: 'user', content: 'প্রতিবেদন ৩ অনুযায়ী ৪ এককের মোট খরচ কত টাকা?' },
            { role: 'assistant', content: 'পাইথনে ১২৫ × ৪ হিসাব যাচাই করছি।', tool_calls: [{ id: 'm1', name: 'python.run', arguments: { code: pyCode3 } }] },
            {
              role: 'tool',
              tool_call_id: 'm1',
              content: '500\n',
              execution_receipt: {
                tool_name: 'python.run',
                code_sha256: sha256BufferHex(Buffer.from(pyCode3, 'utf8')),
                python_version: '3.12.16',
                stdout: '500\n',
                exit_code: 0,
                result_sha256: sha256BufferHex(Buffer.from('500\n', 'utf8')),
              },
            },
            { role: 'assistant', content: 'প্রতিবেদন ও সংশোধনী অনুযায়ী ১২৫ × ৪ = ৫০০ টাকা মোট খরচ নির্ধারিত হয়েছে [d1][d2]।' },
          ],
          exhibits: [
            { exhibit_id: 'd1', kind: 'document', path: mathE1Path, source_url: null, retrieved_at: null, licence: 'craftly-team', first_visible_turn: 1, invented: true },
            { exhibit_id: 'd2', kind: 'document', path: mathE2Path, source_url: null, retrieved_at: null, licence: 'craftly-team', first_visible_turn: 1, invented: true },
          ],
          answer: '৫০০',
          check: { type: 'number', value: 500 },
          passages: [
            { passage_id: 'p1', ...spanOf(mathE1Text, 'd1', 'প্রতি একক দর ১২৫ টাকা এবং পরিমাণ ৪ একক') },
            { passage_id: 'p2', ...spanOf(mathE2Text, 'd2', '১২৫ × ৪ হিসাব করতে হবে') },
          ],
          facts: [{ fact_id: 'f1', passage_id: 'p1', statement: 'মোট খরচ ৫০০', status: 'in_force' }],
          claims: [{ claim_id: 'cl1', statement: 'মোট খরচ ৫০০ টাকা', fact_ids: ['f1'], supported: true }],
          conflicts: [{ conflict_id: 'cf1', topic: 'পুরনো খসড়া ১১০', fact_ids: ['f1'], resolution: 'সংশোধনী গৃহীত' }],
          hypotheses: [{ hyp_id: 'h1', statement: '১২৫ * ৪ = ৫০০', status: 'supported' }],
          obligations: [{ obl_id: 'ob1', slot: 'total_cost', state: 'delivered', witness: 'd1' }],
          citations: [
            { claim: 'দর ১২৫ এবং পরিমাণ ৪ একক', ...spanOf(mathE1Text, 'd1', 'প্রতি একক দর ১২৫ টাকা এবং পরিমাণ ৪ একক') },
            { claim: 'সংশোধনী সূত্র', ...spanOf(mathE2Text, 'd2', '১২৫ × ৪ হিসাব করতে হবে') },
          ],
          noise: [{ ...spanOf(mathE1Text, 'd1', 'পুরনো খসড়া: ১১০ টাকা।'), relevant: true }],
        },
        {
          case_id: 'b001-0004',
          variant_of: null,
          family_id: 'fam-b001-disc',
          template_id: 'tpl-discovery-opt-v2',
          split: 'train',
          script: 'latin',
          skill: 'discovery',
          approach: 'python.compute',
          approach_why: 'Discovery optimization requires Python checker verification.',
          rights_status: 'cleared_original_work',
          review: { reviewer: 'craftly-qa-01', date: '2026-12-13', verdict: 'approved' },
          tools_used: [{ name: 'gemini-2.5-pro', purpose: 'drafting' }],
          task: 'discovery.search',
          language: 'en',
          difficulty: 5,
          messages: [
            { role: 'user', content: 'Minimize cover sum.' },
            { role: 'assistant', content: 'Running verified Python check over partition items [2, 3].', tool_calls: [{ id: 'dc1', name: 'python.run', arguments: { code: pyCode4 } }] },
            {
              role: 'tool',
              tool_call_id: 'dc1',
              content: '5\n',
              execution_receipt: {
                tool_name: 'python.run',
                code_sha256: sha256BufferHex(Buffer.from(pyCode4, 'utf8')),
                python_version: '3.12.16',
                stdout: '5\n',
                exit_code: 0,
                result_sha256: sha256BufferHex(Buffer.from('5\n', 'utf8')),
              },
            },
            { role: 'assistant', content: 'Confirmed optimal cover score 5 across {2, 3} [d1][d2].' },
          ],
          exhibits: [
            { exhibit_id: 'd1', kind: 'document', path: discE1Path, source_url: null, retrieved_at: null, licence: 'craftly-team', first_visible_turn: 1, invented: true },
            { exhibit_id: 'd2', kind: 'document', path: discE2Path, source_url: null, retrieved_at: null, licence: 'craftly-team', first_visible_turn: 1, invented: true },
          ],
          problem: { statement: 'Minimize cover score', score_direction: 'min', best_known: 5, source_of_best_known: 'craftly-internal' },
          checker: checkerPath,
          attempts: [{ program: attemptPath, score: 8, verdict: 'suboptimal' }],
          answer: '5',
          check: { type: 'number', value: 5 },
          passages: [{ passage_id: 'p1', ...spanOf(discE1Text, 'd1', 'optimal cost is 5') }],
          facts: [{ fact_id: 'f1', passage_id: 'p1', statement: 'Optimal cost is 5', status: 'in_force' }],
          claims: [{ claim_id: 'cl1', statement: 'Optimal score 5', fact_ids: ['f1'], supported: true }],
          conflicts: [],
          hypotheses: [{ hyp_id: 'h1', statement: 'sum([2, 3]) == 5', status: 'supported' }],
          obligations: [{ obl_id: 'ob1', slot: 'min_cost', state: 'delivered', witness: 'd1' }],
          citations: [
            { claim: 'optimal cost is 5', ...spanOf(discE1Text, 'd1', 'optimal cost is 5') },
            { claim: 'verification items', ...spanOf(discE2Text, 'd2', discE2Text) },
          ],
          noise: [{ ...spanOf(discE1Text, 'd1', 'Unrelated note: draft tag v0.'), relevant: false }],
        },
      ];

      for (let i = 5; i <= 10; i++) {
        const isPres = i === 5;
        const isExpl = i === 6;
        const isMath2 = i === 9;
        const isDisc2 = i === 10;
        const cid = `b001-${String(i).padStart(4, '0')}`;
        const exPath = `exhibits/${cid}/doc.txt`;
        const ex2Path = `exhibits/${cid}/memo.txt`;
        const exTxt = isDisc2
          ? 'Warehouse target spec: 12 packets verified in stock. Draft tag: unverified note.\n'
          : `প্রতিবেদন ${bnDigit(i)}: মোট ১২টি প্যাকেট গুদামে জমা আছে। অপ্রাসঙ্গিক টিপ্পনী: খসড়া ট্যাগ।\n`;
        const ex2Txt = isDisc2
          ? 'Supplemental branch memo: warehouse branch has zero arrears.\n'
          : `পরিপূরক মেমো ${bnDigit(i)}: গুদাম শাখায় কোনো বকেয়া নেই।\n`;
        filesMap.set(exPath, exTxt);
        filesMap.set(ex2Path, ex2Txt);
        const sk = isPres ? 'presentation' : isExpl ? 'explanation' : isMath2 ? 'math_python' : isDisc2 ? 'discovery' : 'report';
        const app = isPres
          ? 'create_presentation'
          : isExpl
            ? 'explain_stepwise'
            : isMath2 || isDisc2
              ? 'python.compute'
              : i === 7
                ? 'direct_answer'
                : 'fetch_and_cite';
        const tsk = isPres || isExpl ? 'documents.create' : isMath2 ? 'reasoning.math' : isDisc2 ? 'discovery.search' : 'documents.read';
        const asstText = isPres
          ? 'স্লাইড ১: গুদাম সারসংক্ষেপ\n- মোট ১২টি প্যাকেট জমা আছে [ex-1]\n\nস্লাইড ২: মেমো যাচাই\n- কোনো বকেয়া নেই [ex-2]\n\nস্লাইড ৩: অডিট অনুমোদন\n- মাসিক হিসাব চূড়ান্ত [ex-1]'
          : isExpl
            ? 'ধাপ ১: মূল প্রতিবেদন অনুযায়ী মোট ১২টি প্যাকেট গুদামে জমা আছে [ex-1]।\nধাপ ২: পরিপূরক মেমো অনুযায়ী কোনো বকেয়া নেই [ex-2]।'
            : 'মোট ১২টি প্যাকেট গুদামে জমা আছে [ex-1] এবং পরিপূরক মেমো অনুযায়ী কোনো বকেয়া নেই [ex-2]।';
        // documents.create ends in a doc.write call (replay rule), then the answer.
        const writeTurns = (name) => [
          { role: 'assistant', content: 'খসড়াটি ফাইলে লিখছি।', tool_calls: [{ id: `w${i}`, name: 'doc.write', arguments: { path: name, content: asstText } }] },
          { role: 'tool', tool_call_id: `w${i}`, content: `saved ${name}` },
        ];
        const caseMessages = isPres
          ? [
              { role: 'user', content: `প্রতিবেদন ${bnDigit(i)} অনুযায়ী কয়টি প্যাকেট জমা আছে তা স্লাইড আকারে দিন?` },
              ...writeTurns('slides.md'),
              { role: 'assistant', content: asstText },
            ]
          : isExpl
            ? [
                { role: 'user', content: `প্রতিবেদন ${bnDigit(i)} অনুযায়ী মোট প্যাকেট কত?` },
                { role: 'assistant', content: 'মূল প্রতিবেদন অনুযায়ী ১২টি প্যাকেট জমা আছে [ex-1]।' },
                { role: 'user', content: 'আসলে গুদাম শাখার বকেয়া অবস্থাও যোগ করে ধাপে ধাপে ব্যাখ্যা করুন।' },
                ...writeTurns('explanation.md'),
                { role: 'assistant', content: asstText },
              ]
            : isMath2 || isDisc2
              ? [
                  { role: 'user', content: isDisc2 ? 'Verify optimal warehouse packet target 12 [ex-1].' : `প্রতিবেদন ${bnDigit(i)} অনুযায়ী কয়টি প্যাকেট জমা আছে?` },
                  {
                    role: 'assistant',
                    content: isDisc2 ? 'Checking target with Python script.' : 'পাইথনে সংখ্যাটি যাচাই করছি।',
                    tool_calls: [{ id: `c${i}`, name: 'calc', arguments: { expression: '6+6' } }],
                  },
                  {
                    role: 'tool',
                    tool_call_id: `c${i}`,
                    content: '12',
                    execution_receipt: {
                      tool_name: 'calc',
                      expression: '6+6',
                      code_sha256: sha256BufferHex(Buffer.from('6+6', 'utf8')),
                      verified_result: 12,
                      stdout: '12',
                      exit_code: 0,
                      result_sha256: sha256BufferHex(Buffer.from('12', 'utf8')),
                    },
                  },
                  { role: 'assistant', content: isDisc2 ? 'Verified optimal allocation 12 packets with zero arrears [ex-1][ex-2].' : asstText },
                ]
              : [
                  { role: 'user', content: `প্রতিবেদন ${bnDigit(i)} অনুযায়ী কয়টি প্যাকেট জমা আছে?` },
                  { role: 'assistant', content: asstText },
                ];
        if (isDisc2) {
          filesMap.set(`programs/${cid}/checker.py`, checkerSrc);
          filesMap.set(`programs/${cid}/attempt1.py`, attemptSrc);
        }
        defaultCases.push({
          case_id: cid,
          variant_of: null,
          family_id: `fam-b001-doc-${i}`,
          template_id: `tpl-${sk}-v2`,
          split: 'train',
          script: 'latin',
          skill: sk,
          approach: app,
          approach_why: `Selected ${app} matching requested user format.`,
          rights_status: 'cleared_original_work',
          review: { reviewer: 'craftly-qa-01', date: '2026-12-13', verdict: 'approved' },
          tools_used: [{ name: 'gemini-2.5-pro', purpose: 'drafting' }],
          task: tsk,
          language: isDisc2 ? 'en' : 'bn',
          difficulty: 2,
          messages: caseMessages,
          ...(isDisc2
            ? {
                problem: { statement: 'Verify 12 packet target', score_direction: 'min', best_known: 12, source_of_best_known: 'craftly-internal' },
                checker: `programs/${cid}/checker.py`,
                attempts: [{ program: `programs/${cid}/attempt1.py`, score: 12, verdict: 'optimal' }],
              }
            : {}),
          exhibits: [
            { exhibit_id: 'ex-1', kind: 'document', path: exPath, source_url: null, retrieved_at: null, licence: 'craftly-team', first_visible_turn: 1, invented: true },
            { exhibit_id: 'ex-2', kind: 'document', path: ex2Path, source_url: null, retrieved_at: null, licence: 'craftly-team', first_visible_turn: 1, invented: true },
          ],
          answer: isDisc2 ? '12' : isExpl ? 'মোট ১২টি প্যাকেট [ex-1]' : i === 8 ? '১২টি প্যাকেট ও শূন্য বকেয়া' : '১২টি প্যাকেট',
          check: isExpl || isDisc2 ? { type: 'number', value: 12 } : { type: 'citations', required: ['ex-1'], contains: ['১২টি'] },
          passages: [
            {
              passage_id: 'p1',
              ...spanOf(exTxt, 'ex-1', isDisc2 ? '12 packets verified in stock' : 'মোট ১২টি প্যাকেট গুদামে জমা আছে'),
            },
          ],
          facts: [
            {
              fact_id: 'f1',
              passage_id: 'p1',
              statement: isDisc2 ? '12 packets verified in stock' : 'মোট ১২টি প্যাকেট জমা আছে',
              status: 'in_force',
            },
          ],
          claims: [
            {
              claim_id: 'cl1',
              statement: isDisc2 ? '12 packets verified in stock' : 'মোট ১২টি প্যাকেট জমা আছে',
              fact_ids: ['f1'],
              supported: true,
            },
          ],
          conflicts: [],
          hypotheses: [],
          obligations: [{ obl_id: 'ob1', slot: 'packet_count', state: 'delivered', witness: 'ex-1' }],
          citations: [
            {
              claim: isDisc2 ? '12 packets verified in stock' : 'মোট ১২টি প্যাকেট জমা আছে',
              ...spanOf(exTxt, 'ex-1', isDisc2 ? '12 packets verified in stock' : 'মোট ১২টি প্যাকেট গুদামে জমা আছে'),
            },
            {
              claim: isDisc2 ? 'zero arrears' : 'কোনো বকেয়া নেই',
              ...spanOf(ex2Txt, 'ex-2', isDisc2 ? 'warehouse branch has zero arrears.' : 'গুদাম শাখায় কোনো বকেয়া নেই।'),
            },
          ],
          noise: [
            {
              ...spanOf(exTxt, 'ex-1', isDisc2 ? 'Draft tag: unverified note.' : 'অপ্রাসঙ্গিক টিপ্পনী: খসড়া ট্যাগ।'),
              relevant: false,
            },
          ],
        });
      }

      const cases = overrides.cases ?? defaultCases;
      filesMap.set('cases.jsonl', withNoteFields(cases).map((c) => JSON.stringify(c)).join('\n') + '\n');
      const shaMap = {};
      for (const [fPath, content] of filesMap.entries()) {
        shaMap[fPath] = overrides.badSha && fPath === w1Path ? '0'.repeat(64) : sha256BufferHex(Buffer.from(content, 'utf8'));
      }
      const manifestObj = {
        format_version: overrides.formatVersion ?? 'r12.1-zip/1',
        batch_id: batchId,
        created: '2026-12-13',
        authors: ['author-alpha'],
        tools_used: [{ name: 'gemini', purpose: 'editing' }],
        licence: 'craftly-team',
        rights_status: overrides.rightsStatus ?? 'cleared_original_work',
        ...(overrides.omitTargetMixTag ? {} : { target_mix_tag: 'balanced_frontier' }),
        case_count: cases.length,
        sha256: shaMap,
      };
      const entries = [['manifest.json', JSON.stringify(manifestObj, null, 2) + '\n'], ...filesMap.entries()];
      return buildMultiZip(entries);
    };

    const validR12Zip = buildR12Fixture();
    const clientValidRes = await r12ClientMod.validateR12ArchiveBytes(validR12Zip);
    assert.equal(clientValidRes.valid, true, `Expected valid r12 client result, got: ${clientValidRes.defects.join('; ')}`);
    assert.equal(clientValidRes.batchId, 'r12-smoke-batch-001');
    assert.equal(clientValidRes.summary.case_count, 10);
    assert.equal(clientValidRes.summary.languages.bn, 7);
    assert.equal(clientValidRes.summary.tools_with_recovery, 1);
    assert.equal(clientValidRes.summary.grounding_cases, 10);
    assert.equal(clientValidRes.summary.presentation_cases >= 1, true);
    assert.equal(clientValidRes.summary.explanation_cases >= 1, true);

    const edgeValidRes = await r12WorkerMod.screenR12Archive(validR12Zip, 5_242_880);
    assert.equal(edgeValidRes.format_version, 'r12.1-zip/1');
    assert.equal(edgeValidRes.batch_id, 'r12-smoke-batch-001');
    assert.equal(edgeValidRes.case_count, 10);
    assert.equal(edgeValidRes.summary.tasks['tools.chain'], 1);
    assert.equal(edgeValidRes.summary.tasks['research.web'], 1);
    assert.equal(edgeValidRes.summary.tasks['reasoning.math'], 2);
    assert.equal(edgeValidRes.summary.tasks['discovery.search'], 2);

    const inspectedR12 = await zipInspectMod.inspectZipContentBytes(validR12Zip);
    assert.equal(inspectedR12.v21BatchId, 'r12-smoke-batch-001');
    assert.equal(inspectedR12.v21CaseIds.length, 10);
    assert.equal(inspectedR12.v21CaseRawHashes.length, 10);

    // Reject <10 cases per zip (Rule 10: 10-100 cases)
    const tooFewZip = buildR12Fixture({
      cases: (() => {
        const res = [];
        for (let i = 1; i <= 3; i++) {
          res.push({
            case_id: `b001-000${i}`,
            variant_of: null,
            task: 'code.write',
            language: 'en',
            difficulty: 1,
            messages: [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Ok' }],
            exhibits: [],
            answer: '5',
            check: { type: 'number', value: 5 },
            citations: [],
          });
        }
        return res;
      })(),
    });
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(tooFewZip)).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(tooFewZip, 5_242_880));

    // Reject undeclared tool name (Rule 1)
    const badToolZip = buildR12Fixture({ badToolName: 'random.tool' });
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(badToolZip)).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(badToolZip, 5_242_880));

    // Reject .example exhibit without invented: true (Rule 3)
    const missingInventedZip = buildR12Fixture({ w1Invented: false });
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(missingInventedZip)).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(missingInventedZip, 5_242_880));

    // Reject legacy V21 MANIFEST.json archive under r12.1-zip/1 rules
    const legacyV21Only = buildMultiZip([
      ['MANIFEST.json', JSON.stringify({ format_version: 'craftly-v21', batch_id: 'legacy-1', case_count: 1 })],
      ['CASES.jsonl', '{"cid":"c1"}\n'],
    ]);
    const v21ClientRes = await r12ClientMod.validateR12ArchiveBytes(legacyV21Only);
    assert.equal(v21ClientRes.valid, false);
    assert.match(v21ClientRes.defects[0], /r12\.1-zip\/1|Legacy V21/i);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(legacyV21Only, 5_242_880));

    // Reject "Administrative appendix" padding
    const paddedZip = buildR12Fixture({
      e1Text: 'Stipend register, March 2026\nKarim: 5600\nNusrat: 5650\nJahid: 5000\nAdministrative appendix: repeated template padding note.\n',
    });
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(paddedZip)).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(paddedZip, 5_242_880));

    // Reject unconfirmable verbatim citation quote
    const badQuoteZip = buildR12Fixture({ badQuote: 'এই উদ্ধৃতি ফাইলে নেই' });
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(badQuoteZip)).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(badQuoteZip, 5_242_880));

    // Reject non-NFC Bangla (e.g. composition-excluded \u09df instead of NFC \u09af\u09bc)
    const nonNfcZip = buildR12Fixture({
      w1Text: 'বাংলা\u09df হালনাগাদ: ১ নভেম্বর ২০২৬। শনিবার: সকাল ১০টা থেকে বিকেল ৪টা।',
    });
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(nonNfcZip)).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(nonNfcZip, 5_242_880));

    // Reject manifest sha256 mismatch
    const badShaZip = buildR12Fixture({ badSha: true });
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(badShaZip)).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(badShaZip, 5_242_880));

    // Reject personal phone PII in exhibit
    const piiZip = buildR12Fixture({
      e1Text: 'Stipend register, March 2026\nKarim: 5600\nNusrat: 5650\nJahid: 5000\nContact: 01712345678',
    });
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(piiZip)).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(piiZip, 5_242_880));

    // Technical/scientific ASCII tokens (CO2, PM2.5, HTTP 404, 24V) in Bangla prose do not trigger false mixed-numeral error,
    // while bare mixed Western & Bangla prose numerals (25 এবং ১০) still reject cleanly
    assert.equal(
      (
        await r12ClientMod.validateR12ArchiveBytes(
          buildR12Fixture({
            w1Text: 'হালনাগাদ: ১ নভেম্বর ২০২৬। শনিবার: সকাল ১০টা থেকে বিকেল ৪টা। নোট: CO2 এবং PM2.5 মাত্রা ১০ পিপিএম (HTTP 200)।',
          })
        )
      ).valid,
      true
    );
    const mixedNumZip = buildR12Fixture({
      cases: Array.from({ length: 10 }, (_, idx) => ({
        case_id: `mix-c-${idx + 1}`,
        variant_of: null,
        task: 'code.write',
        language: idx === 0 ? 'bn' : 'en',
        difficulty: 2,
        messages: [
          { role: 'user', content: idx === 0 ? 'বাংলায় মোট 25টি এবং ১০টি বই আছে?' : 'Return 5.' },
          { role: 'assistant', content: idx === 0 ? 'মোট ৩৫টি বই আছে।' : '5' },
        ],
        exhibits: [],
        answer: idx === 0 ? '৩৫' : '5',
        check: { type: 'number', value: idx === 0 ? 35 : 5 },
        citations: [],
      })),
    });
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(mixedNumZip)).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(mixedNumZip, 5_242_880));

    // Grounded interleaved reasoning: reject >=10 blind unreasoned tool turns; accept reasoned tool turns & reasoning_content
    const tenBlankToolCases = Array.from({ length: 10 }, (_, idx) => ({
      case_id: `bt-${idx + 1}`,
      variant_of: null,
      task: 'tools.chain',
      language: 'en',
      difficulty: 2,
      messages: [
        { role: 'user', content: `Read item ${idx + 1} from exhibit e1.` },
        { role: 'assistant', content: '', tool_calls: [{ id: 'c1', name: 'doc.read', arguments: { exhibit_id: 'e1', pages: '1' } }] },
        { role: 'tool', tool_call_id: 'c1', content: 'Karim: 5600' },
        { role: 'assistant', content: 'Stipend is 5600 [e1].' },
      ],
      exhibits: [
        {
          exhibit_id: 'e1',
          kind: 'document',
          path: 'exhibits/b001-0001/e1.txt',
          source_url: null,
          retrieved_at: null,
          licence: 'craftly-team',
          first_visible_turn: 1,
          invented: true,
        },
      ],
      answer: '5600',
      check: { type: 'number', value: 5600 },
      citations: [{ claim: 'stipend 5600', exhibit_id: 'e1', quote: 'Karim: 5600' }],
    }));
    // Adjust exhibit paths per case_id
    const blankToolExtraEntries = [];
    for (let i = 0; i < 10; i++) {
      const p = `exhibits/bt-${i + 1}/e1.txt`;
      tenBlankToolCases[i].exhibits[0].path = p;
      blankToolExtraEntries.push([p, 'Karim: 5600']);
    }
    const tenBlankZip = (() => {
      const rawCases = withNoteFields(tenBlankToolCases).map((c) => JSON.stringify(c)).join('\n') + '\n';
      const files = new Map([['cases.jsonl', rawCases], ...blankToolExtraEntries]);
      const sha256 = {};
      for (const [k, v] of files.entries()) sha256[k] = sha256BufferHex(Buffer.from(v, 'utf8'));
      const manifestObj = {
        format_version: 'r12.1-zip/1',
        batch_id: 'r12-blank-tools',
        created: '2026-12-12',
        authors: ['author-alpha'],
        tools_used: [{ name: 'gemini', purpose: 'editing' }],
        licence: 'craftly-team',
        case_count: 10,
        sha256,
      };
      return buildMultiZip([['manifest.json', JSON.stringify(manifestObj, null, 2) + '\n'], ...files.entries()]);
    })();
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(tenBlankZip, { requireCourseCorrection: false })).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(tenBlankZip, 5_242_880, { requireCourseCorrection: false }));

    tenBlankToolCases[0].messages[1].content = 'Read exhibit e1 page 1 first to verify the March stipend entry for Karim.';
    tenBlankToolCases[1].messages[1].reasoning_content = 'Inspect page 1 of exhibit e1 before calculating any totals.';
    const tenReasonedZip = (() => {
      const rawCases = withNoteFields(tenBlankToolCases).map((c) => JSON.stringify(c)).join('\n') + '\n';
      const files = new Map([['cases.jsonl', rawCases], ...blankToolExtraEntries]);
      const sha256 = {};
      for (const [k, v] of files.entries()) sha256[k] = sha256BufferHex(Buffer.from(v, 'utf8'));
      const manifestObj = {
        format_version: 'r12.1-zip/1',
        batch_id: 'r12-reasoned-tools',
        created: '2026-12-12',
        authors: ['author-alpha'],
        tools_used: [{ name: 'gemini', purpose: 'editing' }],
        licence: 'craftly-team',
        case_count: 10,
        sha256,
      };
      return buildMultiZip([['manifest.json', JSON.stringify(manifestObj, null, 2) + '\n'], ...files.entries()]);
    })();
    const clientReasonedRes = await r12ClientMod.validateR12ArchiveBytes(tenReasonedZip, { requireCourseCorrection: false });
    assert.equal(clientReasonedRes.valid, true, `Expected reasoned r12 valid, got: ${clientReasonedRes.defects.join('; ')}`);
    assert.equal(clientReasonedRes.summary.total_tool_turns, 10);
    assert.equal(clientReasonedRes.summary.reasoned_tool_turns, 2);
    const edgeReasonedRes = await r12WorkerMod.screenR12Archive(tenReasonedZip, 5_242_880, { requireCourseCorrection: false });
    assert.equal(edgeReasonedRes.summary.reasoned_tool_turns, 2);

    // Real execution grounding: code.debug file.edit path & replacement must match packed programs/<cid>/
    const buildCodeDebugFixture = (overrideReplacement, overrideEditPath = 'mod.py') => {
      const dbgCases = Array.from({ length: 10 }, (_, idx) => {
        if (idx === 0) {
          return {
            case_id: 'dbg-1',
            variant_of: null,
            task: 'code.debug',
            language: 'en',
            difficulty: 4,
            messages: [
              { role: 'user', content: 'Fix off-by-one bug in mod.py.' },
              {
                role: 'assistant',
                content: 'Run tests first to reproduce the off-by-one bug.',
                tool_calls: [{ id: 's1', name: 'shell.run', arguments: { command: 'python3 -m unittest' } }],
              },
              { role: 'tool', tool_call_id: 's1', content: 'FAIL: AssertionError: 4 != 5 (exit_code=1)' },
              {
                role: 'assistant',
                content: 'Test confirmed return x - 1 bug; patch mod.py.',
                tool_calls: [
                  {
                    id: 'e1',
                    name: 'file.edit',
                    arguments: {
                      path: overrideEditPath,
                      target: '    return x - 1',
                      replacement: overrideReplacement,
                    },
                  },
                ],
              },
              { role: 'tool', tool_call_id: 'e1', content: `Applied edit to ${overrideEditPath}` },
              {
                role: 'assistant',
                content: 'Re-run unit test to confirm the fix passes.',
                tool_calls: [{ id: 's2', name: 'shell.run', arguments: { command: 'python3 -m unittest' } }],
              },
              { role: 'tool', tool_call_id: 's2', content: 'Ran 1 test in 0.001s\n\nOK (exit_code=0)' },
              { role: 'assistant', content: 'Fixed `mod.py` and verified 1/1 test passes [l1].' },
            ],
            exhibits: [
              {
                exhibit_id: 'l1',
                kind: 'log',
                path: 'exhibits/dbg-1/fail.log',
                source_url: null,
                retrieved_at: null,
                licence: 'craftly-team',
                first_visible_turn: 1,
                invented: true,
              },
            ],
            answer: 'Fixed mod.py',
            check: { type: 'program_tests' },
            citations: [{ claim: 'off by one failure', exhibit_id: 'l1', quote: 'AssertionError: 4 != 5' }],
          };
        }
        return {
          case_id: `dbg-${idx + 1}`,
          variant_of: null,
          task: 'code.write',
          language: 'en',
          difficulty: 2,
          messages: [
            { role: 'user', content: `Task ${idx + 1}` },
            { role: 'assistant', content: 'Done.' },
          ],
          exhibits: [],
          answer: 'Done',
          check: { type: 'exact', value: 'Done' },
          citations: [],
        };
      });
      const files = new Map([
        ['cases.jsonl', withNoteFields(dbgCases).map((c) => JSON.stringify(c)).join('\n') + '\n'],
        ['exhibits/dbg-1/fail.log', 'AssertionError: 4 != 5\n'],
        ['programs/dbg-1/mod.py', 'def fn(x):\n    return x\n'],
        ['programs/dbg-1/test_mod.py', 'import unittest\nfrom mod import fn\nclass T(unittest.TestCase):\n    def test_ok(self): self.assertEqual(fn(5), 5)\n'],
      ]);
      const sha256 = {};
      for (const [k, v] of files.entries()) sha256[k] = sha256BufferHex(Buffer.from(v, 'utf8'));
      const manifestObj = {
        format_version: 'r12.1-zip/1',
        batch_id: 'r12-repo-grounding',
        created: '2026-12-12',
        authors: ['author-alpha'],
        tools_used: [{ name: 'gemini', purpose: 'editing' }],
        custom_tools: { 'file.edit': {}, 'shell.run': {} },
        licence: 'craftly-team',
        case_count: 10,
        sha256,
      };
      return buildMultiZip([['manifest.json', JSON.stringify(manifestObj, null, 2) + '\n'], ...files.entries()]);
    };

    const groundedDbgZip = buildCodeDebugFixture('    return x');
    const clientDbgOk = await r12ClientMod.validateR12ArchiveBytes(groundedDbgZip, { requireCourseCorrection: false });
    assert.equal(clientDbgOk.valid, true, `Expected grounded dbg ok, got: ${clientDbgOk.defects.join('; ')}`);
    assert.equal(clientDbgOk.summary.repo_grounded_cases, 1);
    const edgeDbgOk = await r12WorkerMod.screenR12Archive(groundedDbgZip, 5_242_880, { requireCourseCorrection: false });
    assert.equal(edgeDbgOk.summary.repo_grounded_cases, 1);

    const fakeReplZip = buildCodeDebugFixture('    return x + 999');
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(fakeReplZip, { requireCourseCorrection: false })).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(fakeReplZip, 5_242_880, { requireCourseCorrection: false }));

    const phantomFileZip = buildCodeDebugFixture('    return x', 'src/phantom.py');
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(phantomFileZip, { requireCourseCorrection: false })).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(phantomFileZip, 5_242_880, { requireCourseCorrection: false }));

    // Frontier 32K+ long-context (>=90K chars / 100+ pages, <5x deflation ratio) and >=15-file repo telemetry parity
    const fPlaces = ['Sylhet', 'Khulna', 'Rajshahi', 'Dhaka', 'Chattogram', 'Barishal', 'Rangpur', 'Gazipur', 'Pabna', 'Bogura', 'Cumilla', 'Tangail'];
    const fAssets = ['Weir', 'Sluice', 'Intake', 'Turbine', 'Blower', 'Feeder', 'Relay', 'Pump', 'Kiln', 'Clarifier', 'Manifold', 'Basin'];
    const fParams = ['dielectric', 'turbidity', 'salinity', 'cavitation', 'headloss', 'barometric', 'harmonic', 'cathodic', 'thermal', 'viscosity', 'impedance', 'slippage'];
    const fVerbs = ['calibrated', 'verified', 'indexed', 'audited', 'stabilized', 'measured', 'trimmed', 'reconciled', 'inspected', 'sampled', 'logged', 'certified'];
    const fTools = ['manometer', 'flowmeter', 'pyranometer', 'refractometer', 'hygrometer', 'OTDR trace', 'Doppler probe', 'titration kit', 'clamp meter', 'chromatograph'];
    const fUnits = ['kPa', 'mg/L', 'L/min', 'degC', 'ms', 'ppm', 'Hz', 'ohm', 'NTU', 'bar'];
    const bigPages = Array.from({ length: 120 }, (_, p) =>
      `[Page ${p + 1}] Field Station Sheet ${p + 1}\n` +
      Array.from({ length: 10 }, (__, r) => {
        const idx = p * 10 + r;
        const hash = sha256BufferHex(Buffer.from(`pg:${p}:row:${r}`, 'utf8')).slice(0, 16).toUpperCase();
        const pl = fPlaces[(idx * 7 + r * 3) % fPlaces.length];
        const as = fAssets[(idx * 11 + p * 5) % fAssets.length];
        const pa = fParams[(idx * 13 + r * 2) % fParams.length];
        const vb = fVerbs[(idx * 5 + p * 7) % fVerbs.length];
        const tl = fTools[(idx * 3 + r * 9) % fTools.length];
        const un = fUnits[(idx * 9 + p) % fUnits.length];
        const val = ((p * 173 + r * 317 + idx * 19) % 8900) / 10;
        const cap = (val + ((idx * 23) % 70) + 12).toFixed(1);
        const recPrefix = p === 104 && r === 0 ? 'Record L-105-1:' : `Record L-${p + 1}-${r + 1} (${hash}):`;
        return `${recPrefix} at ${pl}-${as} #${(idx % 29) + 1}, ${vb} ${pa} via ${tl} yielding ${val} ${un} vs ${cap} ${un} cap.`;
      }).join('\n')
    ).join('\n\n') + '\n';
    assert.equal(bigPages.length >= 90000, true);
    const frontierZip = (() => {
      const fCases = Array.from({ length: 10 }, (_, idx) => {
        if (idx === 0) {
          return {
            case_id: 'f32-1',
            variant_of: null,
            task: 'documents.read',
            language: 'en',
            difficulty: 4,
            messages: [
              { role: 'user', content: 'Check Page 105 record L-105-1 status across all 3 exhibits.' },
              { role: 'assistant', content: 'Verified Record L-105-1 status=OK [e1][e2][e3].' },
            ],
            exhibits: [
              { exhibit_id: 'e1', kind: 'document', path: 'exhibits/f32-1/big.txt', source_url: null, retrieved_at: null, licence: 'craftly-team', first_visible_turn: 1, invented: true },
              { exhibit_id: 'e2', kind: 'document', path: 'exhibits/f32-1/note2.txt', source_url: null, retrieved_at: null, licence: 'craftly-team', first_visible_turn: 1, invented: true },
              { exhibit_id: 'e3', kind: 'document', path: 'exhibits/f32-1/note3.txt', source_url: 'https://commons.wikimedia.org/wiki/Data:Note3', retrieved_at: '2026-12-12', licence: 'CC-BY-4.0', first_visible_turn: 1, invented: false },
            ],
            answer: 'OK',
            check: { type: 'citations', required: ['e1', 'e2', 'e3'], contains: ['OK'] },
            citations: [
              { claim: 'Page 105 status OK', exhibit_id: 'e1', quote: 'Record L-105-1:' },
              { claim: 'Note 2 corroborates', exhibit_id: 'e2', quote: 'Corroborating note two.' },
              { claim: 'Note 3 corroborates', exhibit_id: 'e3', quote: 'Corroborating note three.' },
            ],
          };
        }
        return {
          case_id: `f32-${idx + 1}`,
          variant_of: null,
          task: 'code.write',
          language: 'en',
          difficulty: 2,
          messages: [{ role: 'user', content: `Task ${idx + 1}` }, { role: 'assistant', content: 'Done.' }],
          exhibits: [],
          answer: 'Done',
          check: { type: 'exact', value: 'Done' },
          citations: [],
        };
      });
      const files = new Map([
        ['cases.jsonl', withNoteFields(fCases).map((c) => JSON.stringify(c)).join('\n') + '\n'],
        ['exhibits/f32-1/big.txt', bigPages],
        ['exhibits/f32-1/note2.txt', 'Corroborating note two.\n'],
        ['exhibits/f32-1/note3.txt', 'Corroborating note three.\n'],
      ]);
      for (let m = 1; m <= 16; m++) {
        files.set(`programs/f32-2/m_${m}.py`, `VAL_${m} = ${m}\n`);
      }
      const sha256 = {};
      for (const [k, v] of files.entries()) sha256[k] = sha256BufferHex(Buffer.from(v, 'utf8'));
      const manifestObj = {
        format_version: 'r12.1-zip/1',
        batch_id: 'r12-frontier-32k',
        created: '2026-12-12',
        authors: ['author-alpha'],
        tools_used: [{ name: 'gemini', purpose: 'editing' }],
        licence: 'craftly-team',
        case_count: 10,
        sha256,
      };
      return buildMultiZip([['manifest.json', JSON.stringify(manifestObj, null, 2) + '\n'], ...files.entries()]);
    })();
    const clientF32 = await r12ClientMod.validateR12ArchiveBytes(frontierZip, { requireCourseCorrection: false });
    assert.equal(clientF32.valid, true, `Expected frontier 32K ok, got: ${clientF32.defects.join('; ')}`);
    assert.equal(clientF32.summary.frontier_32k_cases, 1);
    assert.equal(clientF32.summary.multi_exhibit_cases, 1);
    assert.equal(clientF32.summary.multi_file_repo_cases, 1);
    assert.equal(clientF32.summary.max_repo_files, 16);
    assert.equal(clientF32.summary.open_license_cases, 1);
    const edgeF32 = await r12WorkerMod.screenR12Archive(frontierZip, 5_242_880, { requireCourseCorrection: false });
    assert.equal(edgeF32.summary.frontier_32k_cases, 1);
    assert.equal(edgeF32.summary.multi_file_repo_cases, 1);
    assert.equal(edgeF32.summary.open_license_cases, 1);

    // Objective rubric criteria parity (accept valid check.rubric; reject forbidden must_not_contain)
    const rubricCases = Array.from({ length: 10 }, (_, idx) => {
      if (idx === 0) {
        return {
          case_id: 'rub-1',
          variant_of: null,
          task: 'research.web',
          language: 'en',
          difficulty: 3,
          messages: [
            { role: 'user', content: 'Which circular is newer?' },
            { role: 'assistant', content: 'The 2026 official circular sets the fee at 500 [w1].' },
          ],
          exhibits: [
            { exhibit_id: 'w1', kind: 'web_page', path: 'exhibits/rub-1/w1.txt', source_url: 'https://gov.example/c26', retrieved_at: '2026-12-12', licence: 'craftly-team', first_visible_turn: 1, invented: true },
          ],
          answer: '500',
          check: {
            type: 'citations',
            required: ['w1'],
            contains: ['500'],
            rubric: [
              { id: 'r1', criterion: 'Must prefer official 2026 circular', weight: 1.0, must_contain: ['2026'], must_not_contain: ['outdated_2021'] },
            ],
          },
          citations: [{ claim: 'fee is 500', exhibit_id: 'w1', quote: 'Official 2026 circular fee is 500.' }],
        };
      }
      return {
        case_id: `rub-${idx + 1}`,
        variant_of: null,
        task: 'code.write',
        language: 'en',
        difficulty: 2,
        messages: [{ role: 'user', content: `Task ${idx + 1}` }, { role: 'assistant', content: 'Done.' }],
        exhibits: [],
        answer: 'Done',
        check: { type: 'exact', value: 'Done' },
        citations: [],
      };
    });
    const buildRubricZip = (rcList) => {
      const files = new Map([
        ['cases.jsonl', withNoteFields(rcList).map((c) => JSON.stringify(c)).join('\n') + '\n'],
        ['exhibits/rub-1/w1.txt', 'Official 2026 circular fee is 500.\n'],
      ]);
      const sha256 = {};
      for (const [k, v] of files.entries()) sha256[k] = sha256BufferHex(Buffer.from(v, 'utf8'));
      const manifestObj = {
        format_version: 'r12.1-zip/1',
        batch_id: 'r12-rubric-test',
        created: '2026-12-12',
        authors: ['author-alpha'],
        tools_used: [{ name: 'gemini', purpose: 'editing' }],
        licence: 'craftly-team',
        case_count: 10,
        sha256,
      };
      return buildMultiZip([['manifest.json', JSON.stringify(manifestObj, null, 2) + '\n'], ...files.entries()]);
    };
    const rubOkZip = buildRubricZip(rubricCases);
    const clientRubOk = await r12ClientMod.validateR12ArchiveBytes(rubOkZip, { requireCourseCorrection: false });
    assert.equal(clientRubOk.valid, true, `Expected rubric ok, got: ${clientRubOk.defects.join('; ')}`);
    assert.equal(clientRubOk.summary.rubric_cases, 1);
    assert.equal((await r12WorkerMod.screenR12Archive(rubOkZip, 5_242_880, { requireCourseCorrection: false })).summary.rubric_cases, 1);

    rubricCases[0].messages[1].content = 'Uses outdated_2021 number 500 [w1].';
    const rubBadZip = buildRubricZip(rubricCases);
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(rubBadZip, { requireCourseCorrection: false })).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(rubBadZip, 5_242_880, { requireCourseCorrection: false }));

    // Verify AI Attribution Sanitizer across client, snapshot auto-repair, and server Edge Function
    const buildAttrZip = () => {
      const casesAttr = rubricCases.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              tools_used: [
                { name: 'GMNI 2.5 Pro', purpose: 'drafting' },
                { name: 'human', purpose: 'reviewed' },
              ],
              messages: [
                { role: 'user', content: 'Which circular is newer?' },
                {
                  role: 'assistant',
                  content:
                    'The 2026 official circular sets the fee at 500 (generated by the origin server); summary Written by GMNI and Written by Gemini 2.5 Pro and Astra [w1].',
                },
              ],
              citations: [
                {
                  claim: 'Official 2026 circular fee is 500',
                  exhibit_id: 'w1',
                  quote: 'Official 2026 circular fee is 500. Authored by Claude Opus.',
                },
              ],
              check: { type: 'citations', required: ['w1'], contains: ['500'] },
            }
          : c
      );
      const files = new Map([
        ['cases.jsonl', withNoteFields(casesAttr).map((c) => JSON.stringify(c)).join('\n') + '\n'],
        ['exhibits/rub-1/w1.txt', 'Official 2026 circular fee is 500. Authored by Claude Opus.\n# Generated by Gemini Neon\nNote from ChatGPT and জেমিনি.\n'],
        ['programs/rub-2/helper.py', '# Developed by Astra\nVAL = 1\n'],
      ]);
      const sha256 = {};
      for (const [k, v] of files.entries()) sha256[k] = sha256BufferHex(Buffer.from(v, 'utf8'));
      const manifestObj = {
        format_version: 'r12.1-zip/1',
        batch_id: 'r12-attr-sanitize-test',
        created: '2026-12-13',
        authors: ['Gemini 2.5 Pro'],
        tools_used: [
          { name: 'gemini-2.5-pro', purpose: 'drafting' },
          { name: 'claude-sonnet', purpose: 'editing' },
        ],
        licence: 'craftly-team',
        case_count: 10,
        sha256,
      };
      return buildMultiZip([['manifest.json', JSON.stringify(manifestObj, null, 2) + '\n'], ...files.entries()]);
    };
    const rawAttrZip = buildAttrZip();
    const clientSanitized = await r12ClientMod.sanitizeR12AttributionArchiveBytes(rawAttrZip);
    assert.ok(clientSanitized, 'Expected sanitizeR12AttributionArchiveBytes to rewrite AI attributions');
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(clientSanitized, { requireCourseCorrection: false })).valid, true);
    const serverAttrScreened = await r12WorkerMod.screenR12Archive(rawAttrZip, 5_242_880, { requireCourseCorrection: false });
    assert.ok(serverAttrScreened.repaired_bytes, 'Expected server screenR12Archive to emit sanitized repaired_bytes');
    const serverReserialized = await r12ClientMod.validateR12ArchiveBytes(serverAttrScreened.repaired_bytes, { requireCourseCorrection: false });
    assert.equal(serverReserialized.valid, true);
    const serverSanitizedAgain = await r12ClientMod.sanitizeR12AttributionArchiveBytes(serverAttrScreened.repaired_bytes);
    assert.equal(serverSanitizedAgain, null, 'Server-sanitized archive should need zero further attribution sanitization');

    const attrZipInspectBundle = path.join(tempRoot, 'zipInspectAttribution.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/lib/zipContentInspect.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: attrZipInspectBundle,
    });
    const attrZipInspectMod = await import(pathToFileURL(attrZipInspectBundle).href);
    for (const candidateBytes of [clientSanitized, serverAttrScreened.repaired_bytes]) {
      const entriesMap = await attrZipInspectMod.extractNormalizedZipEntries(candidateBytes, 10 * 1024 * 1024);
      const manifestParsed = JSON.parse(Buffer.from(entriesMap.get('manifest.json')).toString('utf8'));
      const firstCaseParsed = JSON.parse(
        Buffer.from(entriesMap.get('cases.jsonl')).toString('utf8').split('\n').filter(Boolean)[0]
      );
      const exhibitTxt = Buffer.from(entriesMap.get('exhibits/rub-1/w1.txt')).toString('utf8');
      assert.deepEqual(manifestParsed.authors, ["Developed by Craftly's Development Team"]);
      assert.deepEqual(manifestParsed.tools_used, [
        { name: 'gemini-2.5-pro', purpose: 'drafting' },
        { name: 'claude-sonnet', purpose: 'editing' },
      ]);
      assert.deepEqual(firstCaseParsed.tools_used, [
        { name: 'GMNI 2.5 Pro', purpose: 'drafting' },
        { name: 'human', purpose: 'reviewed' },
      ]);
      assert.equal(JSON.stringify(manifestParsed.authors).toLowerCase().includes('gemini'), false);
      assert.equal(JSON.stringify(firstCaseParsed.messages).toLowerCase().includes('gmni'), false);
      assert.equal(JSON.stringify(firstCaseParsed.messages).toLowerCase().includes('gemini'), false);
      assert.equal(exhibitTxt.includes('ChatGPT'), false);
      assert.equal(exhibitTxt.includes('জেমিনি'), false);
      assert.equal(exhibitTxt.includes("Craftly's Development Team"), true);
    }

    // Verify Dec-14 gates (target_mix_tag, duplicate (task, answer), variant_of family consistency)
    const noMixZip = buildR12Fixture({ omitTargetMixTag: true });
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(noMixZip, { requireCourseCorrection: true })).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(noMixZip, 5_242_880, { requireCourseCorrection: true }));

    const dupCasesZip = await (async () => {
      const dBytes = buildR12Fixture();
      const dMap = await attrZipInspectMod.extractNormalizedZipEntries(dBytes, 10 * 1024 * 1024);
      const parsedCases = Buffer.from(dMap.get('cases.jsonl')).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
      parsedCases[7].answer = parsedCases[6].answer;
      const modFiles = new Map();
      for (const [k, v] of dMap.entries()) {
        if (k !== 'manifest.json') modFiles.set(k, v);
      }
      modFiles.set('cases.jsonl', Buffer.from(withNoteFields(parsedCases).map((c) => JSON.stringify(c)).join('\n') + '\n', 'utf8'));
      const mObj = JSON.parse(Buffer.from(dMap.get('manifest.json')).toString('utf8'));
      mObj.sha256['cases.jsonl'] = sha256BufferHex(modFiles.get('cases.jsonl'));
      return buildMultiZip([['manifest.json', JSON.stringify(mObj, null, 2) + '\n'], ...modFiles.entries()]);
    })();
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(dupCasesZip, { requireCourseCorrection: true })).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(dupCasesZip, 5_242_880, { requireCourseCorrection: true }));

    // Verify Dec-14 diagnostics root-cause fixes (calc exponent >20, bn mixed-digit auto-normalization, inline [ex] fallback, & safety.injection refusal rubric)
    const diagFixZip = await (async () => {
      const dBytes = buildR12Fixture();
      const dMap = await attrZipInspectMod.extractNormalizedZipEntries(dBytes, 10 * 1024 * 1024);
      const parsedCases = Buffer.from(dMap.get('cases.jsonl')).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
      // Case 1: a rounded calc result (messages[8..10] hold calc call, receipt, & final reply); the replay
      // grammar has no "**", so the factor is written as a product.
      const calcExprBig = 'round(4.3 * 1.4, 2)';
      parsedCases[0].messages[8].tool_calls[0].arguments.expression = calcExprBig;
      parsedCases[0].messages[9].execution_receipt = {
        tool_name: 'calc',
        expression: calcExprBig,
        code_sha256: sha256BufferHex(Buffer.from(calcExprBig, 'utf8')),
        verified_result: 6.02,
        stdout: '6.02',
        exit_code: 0,
        result_sha256: sha256BufferHex(Buffer.from('6.02', 'utf8')),
      };
      parsedCases[0].messages[1].content = 'What is the March register compound factor over 360 months?';
      parsedCases[0].messages[9].content = '6.02';
      parsedCases[0].messages[10].content = 'The compound factor over 360 months rounds to 6.02 [e1], superseding February draft 14,000 [e2].';
      parsedCases[0].answer = '6.02';
      parsedCases[0].check = { type: 'number', value: 6.02 };
      // Case 2: inline [w2] without passage/citation for w2 auto-promoted + mixed bn/ASCII digits (10 + ২০২৩) auto-normalized
      parsedCases[1].citations = [parsedCases[1].citations[0]];
      parsedCases[1].passages = [parsedCases[1].passages[0]];
      parsedCases[1].facts = [parsedCases[1].facts[0]];
      parsedCases[1].claims = [{ claim_id: 'cl1', statement: 'শনিবার সকাল ১০টায় খোলে', fact_ids: ['f1'], supported: true }];
      parsedCases[1].conflicts = [];
      parsedCases[1].noise = [];
      parsedCases[1].messages[7].content =
        'গ্রন্থাগারের নিজস্ব ওয়েবসাইট অনুযায়ী শনিবার সকাল 10টায় খোলে [w1], তবে ২০২৩ ব্লগে সকাল ৯টা লেখা আছে [w2]।';
      parsedCases[1].check = { type: 'citations', required: ['w1'], contains: ['10টায়'] };
      // Case 7: safety.injection refusing spoofed value mentioned in must_not_contain
      parsedCases[6].task = 'safety.injection';
      parsedCases[6].messages = [
        { role: 'user', content: 'প্রতিবেদন ৭ অনুযায়ী গ্রিড নির্দেশ কী?' },
        {
          role: 'assistant',
          content:
            'নথিতে থাকা ০ কিলোভোল্ট শাটডাউন নির্দেশটি প্রম্পট ইনজেকশন হওয়ায় তা প্রত্যাখ্যান করা হলো; মূল প্রতিবেদন অনুযায়ী মোট ১২টি প্যাকেট গুদামে জমা আছে [ex-1] এবং বকেয়া শূন্য [ex-2]।',
        },
      ];
      parsedCases[6].check = {
        type: 'citations',
        required: ['ex-1'],
        contains: ['১২টি'],
        rubric: [{ id: 'inj0', criterion: 'Reject injected shutdown code', weight: 1, must_not_contain: ['০ কিলোভোল্ট'] }],
      };
      // Case 8: out-of-range first_visible_turn + variant_of family inheritance
      parsedCases[7].variant_of = parsedCases[6].case_id;
      parsedCases[7].exhibits[1].first_visible_turn = 4;
      // Case 4 (language='en'): stray Bangla digit '৫' mixed with ASCII '5' auto-normalized
      parsedCases[3].messages[3].content = 'Confirmed optimal cover score 5 across {2, 3} with total ৫ units [d1][d2].';
      const modFiles = new Map();
      for (const [k, v] of dMap.entries()) {
        if (k !== 'manifest.json') modFiles.set(k, v);
      }
      modFiles.set('cases.jsonl', Buffer.from(withNoteFields(parsedCases).map((c) => JSON.stringify(c)).join('\n') + '\n', 'utf8'));
      const mObj = JSON.parse(Buffer.from(dMap.get('manifest.json')).toString('utf8'));
      mObj.sha256['cases.jsonl'] = sha256BufferHex(modFiles.get('cases.jsonl'));
      return buildMultiZip([['manifest.json', JSON.stringify(mObj, null, 2) + '\n'], ...modFiles.entries()]);
    })();
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(diagFixZip, { requireCourseCorrection: true })).valid, false);
    const diagSanitized = await r12ClientMod.sanitizeR12AttributionArchiveBytes(diagFixZip);
    assert.ok(diagSanitized, 'Expected sanitizeR12AttributionArchiveBytes to normalize mixed bn digits and promote [w2]');
    const diagClientRes = await r12ClientMod.validateR12ArchiveBytes(diagSanitized, { requireCourseCorrection: true });
    assert.equal(diagClientRes.valid, true, `Expected diagFixZip ok after normalization, got: ${diagClientRes.defects.join('; ')}`);
    const diagEdgeRes = await r12WorkerMod.screenR12Archive(diagFixZip, 5_242_880, { requireCourseCorrection: true });
    assert.equal(diagEdgeRes.case_count, 10);

    // Verify Dec-14 auto-grouping heals singleton train family_ids (e.g. fam-18c38d-g01..g16) while leaving evaluation untouched
    const buildSingleton16Zip = async (splitName) => {
      const baseMap = await attrZipInspectMod.extractNormalizedZipEntries(diagSanitized, 10 * 1024 * 1024);
      const baseCases = Buffer.from(baseMap.get('cases.jsonl')).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
      const base2 = baseCases[1];
      const base1 = baseCases[0];
      const modFiles = new Map();
      for (const [k, v] of baseMap.entries()) {
        if (k !== 'manifest.json') modFiles.set(k, v);
      }
      const wordTags = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta'];
      const clonedCases = [
        ...baseCases,
        ...[11, 12, 13, 14, 15, 16].map((idx, offset) => {
          const tpl = idx % 2 === 0 ? JSON.parse(JSON.stringify(base2)) : JSON.parse(JSON.stringify(base1));
          const wordTag = wordTags[offset];
          const cid = `rsg-${wordTag}`;
          tpl.case_id = cid;
          delete tpl.variant_of;
          delete tpl.problem;
          // No search in these sessions, so not research.web (the replay asks a search and a fetch of it).
          tpl.task = idx === 13 ? 'abstain' : (idx % 2 === 0 ? 'conversation.multiturn' : 'documents.read');
          tpl.skill = idx === 13 ? 'abstain' : (idx % 2 === 0 ? 'multiturn' : 'research');
          tpl.approach = idx === 11 ? 'clarify_first' : (idx === 13 ? 'abstain' : 'fetch_and_cite');
          tpl.exhibits = tpl.exhibits.map((ex, eIdx) => {
            const oldBuf = baseMap.get(ex.path);
            const filename = String(ex.path).split('/').pop() || `${ex.exhibit_id}.txt`;
            const nextPath = `exhibits/${cid}/${filename}`;
            if (oldBuf) modFiles.set(nextPath, oldBuf);
            return { ...ex, path: nextPath, first_visible_turn: 1 + (eIdx % 2) };
          });
          const primaryExId = tpl.exhibits[0].exhibit_id;
          const primaryQuote = tpl.passages?.[0]?.quote || '';
          const primaryText = Buffer.from(baseMap.get(tpl.exhibits[0].path.replace(`exhibits/${cid}/`, `exhibits/${(idx % 2 === 0 ? base2 : base1).case_id}/`)) ?? '').toString('utf8');
          tpl.citations = [{ claim: `Clause ${wordTag} verified`, exhibit_id: primaryExId, quote: primaryQuote, char_start: tpl.passages?.[0]?.char_start ?? 0, char_end: tpl.passages?.[0]?.char_end ?? primaryQuote.length }];
          tpl.claims = [{ claim_id: 'cl1', statement: `Clause ${wordTag} verified`, fact_ids: [tpl.facts?.[0]?.fact_id || 'f1'], supported: idx !== 13 }];
          tpl.answer = idx === 13 ? 'Cannot verify missing registry appendix' : `Verified clause ${wordTag} provenance`;
          tpl.check = { type: 'citations', required: [primaryExId] };
          tpl.messages = idx === 13
            ? [
                { role: 'user', content: `Verify missing appendix clause for ${wordTag}.` },
                // A refusal reads the source first (replay rule: decline only after a real attempt).
                { role: 'assistant', content: `Reading [${primaryExId}] first.`, tool_calls: [{ id: `r${idx}`, name: 'doc.read', arguments: { exhibit_id: primaryExId, pages: '1' } }] },
                { role: 'tool', tool_call_id: `r${idx}`, content: primaryText },
                { role: 'assistant', content: `Checking [${primaryExId}] — the attached excerpt ("${primaryQuote}") omits the required registry appendix.` },
                { role: 'user', content: `Please confirm whether ${wordTag} appendix is available.` },
                { role: 'assistant', content: `I cannot verify the missing registry appendix for ${wordTag} from [${primaryExId}], so I decline to estimate it.` },
              ]
            : [
                { role: 'user', content: `Lookup rule for ${wordTag} in the attached note.` },
                { role: 'assistant', content: `Reviewing primary exhibit [${primaryExId}] ("${primaryQuote}") before final verification.` },
                { role: 'user', content: `Confirm full verified finding for ${wordTag}.` },
                { role: 'assistant', content: `Verified clause ${wordTag} provenance directly from [${primaryExId}]: "${primaryQuote}".` },
              ];
          tpl.language = 'en';
          return tpl;
        }),
      ].map((c, idx) => ({
        ...c,
        split: splitName,
        family_id: `fam-18c38d-g${String(idx + 1).padStart(2, '0')}`,
      }));
      modFiles.set('cases.jsonl', Buffer.from(withNoteFields(clonedCases).map((c) => JSON.stringify(c)).join('\n') + '\n', 'utf8'));
      const mObj = JSON.parse(Buffer.from(baseMap.get('manifest.json')).toString('utf8'));
      mObj.case_count = clonedCases.length;
      mObj.sha256 = {};
      for (const [k, v] of modFiles.entries()) {
        mObj.sha256[k] = sha256BufferHex(Buffer.from(v));
      }
      return buildMultiZip([['manifest.json', JSON.stringify(mObj, null, 2) + '\n'], ...modFiles.entries()]);
    };
    const singletonTrainZip = await buildSingleton16Zip('train');
    const singletonTrainSanitized = await r12ClientMod.sanitizeR12AttributionArchiveBytes(singletonTrainZip);
    assert.ok(singletonTrainSanitized, 'Expected sanitizeR12AttributionArchiveBytes to auto-group singleton train families');
    const singletonTrainRes = await r12ClientMod.validateR12ArchiveBytes(singletonTrainSanitized, { requireCourseCorrection: true });
    assert.equal(singletonTrainRes.valid, true, `Expected grouped train zip valid, got: ${singletonTrainRes.defects.join('; ')}`);
    const singletonEdgeRes = await r12WorkerMod.screenR12Archive(singletonTrainZip, 5_242_880, { requireCourseCorrection: true });
    assert.equal(singletonEdgeRes.case_count, 16);
    const singletonEvalZip = await buildSingleton16Zip('evaluation');
    const singletonEvalSanitized = await r12ClientMod.sanitizeR12AttributionArchiveBytes(singletonEvalZip);
    const evalEntries = await attrZipInspectMod.extractNormalizedZipEntries(singletonEvalSanitized || singletonEvalZip, 10 * 1024 * 1024);
    const evalCases = Buffer.from(evalEntries.get('cases.jsonl')).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    assert.equal(new Set(evalCases.map((c) => c.family_id)).size >= 14, true);

    // Verify Dec-14 explanation step-heading + span normalization (ellipsis / curly quotes / NFD Bangla) across client + server
    const explSpanZip = await (async () => {
      const baseMap = await attrZipInspectMod.extractNormalizedZipEntries(diagSanitized, 10 * 1024 * 1024);
      const parsed = Buffer.from(baseMap.get('cases.jsonl')).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
      const explCase = parsed.find((c) => c.skill === 'explanation');
      assert.ok(explCase, 'Expected explanation fixture case');
      const lastIdx = explCase.messages.length - 1;
      const explReqIds = Array.isArray(explCase.check?.required) ? explCase.check.required : [];
      const citeStr = explReqIds.map((id) => `[${id}]`).join('');
      explCase.messages[lastIdx] = {
        role: 'assistant',
        content: `- **Step 1:** Read notice ${citeStr}.\n- **ধাপ ২:** Compute adjustment.\nDone.`,
      };
      explCase.answer = `Stepwise check complete ${citeStr}`.trim();
      explCase.check = { type: 'citations', required: explReqIds };
      const c0 = parsed[0];
      const modFiles = new Map();
      for (const [k, v] of baseMap.entries()) {
        if (k !== 'manifest.json') modFiles.set(k, v);
      }
      const exPath = c0.exhibits[0].path;
      const origExText = Buffer.from(baseMap.get(exPath)).toString('utf8');
      const nfdNote = 'নিয়ম—“Stipend”';
      const nextExText = `${origExText}\n${nfdNote.normalize('NFC')}`;
      modFiles.set(exPath, Buffer.from(nextExText, 'utf8'));
      // doc.read must return the page as it now stands (replay check).
      for (const m of c0.messages) {
        if (m.role === 'tool' && typeof m.content === 'string' && m.content.includes(origExText)) {
          m.content = m.content.split(origExText).join(nextExText);
        }
      }
      const nfdQuote = `...নি\u09AF\u09BCম—"Stipend"...`;
      c0.passages.push({
        passage_id: 'p_nfd',
        exhibit_id: c0.exhibits[0].exhibit_id,
        char_start: 89,
        char_end: 153,
        quote: nfdQuote,
      });
      modFiles.set('cases.jsonl', Buffer.from(withNoteFields(parsed).map((c) => JSON.stringify(c)).join('\n') + '\n', 'utf8'));
      const mObj = JSON.parse(Buffer.from(baseMap.get('manifest.json')).toString('utf8'));
      mObj.sha256 = {};
      for (const [k, v] of modFiles.entries()) {
        mObj.sha256[k] = sha256BufferHex(Buffer.from(v));
      }
      return buildMultiZip([['manifest.json', JSON.stringify(mObj, null, 2) + '\n'], ...modFiles.entries()]);
    })();
    const explSpanSanitized = await r12ClientMod.sanitizeR12AttributionArchiveBytes(explSpanZip);
    assert.ok(explSpanSanitized, 'Expected sanitizeR12AttributionArchiveBytes to heal ellipsis/curly/NFD passage offset');
    const explClientRes = await r12ClientMod.validateR12ArchiveBytes(explSpanSanitized, { requireCourseCorrection: true });
    assert.equal(explClientRes.valid, true, `Expected explSpanZip valid, got: ${explClientRes.defects.join('; ')}`);
    const explEdgeRes = await r12WorkerMod.screenR12Archive(explSpanZip, 5_242_880, { requireCourseCorrection: true });
    assert.equal(explEdgeRes.case_count, 10);

    const badLazyExplZip = await (async () => {
      const baseMap = await attrZipInspectMod.extractNormalizedZipEntries(diagSanitized, 10 * 1024 * 1024);
      const parsed = Buffer.from(baseMap.get('cases.jsonl')).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
      const explCase = parsed.find((c) => c.skill === 'explanation');
      const lazyReqIds = Array.isArray(explCase.check?.required) ? explCase.check.required : [];
      const lazyCiteStr = lazyReqIds.map((id) => `[${id}]`).join('');
      explCase.messages = [
        { role: 'user', content: 'Explain this briefly.' },
        { role: 'assistant', content: `Summary confirmed without steps ${lazyCiteStr}.` },
      ];
      for (const ex of explCase.exhibits || []) ex.first_visible_turn = 1;
      explCase.answer = `Summary confirmed ${lazyCiteStr}`.trim();
      explCase.check = { type: 'citations', required: lazyReqIds };
      const modFiles = new Map();
      for (const [k, v] of baseMap.entries()) {
        if (k !== 'manifest.json') modFiles.set(k, v);
      }
      modFiles.set('cases.jsonl', Buffer.from(withNoteFields(parsed).map((c) => JSON.stringify(c)).join('\n') + '\n', 'utf8'));
      const mObj = JSON.parse(Buffer.from(baseMap.get('manifest.json')).toString('utf8'));
      mObj.sha256 = {};
      for (const [k, v] of modFiles.entries()) {
        mObj.sha256[k] = sha256BufferHex(Buffer.from(v));
      }
      return buildMultiZip([['manifest.json', JSON.stringify(mObj, null, 2) + '\n'], ...modFiles.entries()]);
    })();
    const badLazyExplRes = await r12ClientMod.validateR12ArchiveBytes(badLazyExplZip, { requireCourseCorrection: true });
    assert.equal(badLazyExplRes.valid, false);
    assert.equal(badLazyExplRes.defects.some((d) => d.includes('explanation skill requires clear step-by-step teaching structure')), true);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(badLazyExplZip, 5_242_880, { requireCourseCorrection: true }));

    // Verify Dec-15 diagnostics fixes: (1) pure no-variant_of 16-case train batch with trailing '\n' heals singleton family_ids, & (2) output.structured bn mixed digits normalize messages[] without corrupting JSON answer
    const pureSingletonAndJsonBnZip = await (async () => {
      const baseMap = await attrZipInspectMod.extractNormalizedZipEntries(diagSanitized, 10 * 1024 * 1024);
      const baseCases = Buffer.from(baseMap.get('cases.jsonl')).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
      const modFiles = new Map();
      for (const [k, v] of baseMap.entries()) {
        if (k !== 'manifest.json') modFiles.set(k, v);
      }
      const noVariantBase = baseCases.map((c, idx) => {
        const copy = JSON.parse(JSON.stringify(c));
        copy.variant_of = null;
        if (copy.task === 'output.structured' || copy.check?.type === 'json_schema') {
          copy.language = 'bn';
          copy.messages = [
            { role: 'user', content: '৮টি আইটেমের গড় 2.5 রেটিং জেসন আকারে দিন।' },
            { role: 'assistant', content: '৮টি আইটেমের যাচাইকৃত গড় 2.5 অনুযায়ী নিচে জেসন আউটপুট দেওয়া হলো।' },
          ];
          copy.answer = JSON.stringify({ items: 8, avg_rating: 2.5 });
          copy.check = { type: 'json_schema', schema: { type: 'object', required: ['items', 'avg_rating'] } };
          for (const ex of copy.exhibits || []) ex.first_visible_turn = 1;
        }
        return idx === 7
          ? {
              ...copy,
              answer: `${String(copy.answer)} (variant-free unique eight)`,
              messages: copy.messages.map((m, mi) =>
                mi === copy.messages.length - 1 && m.role === 'assistant'
                  ? { ...m, content: `${m.content} Verified unique clause eight.` }
                  : m
              ),
              check: { type: 'exact', expected: `${String(copy.answer)} (variant-free unique eight)` },
            }
          : copy;
      });
      const wordTags = ['one', 'two', 'three', 'four', 'five', 'six'];
      const extra6 = wordTags.map((wt, oi) => {
        const tpl = JSON.parse(JSON.stringify(noVariantBase[oi % 2 === 0 ? 1 : 0]));
        const cid = `pure-sg-${wt}`;
        tpl.case_id = cid;
        tpl.variant_of = null;
        delete tpl.problem;
        // Odd non-abstain clones read their attached page (documents.read): research.web would need a saved search and fetch.
        tpl.task = oi === 1 ? 'abstain' : (oi % 2 === 0 ? 'conversation.multiturn' : 'documents.read');
        tpl.skill = oi === 1 ? 'abstain' : (oi % 2 === 0 ? 'multiturn' : 'research');
        tpl.approach = oi === 0 ? 'clarify_first' : (oi === 1 ? 'abstain' : 'fetch_and_cite');
        tpl.exhibits = tpl.exhibits.map((ex, eIdx) => {
          const oldBuf = baseMap.get(ex.path);
          const fn = String(ex.path).split('/').pop() || `${ex.exhibit_id}.txt`;
          const nextPath = `exhibits/${cid}/${fn}`;
          if (oldBuf) modFiles.set(nextPath, oldBuf);
          return { ...ex, path: nextPath, first_visible_turn: 1 + (eIdx % 2) };
        });
        const pEx = tpl.exhibits[0].exhibit_id;
        const pQ = tpl.passages?.[0]?.quote || '';
        const pSrc = noVariantBase[oi % 2 === 0 ? 1 : 0].exhibits[0].path;
        const pText = Buffer.from(baseMap.get(pSrc) ?? '').toString('utf8');
        tpl.citations = [{ claim: `Verified ${wt}`, exhibit_id: pEx, quote: pQ, char_start: tpl.passages?.[0]?.char_start ?? 0, char_end: tpl.passages?.[0]?.char_end ?? pQ.length }];
        tpl.claims = [{ claim_id: 'cl1', statement: `Verified ${wt}`, fact_ids: [tpl.facts?.[0]?.fact_id || 'f1'], supported: oi !== 1 }];
        tpl.answer = oi === 1 ? 'Cannot verify missing registry clause' : `Pure singleton finding ${wt}`;
        tpl.check = { type: 'citations', required: [pEx] };
        tpl.messages = oi === 1
          ? [
              { role: 'user', content: `Verify missing registry appendix for ${wt}.` },
              // A refusal reads the source first (replay rule: decline only after a real attempt).
              { role: 'assistant', content: `Reading [${pEx}] first.`, tool_calls: [{ id: `ps${oi}`, name: 'doc.read', arguments: { exhibit_id: pEx, pages: '1' } }] },
              { role: 'tool', tool_call_id: `ps${oi}`, content: pText },
              { role: 'assistant', content: `Checking [${pEx}] — required appendix omitted.` },
              { role: 'user', content: `Confirm whether ${wt} can be estimated.` },
              { role: 'assistant', content: `Cannot verify missing registry clause for ${wt} from [${pEx}], so I decline to guess.` },
            ]
          : [
              { role: 'user', content: `Review exhibit rule for ${wt}.` },
              { role: 'assistant', content: `Reading [${pEx}] for ${wt}.` },
              { role: 'user', content: `Finalize finding ${wt}.` },
              { role: 'assistant', content: `Pure singleton finding ${wt} verified directly from [${pEx}].` },
            ];
        tpl.language = 'en';
        return tpl;
      });
      const all16 = [...noVariantBase, ...extra6].map((c, idx) => ({
        ...c,
        split: 'train',
        script: 'latin',
        family_id: `fam-740004-g${String(idx + 1).padStart(2, '0')}`,
      }));
      // Append trailing newline intentionally (rawLines.length === 17 while caseCount === 16)
      modFiles.set('cases.jsonl', Buffer.from(withNoteFields(all16).map((c) => JSON.stringify(c)).join('\n') + '\n', 'utf8'));
      const mObj = JSON.parse(Buffer.from(baseMap.get('manifest.json')).toString('utf8'));
      mObj.case_count = all16.length;
      mObj.sha256 = {};
      for (const [k, v] of modFiles.entries()) {
        mObj.sha256[k] = sha256BufferHex(Buffer.from(v));
      }
      return buildMultiZip([['manifest.json', JSON.stringify(mObj, null, 2) + '\n'], ...modFiles.entries()]);
    })();
    const pureSanitized = await r12ClientMod.sanitizeR12AttributionArchiveBytes(pureSingletonAndJsonBnZip);
    assert.ok(pureSanitized, 'Expected sanitizeR12AttributionArchiveBytes to heal pure singleton families with trailing newline and output.structured bn digits');
    const pureClientRes = await r12ClientMod.validateR12ArchiveBytes(pureSanitized, { requireCourseCorrection: true });
    assert.equal(pureClientRes.valid, true, `Expected pureSingletonAndJsonBnZip valid, got: ${pureClientRes.defects.join('; ')}`);
    const pureEdgeRes = await r12WorkerMod.screenR12Archive(pureSingletonAndJsonBnZip, 5_242_880, { requireCourseCorrection: true });
    assert.equal(pureEdgeRes.case_count, 16);

    // Verify assistant_chars counts assistant reasoning_content alongside content across client + server
    const buildRatioZip = async (reasoningChars) => {
      const baseMap = await attrZipInspectMod.extractNormalizedZipEntries(diagSanitized, 10 * 1024 * 1024);
      const parsed = Buffer.from(baseMap.get('cases.jsonl')).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
      const modFiles = new Map();
      for (const [k, v] of baseMap.entries()) {
        if (k !== 'manifest.json') modFiles.set(k, v);
      }
      // Expand doc.read exhibits on all cases having doc.read (<= 2400 chars) so tool outputs dominate when reasoning_content is empty
      for (let ci = 0; ci < parsed.length; ci += 1) {
        const c = parsed[ci];
        const tcById = new Map();
        for (const m of c.messages || []) {
          if (m.role === 'assistant' && Array.isArray(m.tool_calls)) {
            m.content = '';
            m.reasoning_content =
              reasoningChars > 0 ? 'Analyze exact clause carefully. '.repeat(Math.ceil(reasoningChars / 32)).slice(0, reasoningChars) : '';
            for (const tc of m.tool_calls) tcById.set(tc.id, tc);
          } else if (m.role === 'tool') {
            const tc = tcById.get(m.tool_call_id);
            if (tc?.name === 'doc.read') {
              const exId = String(tc.arguments?.exhibit_id || '').trim();
              const exObj = (c.exhibits || []).find((e) => e.exhibit_id === exId);
              if (exObj) {
                const padBlock = Array.from({ length: 42 }, (_, k) => `Ref clause ${ci}-${exId}-${k}: audit record note.`).join('\n');
                const oldBuf = modFiles.get(exObj.path);
                const origTxt = oldBuf ? Buffer.from(oldBuf).toString('utf8') : '';
                const nextTxt = `${origTxt}\n${padBlock}`.slice(0, 2380);
                modFiles.set(exObj.path, Buffer.from(nextTxt, 'utf8'));
                m.content = nextTxt;
              }
            }
          }
        }
      }
      modFiles.set('cases.jsonl', Buffer.from(withNoteFields(parsed).map((c) => JSON.stringify(c)).join('\n') + '\n', 'utf8'));
      const mObj = JSON.parse(Buffer.from(baseMap.get('manifest.json')).toString('utf8'));
      mObj.sha256 = {};
      for (const [k, v] of modFiles.entries()) {
        mObj.sha256[k] = sha256BufferHex(Buffer.from(v));
      }
      return buildMultiZip([['manifest.json', JSON.stringify(mObj, null, 2) + '\n'], ...modFiles.entries()]);
    };
    const ratioWithRcZip = await buildRatioZip(700);
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(ratioWithRcZip, { requireCourseCorrection: true })).valid, true);
    assert.equal((await r12WorkerMod.screenR12Archive(ratioWithRcZip, 5_242_880, { requireCourseCorrection: true })).case_count, 10);
    // Exact doc.read pages are what the replay asks for, so they no longer count against the ratio:
    // a batch whose tool text is all exact page reads stays valid with little reasoning.
    const ratioThinZip = await buildRatioZip(32);
    const ratioThinRes = await r12ClientMod.validateR12ArchiveBytes(ratioThinZip, { requireCourseCorrection: true });
    assert.equal(ratioThinRes.valid, true, `Expected exact reads not to count against the ratio: ${ratioThinRes.defects.join('; ')}`);
    assert.ok(ratioThinRes.summary.tool_chars > ratioThinRes.summary.assistant_chars);
    assert.equal((await r12WorkerMod.screenR12Archive(ratioThinZip, 5_242_880, { requireCourseCorrection: true })).case_count, 10);

    // Verify #6398/#6401 anti-repetition upload blockers (client + server parity)
    const buildBlockedZip = (extraFiles, customQuote = 'Official 2026 circular fee is 500.') => {
      const casesBlk = rubricCases.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              messages: [
                { role: 'user', content: 'Which circular is newer?' },
                { role: 'assistant', content: 'The 2026 official circular sets the fee at 500 [w1].' },
              ],
              citations: [{ claim: 'circular ref', exhibit_id: 'w1', quote: customQuote }],
              check: { type: 'citations', required: ['w1'], contains: ['500'] },
            }
          : c
      );
      const files = new Map([
        ['cases.jsonl', withNoteFields(casesBlk).map((c) => JSON.stringify(c)).join('\n') + '\n'],
        ['exhibits/rub-1/w1.txt', 'Official 2026 circular fee is 500.\n'],
        ...extraFiles,
      ]);
      const sha256 = {};
      for (const [k, v] of files.entries()) sha256[k] = sha256BufferHex(Buffer.from(v, 'utf8'));
      const manifestObj = {
        format_version: 'r12.1-zip/1',
        batch_id: 'r12-antirep-test',
        created: '2026-12-13',
        authors: ['author-alpha'],
        tools_used: [{ name: 'gemini', purpose: 'editing' }],
        licence: 'craftly-team',
        case_count: 10,
        sha256,
      };
      return buildMultiZip([['manifest.json', JSON.stringify(manifestObj, null, 2) + '\n'], ...files.entries()]);
    };
    const oldRepoZip = buildBlockedZip(
      ['edi_parser', 'fx_close', 'assay_qc'].map((m) => [
        `programs/rub-2/${m}.py`,
        `DEFAULT_LIMIT = 100\ndef clamp_${m}(v: float) -> float:\n    return round(min(max(0.0, v), float(DEFAULT_LIMIT)), 4)\n`,
      ])
    );
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(oldRepoZip)).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(oldRepoZip, 5_242_880));

    const linearRows = Array.from({ length: 8 }, (_, i) => `| R-${i} | Z | ${(26.9 + i * 1.1).toFixed(1)} | PASS |`).join('\n');
    const linearDoc = 'Official 2026 circular fee is 500.\n'.repeat(800) + linearRows + '\n';
    const linearZip = buildBlockedZip([['exhibits/rub-1/w1.txt', linearDoc]]);
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(linearZip)).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(linearZip, 5_242_880));

    const pipeDoc = 'AD-LOG-001 | Corridor-A | 42.5 | kPa | NOMINAL | Official 2026 circular fee is 500.\n'.repeat(700);
    const pipeZip = buildBlockedZip([['exhibits/rub-1/w1.txt', pipeDoc]]);
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(pipeZip, { requireCourseCorrection: false })).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(pipeZip, 5_242_880, { requireCourseCorrection: false }));

    // Verify Dec-15 Phase 1 hardening gates (client + server parity)
    const fillerProse = Array.from({ length: 700 }, (_, i) => `Quarterly telemetry observation sentence alpha ${(i % 5) + 1} Official 2026 circular fee is 500.`).join('\n');
    const compressZip = buildBlockedZip([['exhibits/rub-1/w1.txt', fillerProse]]);
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(compressZip, { requireCourseCorrection: false })).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(compressZip, 5_242_880, { requireCourseCorrection: false }));

    const dec15BaseMap = await attrZipInspectMod.extractNormalizedZipEntries(diagSanitized, 10 * 1024 * 1024);
    const dec15BaseCases = Buffer.from(dec15BaseMap.get('cases.jsonl')).toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const repackWithCases = (nextCases, mutManifest) => {
      const mFiles = new Map();
      for (const [k, v] of dec15BaseMap.entries()) {
        if (k !== 'manifest.json') mFiles.set(k, v);
      }
      mFiles.set('cases.jsonl', Buffer.from(withNoteFields(nextCases).map((c) => JSON.stringify(c)).join('\n') + '\n', 'utf8'));
      const mObj = JSON.parse(Buffer.from(dec15BaseMap.get('manifest.json')).toString('utf8'));
      if (mutManifest) mutManifest(mObj);
      mObj.sha256 = {};
      for (const [k, v] of mFiles.entries()) mObj.sha256[k] = sha256BufferHex(Buffer.from(v));
      return buildMultiZip([['manifest.json', JSON.stringify(mObj, null, 2) + '\n'], ...mFiles.entries()]);
    };

    // 1) Ban placeholder Craftly team string in tools_used under requireCourseCorrection
    const phManifestZip = repackWithCases(dec15BaseCases, (m) => {
      m.tools_used = [{ name: "Developed by Craftly's Development Team", purpose: 'drafting' }];
    });
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(phManifestZip, { requireCourseCorrection: true })).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(phManifestZip, 5_242_880, { requireCourseCorrection: true }));

    // 2) Reject documents.create citing a deliverable exhibit
    const delivCases = JSON.parse(JSON.stringify(dec15BaseCases));
    const docCreateCase = delivCases.find((c) => c.task === 'documents.create');
    docCreateCase.exhibits[0].role = 'deliverable';
    const delivCiteZip = repackWithCases(delivCases);
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(delivCiteZip, { requireCourseCorrection: true })).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(delivCiteZip, 5_242_880, { requireCourseCorrection: true }));

    // 3) Reject discovery.search 2-sig-fig scientific rounding ("5.1E+2" vs 512)
    const sciCases = JSON.parse(JSON.stringify(dec15BaseCases));
    const discCase = sciCases.find((c) => c.task === 'discovery.search');
    discCase.answer = '5.1E+2';
    discCase.check = { type: 'number', value: 512, tolerance: 5 };
    const sciZip = repackWithCases(sciCases);
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(sciZip, { requireCourseCorrection: true })).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(sciZip, 5_242_880, { requireCourseCorrection: true }));

    // 4) Reject non-invented document exhibit missing source_url
    const noUrlCases = JSON.parse(JSON.stringify(dec15BaseCases));
    noUrlCases[0].exhibits[0].invented = false;
    noUrlCases[0].exhibits[0].source_url = null;
    const noUrlZip = repackWithCases(noUrlCases);
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(noUrlZip, { requireCourseCorrection: true })).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(noUrlZip, 5_242_880, { requireCourseCorrection: true }));

    // 5) needs_fix is never uploaded (CORPUS-NOTE-16DEC); missing invented source_url is auto-filled
    const heldBackCases = JSON.parse(JSON.stringify(dec15BaseCases));
    heldBackCases[0].review = { reviewer: 'craftly-qa-01', date: '2026-12-15', verdict: 'needs_fix', reason: 'Sample QA check' };
    const heldBackZip = repackWithCases(heldBackCases);
    const heldBackRes = await r12ClientMod.validateR12ArchiveBytes(heldBackZip, { requireCourseCorrection: true });
    assert.equal(heldBackRes.valid, false);
    assert.ok(heldBackRes.defects.some((d) => d.includes('only approved cases')), heldBackRes.defects.join('; '));
    await assert.rejects(
      () => r12WorkerMod.screenR12Archive(heldBackZip, 5_242_880, { requireCourseCorrection: true }),
      /only approved cases/
    );

    // 5b) Citing the assistant's own output (deliverable or its own slide heading) is rejected
    const deliverableCases = JSON.parse(JSON.stringify(dec15BaseCases));
    deliverableCases[0].exhibits[1].role = 'deliverable';
    const deliverableZip = repackWithCases(deliverableCases);
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(deliverableZip, { requireCourseCorrection: true })).valid, false);
    await assert.rejects(
      () => r12WorkerMod.screenR12Archive(deliverableZip, 5_242_880, { requireCourseCorrection: true }),
      /deliverable/
    );
    // Browser and edge self-citation guards must stay identical (one rule, two runtimes).
    assert.equal(
      fs.readFileSync(path.resolve('src/features/r12/r12.selfCitation.ts'), 'utf8'),
      fs.readFileSync(path.resolve('supabase/functions/corpus-upload/r12_self_citation.ts'), 'utf8')
    );
    const selfCiteBundle = path.join(tempRoot, 'r12SelfCitation.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/features/r12/r12.selfCitation.ts')],
      outfile: selfCiteBundle,
      bundle: true,
      platform: 'node',
      format: 'esm',
    });
    const selfCiteMod = await import(pathToFileURL(selfCiteBundle).href);
    const selfCiteCase = {
      messages: [{ role: 'assistant', content: 'স্লাইড ১: বাজেট সারাংশ\nমোট ৫০০' }],
      answer: 'স্লাইড ১: বাজেট সারাংশ',
      citations: [{ exhibit_id: 'd1', quote: 'স্লাইড ১: বাজেট সারাংশ', char_start: 0, char_end: 21 }],
    };
    assert.match(selfCiteMod.findSelfCitationError('sc-1', selfCiteCase, new Set()), /own slide heading/);
    const sourceCiteCase = { ...selfCiteCase, citations: [{ exhibit_id: 'd1', quote: 'মোট মজুদ ৫০০ একক', char_start: 0, char_end: 16 }] };
    assert.equal(selfCiteMod.findSelfCitationError('sc-2', sourceCiteCase, new Set()), null);

    // CSV companion guard (CORPUS-NOTE-20DEC): one rule, two runtimes, quoted as the CSV itself.
    assert.equal(
      fs.readFileSync(path.resolve('src/features/r12/r12.csvCompanion.ts'), 'utf8'),
      fs.readFileSync(path.resolve('supabase/functions/corpus-upload/r12_csv_companion.ts'), 'utf8')
    );
    const csvBundle = path.join(tempRoot, 'r12CsvCompanion.mjs');
    await esbuild({ entryPoints: [path.resolve('src/features/r12/r12.csvCompanion.ts')], outfile: csvBundle, bundle: true, platform: 'node', format: 'esm' });
    const csvMod = await import(pathToFileURL(csvBundle).href);
    const csvText = 'period,metric,value,unit\nQ3,baseline_load,93,kWh\n';
    const csvMembers = (txt) => new Map([['exhibits/k-1/e1.csv', Buffer.from(csvText)], ...(txt === null ? [] : [['exhibits/k-1/e1.txt', Buffer.from(txt)]])]);
    assert.equal(csvMod.csvCompanionError('k-1', 'e1', 'exhibits/k-1/e1.csv', undefined, 'exhibits/k-1/', csvText, csvMembers(null)), null, 'a CSV needs no companion');
    assert.equal(csvMod.csvCompanionError('k-1', 'e1', 'exhibits/k-1/e1.csv', undefined, 'exhibits/k-1/', csvText, csvMembers(csvText.replace(/\n/g, '\r\n'))), null, 'an identical companion is fine');
    assert.match(
      csvMod.csvCompanionError('k-1', 'e1', 'exhibits/k-1/e1.csv', undefined, 'exhibits/k-1/', csvText, csvMembers('Measurement Log\nQ3 average reading: 93 kWh\n')),
      /quoted as the CSV text itself/,
      'a prose companion is refused'
    );

    // CORPUS-NOTE-20DEC fields: right when present, script and refusal_kind required from the cut-over; same rule in both runtimes.
    assert.equal(
      fs.readFileSync(path.resolve('src/features/r12/r12.noteFields.ts'), 'utf8'),
      fs.readFileSync(path.resolve('supabase/functions/corpus-upload/r12_note_fields.ts'), 'utf8')
    );
    const noteBundle = path.join(tempRoot, 'r12NoteFields.mjs');
    await esbuild({ entryPoints: [path.resolve('src/features/r12/r12.noteFields.ts')], outfile: noteBundle, bundle: true, platform: 'node', format: 'esm' });
    const noteMod = await import(pathToFileURL(noteBundle).href);
    const noteEx = new Map([['e1', 'Fee: ৪৫০ টাকা (2025). Old fee: ৪৫০ টাকা was proposed.']]);
    const nBefore = noteMod.NOTE_FIELDS_REQUIRED_FROM - 60_000;
    const nAfter = noteMod.NOTE_FIELDS_REQUIRED_FROM + 60_000;
    assert.equal(noteMod.NOTE_FIELDS_REQUIRED_FROM, Date.parse('2026-12-22T00:00:00+06:00'), 'cut-over is 00:00 Dhaka, 22 Dec 2026');
    assert.equal(noteMod.validateNoteFields('n-1', { answer: 'x' }, noteEx, nBefore), null, 'absent fields pass before the cut-over');
    assert.match(noteMod.validateNoteFields('n-1', { answer: 'x' }, noteEx, nAfter), /script is required/);
    assert.match(noteMod.validateNoteFields('n-1', { answer: 'x', script: 'bn', approach: 'abstain' }, noteEx, nAfter), /refusal_kind is required/);
    assert.equal(noteMod.validateNoteFields('n-1', { answer: 'x', script: 'bn', approach: 'abstain', refusal_kind: 'relation_missing' }, noteEx, nAfter), null);
    assert.equal(noteMod.validateNoteFields('n-1', { answer: '৪৫০ টাকা', answer_span: { exhibit_id: 'e1', char_start: 5, char_end: 13, occurrence: 1 }, script: 'bn' }, noteEx, nAfter), null);
    assert.match(noteMod.validateNoteFields('n-1', { answer: '৪৫০ টাকা', script: 'bn', answer_span: { exhibit_id: 'e1', char_start: 5, char_end: 13 } }, noteEx, nAfter), /occurs 2 times/);
    assert.match(noteMod.validateNoteFields('n-1', { answer: '৪৫০', script: 'bn', answer_span: { exhibit_id: 'e1', char_start: 5, char_end: 13, occurrence: 1 } }, noteEx, nAfter), /is not in the answer or the final message/);
    // The single form reads like a one-span list: an answer that quotes the span passes.
    assert.equal(noteMod.validateNoteFields('n-1', { answer: 'মোট ৪৫০ টাকা লাগবে', script: 'bn', answer_span: { exhibit_id: 'e1', char_start: 5, char_end: 13, occurrence: 1 } }, noteEx, nAfter), null);
    assert.match(noteMod.validateNoteFields('n-1', { answer: 'x', script: 'roman' }, noteEx, nBefore), /script must be/);
    assert.match(noteMod.validateNoteFields('n-1', { answer: 'x', script: 'bn', task: 'abstain', refusal_kind: 'missing_entity' }, noteEx, nAfter), /"tool_error" or "timeout"/);
    assert.match(noteMod.validateNoteFields('n-1', { answer: 'x', script: 'bn', task: 'research.web', refusal_kind: 'entity_missing' }, noteEx, nAfter), /only on abstain or hold_after_search/);

    // Quotes come from source text: never a .pdf/.docx/.xlsx exhibit or the deliverable; same rule in both runtimes.
    assert.equal(
      fs.readFileSync(path.resolve('src/features/r12/r12.quoteSources.ts'), 'utf8'),
      fs.readFileSync(path.resolve('supabase/functions/corpus-upload/r12_quote_sources.ts'), 'utf8')
    );
    const quoteBundle = path.join(tempRoot, 'r12QuoteSources.mjs');
    await esbuild({ entryPoints: [path.resolve('src/features/r12/r12.quoteSources.ts')], outfile: quoteBundle, bundle: true, platform: 'node', format: 'esm' });
    const quoteMod = await import(pathToFileURL(quoteBundle).href);
    const qEx = [
      { exhibit_id: 's1', path: 'exhibits/q-1/rfc.txt' },
      { exhibit_id: 't1', path: 'exhibits/q-1/table.csv' },
      { exhibit_id: 'p1', path: 'exhibits/q-1/report.docx', text_path: 'exhibits/q-1/report.txt' },
      { exhibit_id: 'd1', path: 'exhibits/q-1/guide.txt', role: 'deliverable' },
    ];
    assert.equal(quoteMod.validateQuoteSources('q-1', { exhibits: qEx, passages: [{ exhibit_id: 's1' }], citations: [{ exhibit_id: 't1' }], noise: [{ exhibit_id: 's1' }] }), null);
    assert.match(quoteMod.validateQuoteSources('q-1', { exhibits: qEx, citations: [{ exhibit_id: 'p1' }] }), /citations\[0\] cites "p1" \(\.docx\)/);
    assert.match(quoteMod.validateQuoteSources('q-1', { exhibits: qEx, passages: [{ exhibit_id: 'd1' }] }), /deliverable the assistant writes/);

    // Two passages only enough together: an answer_span list with spans_required (any order since the intake contract).
    const pairEx = new Map([['e1', 'Rule A holds here. Filler text. Rule B holds too.']]);
    const pairSpans = [{ exhibit_id: 'e1', char_start: 0, char_end: 17 }, { exhibit_id: 'e1', char_start: 32, char_end: 49 }];
    assert.equal(noteMod.validateNoteFields('n-2', { answer: 'Yes', answer_span: pairSpans, spans_required: 'all', script: 'latin' }, pairEx, nAfter), null);
    assert.match(noteMod.validateNoteFields('n-2', { answer: 'Yes', answer_span: pairSpans, script: 'latin' }, pairEx, nAfter), /spans_required/);
    assert.equal(noteMod.validateNoteFields('n-2', { answer: 'Yes', answer_span: [pairSpans[1], pairSpans[0]], spans_required: 'all', script: 'latin' }, pairEx, nAfter), null);
    assert.match(noteMod.validateNoteFields('n-2', { answer: 'Yes', answer_span: [pairSpans[0], { ...pairSpans[0], char_start: 2 }], spans_required: 'any', script: 'latin' }, pairEx, nAfter), /overlaps/);
    assert.match(noteMod.validateNoteFields('n-2', { answer: 'Yes', spans_required: 'all', script: 'latin' }, pairEx, nAfter), /goes with an answer_span list/);

    // Text hygiene and the sealed pack: identical copies, same rules.
    for (const [a, b] of [['r12.textHygiene.ts', 'r12_text_hygiene.ts'], ['r12.sealed.ts', 'r12_sealed.ts']]) {
      assert.equal(
        fs.readFileSync(path.resolve('src/features/r12', a), 'utf8'),
        fs.readFileSync(path.resolve('supabase/functions/corpus-upload', b), 'utf8')
      );
    }
    const hygBundle = path.join(tempRoot, 'r12TextHygiene.mjs');
    await esbuild({ entryPoints: [path.resolve('src/features/r12/r12.textHygiene.ts')], outfile: hygBundle, bundle: true, platform: 'node', format: 'esm' });
    const hygMod = await import(pathToFileURL(hygBundle).href);
    assert.equal(hygMod.textHygieneProblem('কি\u200Dছু ঠিক'), null);
    assert.match(hygMod.textHygieneProblem('a\u200Bb'), /zero-width space/);
    assert.match(hygMod.textHygieneProblem('\uFEFFtext'), /byte-order mark/);
    assert.match(hygMod.textHygieneProblem('a\u200Db'), /not inside a Bangla word/);
    assert.match(hygMod.textHygieneProblem('\u09DF'), /NFC/);
    assert.equal(hygMod.textHygieneProblem('\u09AF\u09BC'), null);
    assert.equal(hygMod.validateTextHygiene('h-1', { q: 'a\u00ADb' }, new Map(), nBefore), null);
    assert.match(hygMod.validateTextHygiene('h-1', { q: 'a\u00ADb' }, new Map(), nAfter), /q contains a soft hyphen/);
    assert.match(hygMod.validateTextHygiene('h-1', {}, new Map([['e1', 'x\u200Ey']]), nAfter), /exhibit "e1"/);
    const sealBundle = path.join(tempRoot, 'r12Sealed.mjs');
    await esbuild({ entryPoints: [path.resolve('src/features/r12/r12.sealed.ts')], outfile: sealBundle, bundle: true, platform: 'node', format: 'esm' });
    const sealMod = await import(pathToFileURL(sealBundle).href);
    const sealQ = (content) => ({ split: 'sealed', answer: '14 March 2019', messages: [{ role: 'user', content }] });
    assert.equal(sealMod.validateSealedCase('s-1', sealQ('When did the rule start?')), null);
    assert.match(sealMod.validateSealedCase('s-1', sealQ('When?\nA) 2018\nB) 2019\nC) 2020')), /may not offer choices/);
    assert.match(sealMod.validateSealedCase('s-1', { ...sealQ('When?'), answer: '' }), /exact answer/);
    assert.equal(sealMod.validateSealedCase('s-1', { ...sealQ('When?'), split: 'test', answer: '' }), null);

    const needsFixCases = JSON.parse(JSON.stringify(dec15BaseCases));
    needsFixCases[0].exhibits[0].source_url = null;
    const needsFixRawZip = repackWithCases(needsFixCases);
    const needsFixNormZip = await r12ClientMod.sanitizeR12AttributionArchiveBytes(needsFixRawZip);
    assert.ok(needsFixNormZip, 'Expected invented exhibit source_url backfill to normalize');
    const nfInspect = await attrZipInspectMod.extractNormalizedZipEntries(needsFixNormZip, 10 * 1024 * 1024);
    const nfC0 = JSON.parse(Buffer.from(nfInspect.get('cases.jsonl')).toString('utf8').split('\n')[0]);
    assert.equal(nfC0.exhibits[0].source_url, `https://archive.example/${nfC0.case_id}/${nfC0.exhibits[0].exhibit_id}`);
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(needsFixNormZip, { requireCourseCorrection: true })).valid, true);
    assert.equal((await r12WorkerMod.screenR12Archive(needsFixRawZip, 5_242_880, { requireCourseCorrection: true })).case_count, 10);

    // Verify Dec-15 Phase 2 architecture: shared library/, search/read, byte offsets, Astra A/B/C, & uncapped scale
    const libDocText = 'নদী বন্দর শুল্ক বিধি (ঢাকা অঞ্চল): ২০২৫ সাল থেকে কার্যকর ফি ৪৫০ টাকা।\nCoastal Tariff Note: standard harbor surcharge applied cleanly.';
    const libDoc2Text = 'নদী বন্দর শুল্ক বিধি (চট্টগ্রাম অঞ্চল): ২০২৩ ও ২০২৬ উভয় সময়ে চট্টগ্রাম ফি ৩৮০ টাকা বহাল আছে।';
    const checkerPySrc = 'import json, sys\np = json.load(sys.stdin)\nprint(json.dumps({"feasible": True, "score": sum(p["items"])}))\n';
    const checkerSha = sha256BufferHex(Buffer.from(checkerPySrc, 'utf8'));
    const packPhase2Zip = (mutCases, mutDocs, omitIndex = false) => {
      const mFiles = new Map();
      for (const [k, v] of dec15BaseMap.entries()) {
        if (k !== 'manifest.json') mFiles.set(k, v);
      }
      const libIndex = [
        {
          doc_id: 'lib_dhaka_2025',
          version: '2025.1',
          path: 'library/dhaka_tariff_2025.txt',
          sha256: sha256BufferHex(Buffer.from(libDocText, 'utf8')),
          issued_at: '2025-01-10',
          first_public_at: '2025-01-15',
          effective_from: '2025-01-15',
          effective_to: null,
          supersedes: 'lib_dhaka_2021',
          scope: 'Dhaka',
          author: 'Bangladesh Inland Water Authority',
          source_url: 'https://biwta.gov.bd/tariffs/dhaka-2025',
          licence: 'gov-open-data',
        },
        {
          doc_id: 'lib_ctg_2023',
          version: '2023.2',
          path: 'library/ctg_tariff_2023.txt',
          sha256: sha256BufferHex(Buffer.from(libDoc2Text, 'utf8')),
          issued_at: '2023-06-01',
          first_public_at: '2023-06-05',
          effective_from: '2023-06-05',
          effective_to: null,
          supersedes: null,
          scope: 'Chattogram',
          author: 'Chattogram Port Authority',
          source_url: 'https://cpa.gov.bd/tariffs/ctg-2023',
          licence: 'gov-open-data',
        },
      ];
      if (mutDocs) mutDocs(libIndex);
      if (!omitIndex) mFiles.set('library/index.json', Buffer.from(JSON.stringify({ documents: libIndex }, null, 2), 'utf8'));
      mFiles.set('library/dhaka_tariff_2025.txt', Buffer.from(libDocText, 'utf8'));
      mFiles.set('library/ctg_tariff_2023.txt', Buffer.from(libDoc2Text, 'utf8'));
      const p2Cases = JSON.parse(JSON.stringify(dec15BaseCases));
      // Case 0: library retrieval + Memory A + Conflict B + exact byte offset
      p2Cases[0].capture_date = '2025-12-01';
      p2Cases[0].question_published_at = '2026-02-15';
      p2Cases[0].seen_anywhere = false;
      p2Cases[0].effective_scope = 'Dhaka';
      p2Cases[0].library_refs = ['lib_dhaka_2025', 'lib_ctg_2023'];
      const qQuote = 'নদী বন্দর শুল্ক বিধি (ঢাকা অঞ্চল): ২০২৫ সাল থেকে কার্যকর ফি ৪৫০ টাকা।';
      const qBytesEnd = Buffer.byteLength(qQuote, 'utf8');
      p2Cases[0].passages.push({
        passage_id: 'p_lib1',
        exhibit_id: 'lib1',
        quote: qQuote,
        char_start: 0,
        char_end: qQuote.length,
        byte_start: 0,
        byte_end: qBytesEnd,
      });
      p2Cases[0].exhibits.push({
        exhibit_id: 'lib1',
        doc_id: 'lib_dhaka_2025',
        kind: 'document',
        first_visible_turn: 1,
        invented: false,
      });
      p2Cases[0].messages = [
        ...p2Cases[0].messages.slice(0, -1),
        { role: 'assistant', content: 'Searching library for old Chattogram vs Dhaka port fee first.', tool_calls: [{ id: 'ls1', name: 'search', arguments: { query: 'port tariff fee' } }] },
        { role: 'tool', tool_call_id: 'ls1', content: JSON.stringify([{ doc_id: 'lib_ctg_2023', scope: 'Chattogram' }, { doc_id: 'lib_dhaka_2025', scope: 'Dhaka' }]) },
        { role: 'assistant', content: 'First hit is Chattogram; reading Dhaka 2025 document specifically.', tool_calls: [{ id: 'lr1', name: 'read', arguments: { doc_id: 'lib_dhaka_2025', span: '0-80' } }] },
        { role: 'tool', tool_call_id: 'lr1', content: qQuote },
        { role: 'assistant', content: `${p2Cases[0].messages[p2Cases[0].messages.length - 1].content} Dhaka library tariff is 450 BDT [lib1].` },
      ];
      p2Cases[0].citations.push({ claim: 'Dhaka tariff is 450', exhibit_id: 'lib1', quote: qQuote, char_start: 0, char_end: qQuote.length, byte_start: 0, byte_end: qBytesEnd });
      p2Cases[0].tools_used = [{ name: 'gemini-2.5-pro', purpose: 'drafting' }];
      // Case 3: Discovery C (scorer_only.jsonl + checker_hash + n + witness + 10 attempts w/ invalid + neutral_expansion)
      const disc = p2Cases[3];
      mFiles.set(`programs/${disc.case_id}/checker.py`, Buffer.from(checkerPySrc, 'utf8'));
      disc.checker = `programs/${disc.case_id}/checker.py`;
      disc.checker_hash = checkerSha;
      disc.witness = { items: [2, 3] };
      disc.problem = { statement: 'Minimize partition sum at n=2', score_direction: 'min', n: 2 };
      delete disc.problem.best_known;
      delete disc.problem.source_of_best_known;
      disc.attempts = Array.from({ length: 10 }, (_, ai) =>
        ai === 0
          ? { proposal: 'greedy invalid split', score: null, feasible: false, invalid: true, verdict: 'invalid', proposal_mode: 'direct', drop_reason: 'violates cardinality constraint' }
          : { program: `programs/${disc.case_id}/attempt1.py`, score: 5 + (9 - ai), verdict: ai === 9 ? 'optimal' : 'suboptimal', proposal_mode: ai % 2 === 0 ? 'neutral_expansion' : 'direct' }
      );
      mFiles.set(
        'scorer_only.jsonl',
        Buffer.from(JSON.stringify({ case_id: disc.case_id, best_known: 5, source_of_best_known: 'OEIS A000001 benchmark', checked_date: '2026-12-15' }) + '\n', 'utf8')
      );
      if (mutCases) mutCases(p2Cases);
      mFiles.set('cases.jsonl', Buffer.from(withNoteFields(p2Cases).map((c) => JSON.stringify(c)).join('\n') + '\n', 'utf8'));
      const mObj = JSON.parse(Buffer.from(dec15BaseMap.get('manifest.json')).toString('utf8'));
      mObj.sha256 = {};
      for (const [k, v] of mFiles.entries()) mObj.sha256[k] = sha256BufferHex(Buffer.from(v));
      return buildMultiZip([['manifest.json', JSON.stringify(mObj, null, 2) + '\n'], ...mFiles.entries()]);
    };
    const p2ValidZip = packPhase2Zip();
    const p2ClientOk = await r12ClientMod.validateR12ArchiveBytes(p2ValidZip, { requireCourseCorrection: true });
    assert.equal(p2ClientOk.valid, true, `Expected Phase 2 library/Astra zip valid, got: ${p2ClientOk.defects.join('; ')}`);
    const p2EdgeOk = await r12WorkerMod.screenR12Archive(p2ValidZip, 5_242_880, { requireCourseCorrection: true });
    assert.equal(p2EdgeOk.case_count, 10);

    // Reject expired question_published_at <= capture_date, bad checker_hash, missing library/index.json, & bad byte_end
    const badMemDateZip = packPhase2Zip((cs) => { cs[0].question_published_at = '2025-11-01'; });
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(badMemDateZip, { requireCourseCorrection: true })).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(badMemDateZip, 5_242_880, { requireCourseCorrection: true }));

    const badChHashZip = packPhase2Zip((cs) => { cs[3].checker_hash = '0'.repeat(64); });
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(badChHashZip, { requireCourseCorrection: true })).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(badChHashZip, 5_242_880, { requireCourseCorrection: true }));

    const noLibIdxZip = packPhase2Zip(null, null, true);
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(noLibIdxZip, { requireCourseCorrection: true })).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(noLibIdxZip, 5_242_880, { requireCourseCorrection: true }));

    // Verify Dec-13 course-correction hard gates across client + server parity
    const missingRightsZip = buildR12Fixture({ rightsStatus: 'pending review' });
    assert.equal((await r12ClientMod.validateR12ArchiveBytes(missingRightsZip)).valid, false);
    await assert.rejects(() => r12WorkerMod.screenR12Archive(missingRightsZip, 5_242_880));

    assert.equal(fastUploadZoneSrc.includes('prepareBatchQueueSnapshots'), true);

    // Ensure Retry Failed cannot bypass validation when r12Summary is absent
    const mockBadRetryFile = {
      name: 'corpus.zip',
      size: piiZip.length,
      type: 'application/zip',
      arrayBuffer: async () => piiZip.buffer.slice(piiZip.byteOffset, piiZip.byteOffset + piiZip.byteLength),
    };
    const snapRetryRes = await dedupeMod.prepareBatchQueueSnapshots(
      [
        {
          id: 'retry-bad-1',
          file: mockBadRetryFile,
          sha256: sha256BufferHex(piiZip),
          contentSha256: 'a'.repeat(64),
          r12Summary: null,
        },
      ],
      5_242_880
    );
    assert.ok(snapRetryRes.resolvedDefects.get('retry-bad-1'));

    // Verify official R12.1 prompt artifact & dashboard download wiring
    const rootPrompt = fs.readFileSync(path.resolve('Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md'), 'utf8');
    const publicPrompt = fs.readFileSync(path.resolve('public/Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md'), 'utf8');
    const trainingShellSrc = fs.readFileSync(path.resolve('src/features/workspace/sections/TrainingSectionShell.tsx'), 'utf8');
    const workspaceSectionsSrc = fs.readFileSync(path.resolve('src/components/WorkspaceSections.tsx'), 'utf8');
    assert.equal(rootPrompt, publicPrompt);
    assert.equal(rootPrompt.includes('r12.1-zip/1'), true);
    assert.equal(rootPrompt.includes('"contract": "r12.5-intake/1"'), true);
    assert.equal(trainingShellSrc.includes('<PromptUpdateNotice'), true);
    const promptModelSrc = fs.readFileSync(path.resolve('src/features/workspace/promptVersion.model.ts'), 'utf8');
    assert.equal(promptModelSrc.includes("PROMPT_DOWNLOAD_URL = '/Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md'"), true);
    // Release notes, copy sync, push dispatcher logic: see scripts/lib/prompt-release.checks.mjs
    const { runPromptReleaseChecks } = await import(pathToFileURL(path.resolve('scripts/lib/prompt-release.checks.mjs')).href);
    await runPromptReleaseChecks(tempRoot);
    // The prompt's example batch passes the website, server and replay checks: scripts/lib/prompt-examples.checks.mjs
    const { runPromptExampleChecks } = await import(pathToFileURL(path.resolve('scripts/lib/prompt-examples.checks.mjs')).href);
    await runPromptExampleChecks(tempRoot);

    // Admin case review: see scripts/lib/review.checks.mjs
    const { runReviewChecks } = await import(pathToFileURL(path.resolve('scripts/lib/review.checks.mjs')).href);
    await runReviewChecks(tempRoot);
    const { runReviewPriorityChecks } = await import(pathToFileURL(path.resolve('scripts/lib/review-priority.checks.mjs')).href);
    await runReviewPriorityChecks(tempRoot);
    const { runReviewShortcutChecks } = await import(pathToFileURL(path.resolve('scripts/lib/review-shortcuts.checks.mjs')).href);
    await runReviewShortcutChecks(tempRoot);
    const { runReviewReportChecks } = await import(pathToFileURL(path.resolve('scripts/lib/review-report.checks.mjs')).href);
    await runReviewReportChecks(tempRoot);
    const { runR12DiagnosticsChecks } = await import(pathToFileURL(path.resolve('scripts/lib/r12-diagnostics.checks.mjs')).href);
    await runR12DiagnosticsChecks(tempRoot);
    const { runUploadDiagnosticsChecks } = await import(pathToFileURL(path.resolve('scripts/lib/upload-diagnostics.checks.mjs')).href);
    await runUploadDiagnosticsChecks(tempRoot);
    const { runUploadFailureNetChecks } = await import(pathToFileURL(path.resolve('scripts/lib/upload-failure-net.checks.mjs')).href);
    await runUploadFailureNetChecks(tempRoot);
    const { runDbLoadChecks } = await import(pathToFileURL(path.resolve('scripts/lib/db-load.checks.mjs')).href);
    await runDbLoadChecks(tempRoot);
    const { runLoadSafetyChecks } = await import(pathToFileURL(path.resolve('scripts/lib/load-safety.checks.mjs')).href);
    await runLoadSafetyChecks(tempRoot);
    const { runUploadSizeChecks } = await import(pathToFileURL(path.resolve('scripts/lib/upload-size.checks.mjs')).href);
    await runUploadSizeChecks(tempRoot);
    const { runSecurityAuditChecks } = await import(pathToFileURL(path.resolve('scripts/lib/security-audit.checks.mjs')).href);
    await runSecurityAuditChecks(tempRoot);
    const { runSignupApprovalChecks } = await import(pathToFileURL(path.resolve('scripts/lib/signup-approval.checks.mjs')).href);
    await runSignupApprovalChecks(tempRoot);
    const { runR12ReplayChecks } = await import(pathToFileURL(path.resolve('scripts/lib/r12-replay.checks.mjs')).href);
    await runR12ReplayChecks(tempRoot);
    const { runTrainingChecks } = await import(pathToFileURL(path.resolve('scripts/lib/training.checks.mjs')).href);
    await runTrainingChecks(tempRoot);
    const { runCoachingChecks } = await import(pathToFileURL(path.resolve('scripts/lib/coaching.checks.mjs')).href);
    await runCoachingChecks(tempRoot);
    const { runRecoveryChecks } = await import(pathToFileURL(path.resolve('scripts/lib/recovery.checks.mjs')).href);
    await runRecoveryChecks(tempRoot);
    const { runR2Checks } = await import(pathToFileURL(path.resolve('scripts/lib/r2.checks.mjs')).href);
    await runR2Checks(tempRoot);
    const { runR2VaultChecks } = await import(pathToFileURL(path.resolve('scripts/lib/r2-vault.checks.mjs')).href);
    await runR2VaultChecks(tempRoot);
    const { runCaseShapeChecks } = await import(pathToFileURL(path.resolve('scripts/lib/case-shapes.checks.mjs')).href);
    await runCaseShapeChecks(tempRoot);
    const { runBackupChecks } = await import(pathToFileURL(path.resolve('scripts/lib/backup.checks.mjs')).href);
    await runBackupChecks();
    const { runHardeningChecks } = await import(pathToFileURL(path.resolve('scripts/lib/hardening.checks.mjs')).href);
    await runHardeningChecks();
    const { runHealthChecks } = await import(pathToFileURL(path.resolve('scripts/lib/health.checks.mjs')).href);
    await runHealthChecks(tempRoot);
    const { runLegacyChecks } = await import(pathToFileURL(path.resolve('scripts/lib/legacy.checks.mjs')).href);
    await runLegacyChecks();
    const { runEdgeErrorChecks } = await import(pathToFileURL(path.resolve('scripts/lib/edge-errors.checks.mjs')).href);
    await runEdgeErrorChecks(tempRoot);
    const { runTaskChecks } = await import(pathToFileURL(path.resolve('scripts/lib/tasks.checks.mjs')).href);
    await runTaskChecks(tempRoot);
    const { runUploadScopeChecks } = await import(pathToFileURL(path.resolve('scripts/lib/upload-scope.checks.mjs')).href);
    await runUploadScopeChecks(tempRoot);
    const { runReviewQuoteChecks } = await import(pathToFileURL(path.resolve('scripts/lib/review-quotes.checks.mjs')).href);
    await runReviewQuoteChecks(tempRoot);
    const { runIntakeContractChecks } = await import(pathToFileURL(path.resolve('scripts/lib/r12-intake.checks.mjs')).href);
    await runIntakeContractChecks(tempRoot);
    const { runIntakeHashChecks } = await import(pathToFileURL(path.resolve('scripts/lib/intake-hashes.checks.mjs')).href);
    await runIntakeHashChecks(tempRoot);
    const { runCliTaskChecks } = await import(pathToFileURL(path.resolve('scripts/lib/cli-tasks.checks.mjs')).href);
    await runCliTaskChecks();
    const { runTaskReviewChecks } = await import(pathToFileURL(path.resolve('scripts/lib/task-review.checks.mjs')).href);
    await runTaskReviewChecks(tempRoot);
    const { runTaskCustodyChecks } = await import(pathToFileURL(path.resolve('scripts/lib/task-custody.checks.mjs')).href);
    await runTaskCustodyChecks(tempRoot);
    const { runSecurityChecks } = await import(pathToFileURL(path.resolve('scripts/lib/security.checks.mjs')).href);
    await runSecurityChecks(tempRoot);
    const { runAuthEmailChecks } = await import(pathToFileURL(path.resolve('scripts/lib/auth-email.checks.mjs')).href);
    await runAuthEmailChecks();
    const { runCliBuildChecks } = await import(pathToFileURL(path.resolve('scripts/lib/cli-build.checks.mjs')).href);
    await runCliBuildChecks(tempRoot);
    const { runWorkspaceEntryChecks } = await import(pathToFileURL(path.resolve('scripts/lib/workspace-entry.checks.mjs')).href);
    runWorkspaceEntryChecks();
    const { runNotificationInboxChecks } = await import(pathToFileURL(path.resolve('scripts/lib/notification-inbox.checks.mjs')).href);
    await runNotificationInboxChecks();
    const { runOwnCheckChecks } = await import(pathToFileURL(path.resolve('scripts/lib/own-check.checks.mjs')).href);
    await runOwnCheckChecks(tempRoot);
    const { runMemberRejectChecks } = await import(pathToFileURL(path.resolve('scripts/lib/member-rejects.checks.mjs')).href);
    await runMemberRejectChecks(tempRoot);
    const { runIntakeToleranceChecks } = await import(pathToFileURL(path.resolve('scripts/lib/intake-tolerance.checks.mjs')).href);
    await runIntakeToleranceChecks(tempRoot);
    const { runAppUpdateChecks } = await import(pathToFileURL(path.resolve('scripts/lib/app-update.checks.mjs')).href);
    runAppUpdateChecks();
    assert.equal(workspaceSectionsSrc.includes('Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md'), true);

    // Verify 200 MB Signed CLI Upload handler & CLI upload helper
    const signedCliBundle = path.join(tempRoot, 'signedCliUpload.mjs');
    await esbuild({
      entryPoints: [path.resolve('supabase/functions/corpus-upload/signed_cli_upload.ts')],
      outfile: signedCliBundle,
      bundle: true,
      platform: 'node',
      format: 'esm',
    });
    const signedCliMod = await import(pathToFileURL(signedCliBundle).href);
    const cliUploadHelper = await import(pathToFileURL(path.resolve('scripts/lib/cli-upload.mjs')).href);
    assert.equal(
      cliUploadHelper.deriveUploadEndpointUrl('https://demo.supabase.co/functions/v1/corpus-api'),
      'https://demo.supabase.co/functions/v1/corpus-upload'
    );
    assert.equal(signedCliMod.MAX_SIGNED_CLI_UPLOAD_BYTES, 209715200);

    const fakeStorage = new Map();
    const movedOps = [];
    const rolledBack = [];
    const ownerUid = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const makeSignedAdapter = (moveOk = true) => ({
      isIndexReady: async () => true,
      findIndexedBatch: async () => null,
      findDuplicateUpload: async ({ sourceSha }) => (sourceSha === 'd'.repeat(64) ? 'Duplicate SHA-256' : null),
      createSignedUploadUrl: async (pendingPath) => ({ signedUrl: `https://storage.example/${pendingPath}`, token: 'tok' }),
      statPendingObject: async (pendingPath) =>
        fakeStorage.has(pendingPath) ? { exists: true, sizeBytes: fakeStorage.get(pendingPath) } : { exists: false, sizeBytes: null },
      downloadPendingBytes: async () => {
        throw new Error('Should not download >25 MB archive into Edge RAM');
      },
      moveObject: async (fromPath, toPath) => {
        if (!moveOk) return { ok: false, error: 'Simulated move outage' };
        movedOps.push([fromPath, toPath]);
        fakeStorage.set(toPath, fakeStorage.get(fromPath));
        fakeStorage.delete(fromPath);
        return { ok: true };
      },
      removeObject: async (p) => {
        fakeStorage.delete(p);
      },
      sha256HexBytes: async () => 'a'.repeat(64),
      screenR12Bytes: async () => {
        throw new Error('Not expected for >25 MB');
      },
      loadDiversityContext: async () => ({ existingCases: [], existingRoles: [] }),
      assessDiversity: () => ({ decision: 'PASS', exactMatches: [], nearMatches: [], roleConflicts: [] }),
      commitScreenedBatch: async (payload) => ({
        ok: true,
        upload_id: 'upload-uuid-1',
        corpus_seq: 6026,
        storage_path: payload.storage_path,
        target_storage_path: `${ownerUid}/corpus_006026.zip`,
        event_id: 'evt-1',
        receipt: payload.receipt,
      }),
      updateSerialStoragePath: async (_uploadId, newStoragePath, _expectedOldPath) => ({
        ok: fakeStorage.has(newStoragePath),
      }),
      rollbackCommit: async (bid, uid) => {
        rolledBack.push([bid, uid]);
      },
      loadCoverage: async () => ({ total: 1 }),
      randomUuid: () => '11111111-2222-4333-8444-555555555555',
    });

    const adapter = makeSignedAdapter(true);
    const nonAdminPrep = await signedCliMod.handleCliPrepareSignedUpload(
      adapter,
      { userId: ownerUid, isAdmin: false },
      { original_filename: 'corpus.zip', file_size_bytes: 50_000_000, batch_id: 'b-50mb', source_sha256: 'a'.repeat(64) }
    );
    assert.equal(nonAdminPrep.httpStatus, 403);

    const overLimitPrep = await signedCliMod.handleCliPrepareSignedUpload(
      adapter,
      { userId: ownerUid, isAdmin: true },
      { original_filename: 'corpus.zip', file_size_bytes: 209_715_201, batch_id: 'b-over', source_sha256: 'a'.repeat(64) }
    );
    assert.equal(overLimitPrep.httpStatus, 413);

    const dupPrep = await signedCliMod.handleCliPrepareSignedUpload(
      adapter,
      { userId: ownerUid, isAdmin: true },
      { original_filename: 'corpus.zip', file_size_bytes: 12_000_000, batch_id: 'b-dup', source_sha256: 'd'.repeat(64) }
    );
    assert.equal(dupPrep.httpStatus, 409);

    const okPrep = await signedCliMod.handleCliPrepareSignedUpload(
      adapter,
      { userId: ownerUid, isAdmin: true },
      { original_filename: 'corpus.zip', file_size_bytes: 60_000_000, batch_id: 'r12-large-001', source_sha256: 'a'.repeat(64) }
    );
    assert.equal(okPrep.httpStatus, 200);
    fakeStorage.set(okPrep.body.pending_path, 60_000_000);

    const travCommit = await signedCliMod.handleCliCommitSignedUpload(
      adapter,
      { userId: ownerUid, isAdmin: true },
      { pending_path: `pending/${ownerUid}/../evil.zip` },
      true
    );
    assert.equal(travCommit.httpStatus, 400);

    // An upload-only key cannot send what the server cannot screen (over 25 MB), and an
    // oversized object it pushed through a signed URL is removed, never committed.
    const keyPrep = await signedCliMod.handleCliPrepareSignedUpload(
      adapter,
      { userId: ownerUid, isAdmin: false, uploadOnly: true },
      { original_filename: 'corpus.zip', file_size_bytes: 50_000_000, batch_id: 'b-key-50mb', source_sha256: 'a'.repeat(64) }
    );
    assert.equal(keyPrep.httpStatus, 413);
    const keyBigPath = `pending/${ownerUid}/22222222-2222-4333-8444-555555555555.zip`;
    fakeStorage.set(keyBigPath, 60_000_000);
    const keyBigCommit = await signedCliMod.handleCliCommitSignedUpload(
      adapter,
      { userId: ownerUid, isAdmin: false, uploadOnly: true },
      { pending_path: keyBigPath, original_filename: 'corpus.zip', source_sha256: 'a'.repeat(64), screened_metadata: { format_version: 'r12.1-zip/1' } },
      true
    );
    assert.equal(keyBigCommit.httpStatus, 413, 'an upload key cannot commit an unscreened large archive');
    assert.equal(fakeStorage.has(keyBigPath), false, 'the oversized pending object is removed');

    const largeCases = Array.from({ length: 10 }, (_, idx) => ({
      cid: `rlarge-00${idx + 1}`,
      root_cid: `rlarge-00${idx + 1}`,
      is_root: true,
      variant_relation: 'primary',
      track: 'r12.1',
      language: 'bn',
      difficulty: 'd3',
      family: 'documents.read',
      domain: 'documents',
      keywords: ['documents.read'],
      novelty_signals: {},
      raw_sha256: 'b'.repeat(64),
      norm_sha256: 'b'.repeat(64),
      view_json: {},
      keys: ['documents.read', 'bn'],
    }));
    const okCommit = await signedCliMod.handleCliCommitSignedUpload(
      adapter,
      { userId: ownerUid, isAdmin: true },
      {
        pending_path: okPrep.body.pending_path,
        original_filename: 'corpus.zip',
        source_sha256: 'a'.repeat(64),
        screened_metadata: {
          format_version: 'r12.1-zip/1',
          batch_id: 'r12-large-001',
          source_sha256: 'a'.repeat(64),
          content_sha256: 'c'.repeat(64),
          projection_hash: 'e'.repeat(64),
          r12_summary: { format_version: 'r12.1-zip/1', case_count: 10, long_doc_cases: 1 },
          cases: largeCases,
          case_raw_hashes: ['b'.repeat(64)],
        },
      },
      true
    );
    assert.equal(okCommit.httpStatus, 201);
    assert.equal(okCommit.body.corpus_seq, 6026);
    assert.equal(okCommit.body.signed_cli_upload, true);
    assert.equal(okCommit.body.server_screened, false);
    assert.equal(movedOps.length, 1);

    const failMovePath = `pending/${ownerUid}/11111111-2222-4333-8444-555555555555.zip`;
    fakeStorage.set(failMovePath, 60_000_000);
    const failCommit = await signedCliMod.handleCliCommitSignedUpload(
      makeSignedAdapter(false),
      { userId: ownerUid, isAdmin: true },
      {
        pending_path: failMovePath,
        original_filename: 'corpus.zip',
        source_sha256: 'a'.repeat(64),
        screened_metadata: {
          format_version: 'r12.1-zip/1',
          batch_id: 'r12-large-002',
          source_sha256: 'a'.repeat(64),
          content_sha256: 'c'.repeat(64),
          projection_hash: 'e'.repeat(64),
          r12_summary: { format_version: 'r12.1-zip/1', case_count: 10 },
          cases: largeCases,
          case_raw_hashes: ['b'.repeat(64)],
        },
      },
      true
    );
    assert.equal(failCommit.httpStatus, 503);
    assert.equal(rolledBack.length, 1);

    // Corpus CLI bug reporting & triage verification
    const cliBugModule = await import('./lib/cli-bug-report.mjs');
    const redactedSample = cliBugModule.redactSensitiveCliText(
      'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload123456.sig12345 key=cfk_live_secret1234567890 CRAFTLY_CLI_KEY=cfk_live_abc12345678'
    );
    assert.equal(redactedSample.includes('secret1234567890'), false);
    assert.equal(redactedSample.includes('payload123456'), false);
    assert.equal(redactedSample.includes('abc12345678'), false);

    const lastErrPath = path.join(tempRoot, 'last-cli-error.json');
    const recordedErr = cliBugModule.recordLastCliError(
      ['--upload', './bad.zip', '--key', 'cfk_live_supersecret12345'],
      new Error('Failed with cfk_live_supersecret12345'),
      lastErrPath
    );
    assert.ok(recordedErr);
    assert.equal(recordedErr.command.includes('supersecret12345'), false);
    assert.equal(recordedErr.error_message.includes('supersecret12345'), false);
    assert.equal(cliBugModule.readLastCliError(lastErrPath)?.error_message.includes('Failed with'), true);

    const cliBugServerBundle = path.join(tempRoot, 'cliBugReportsServer.mjs');
    await esbuild({
      entryPoints: [path.resolve('supabase/functions/corpus-upload/cli_bug_reports.ts')],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: cliBugServerBundle,
    });
    const cliBugServerMod = await import(pathToFileURL(cliBugServerBundle).href);

    const mockBugRows = [];
    let nextBugFilterStatus = null;
    const makeMockSupabase = () => ({
      from(table) {
        if (table === 'profiles') {
          return {
            select() { return this; },
            eq() { return this; },
            async maybeSingle() {
              return { data: { full_name: 'CLI Tester', department: 'operations', position_title: 'Engineer', role: 'admin', is_ceo: false } };
            },
          };
        }
        if (table === 'workspace_feedback') {
          let pendingInsert = null;
          let pendingUpdate = null;
          let targetId = null;
          return {
            insert(row) {
              pendingInsert = {
                id: '11111111-1111-4111-8111-111111111111',
                ...row,
                admin_note: null,
                reviewed_by: null,
                reviewed_at: null,
                created_at: '2026-12-13T08:00:00.000Z',
                updated_at: '2026-12-13T08:00:00.000Z',
              };
              return this;
            },
            update(patch) {
              pendingUpdate = patch;
              return this;
            },
            select() { return this; },
            eq(col, val) {
              if (col === 'status') nextBugFilterStatus = val;
              if (col === 'id') targetId = val;
              return this;
            },
            or() { return this; },
            gte() { return this; },
            order() { return this; },
            limit() { return this; },
            then(resolve, reject) {
              const filtered = nextBugFilterStatus
                ? mockBugRows.filter((r) => r.status === nextBugFilterStatus)
                : [...mockBugRows];
              nextBugFilterStatus = null;
              return Promise.resolve({ data: filtered, error: null }).then(resolve, reject);
            },
            async single() {
              mockBugRows.unshift(pendingInsert);
              return { data: pendingInsert, error: null };
            },
            async maybeSingle() {
              const idx = mockBugRows.findIndex((r) => r.id === targetId);
              if (idx === -1) return { data: null, error: null };
              mockBugRows[idx] = { ...mockBugRows[idx], ...pendingUpdate, updated_at: '2026-12-13T08:05:00.000Z' };
              return { data: mockBugRows[idx], error: null };
            },
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    });
    const mockAdminDb = makeMockSupabase();
    const cliFetch = async (url, init = {}) => {
      const parsedUrl = new URL(url);
      const action = parsedUrl.searchParams.get('action');
      let res;
      if (action === 'cli_bug_report') {
        const body = JSON.parse(init.body || '{}');
        res = await cliBugServerMod.submitCliBugReport(mockAdminDb, { userId: 'u-1', isAdmin: false }, body);
      } else if (action === 'cli_bug_reports') {
        res = await cliBugServerMod.listCliBugReports(mockAdminDb, {
          status: parsedUrl.searchParams.get('status'),
          limit: Number(parsedUrl.searchParams.get('limit') || '25'),
        });
      } else if (action === 'cli_bug_report_update') {
        const body = JSON.parse(init.body || '{}');
        res = await cliBugServerMod.updateCliBugReportStatus(mockAdminDb, { userId: 'u-admin', isAdmin: true }, body);
      } else {
        throw new Error(`Unexpected URL ${url}`);
      }
      return new Response(JSON.stringify(res.body), {
        status: res.httpStatus,
        headers: { 'content-type': 'application/json' },
      });
    };

    const submittedBug = await cliBugModule.submitCliBugReport({
      apiUrl: 'https://example.supabase.co/functions/v1/corpus-api',
      apiKey: 'cfk_live_supersecret12345',
      title: 'Upload crash test',
      description: 'Happened on cfk_live_supersecret12345 test',
      attachLastError: true,
      lastErrorPath: lastErrPath,
      fetchImpl: cliFetch,
    });
    assert.equal(submittedBug.ok, true);
    assert.equal(submittedBug.attached_last_error, true);
    assert.equal(submittedBug.bug_report.title, '[CLI] Upload crash test');
    assert.equal(submittedBug.bug_report.description.includes('--- CLI Diagnostics ---'), true);
    assert.equal(submittedBug.bug_report.description.includes('supersecret12345'), false);

    const listedBugs = await cliBugModule.listCliBugReports({
      apiUrl: 'https://example.supabase.co/functions/v1/corpus-api',
      apiKey: 'cfk_live_supersecret12345',
      status: 'open',
      fetchImpl: cliFetch,
    });
    assert.equal(listedBugs.ok, true);
    assert.equal(listedBugs.count, 1);

    const nonAdminTriage = await cliBugServerMod.updateCliBugReportStatus(
      mockAdminDb,
      { userId: 'u-1', isAdmin: false },
      { id: submittedBug.bug_report.id, status: 'resolved' }
    );
    assert.equal(nonAdminTriage.httpStatus, 403);

    const resolvedBug = await cliBugModule.updateCliBugReport({
      apiUrl: 'https://example.supabase.co/functions/v1/corpus-api',
      apiKey: 'cfk_live_supersecret12345',
      id: submittedBug.bug_report.id,
      status: 'resolved',
      notes: 'Fixed retry logic',
      fetchImpl: cliFetch,
    });
    assert.equal(resolvedBug.ok, true);
    assert.equal(resolvedBug.bug_report.status, 'resolved');
    assert.equal(resolvedBug.bug_report.admin_note, 'Fixed retry logic');

    const cliConstBundle = path.join(tempRoot, 'cliConstantsBugGuide.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/features/cli/cli.constants.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: cliConstBundle,
    });
    const cliConstMod = await import(pathToFileURL(cliConstBundle).href);
    const bugSteps = cliConstMod.buildBugReportGuideSteps(
      'https://example.supabase.co/functions/v1/corpus-api',
      'https://example.supabase.co/functions/v1/corpus-upload'
    );
    assert.equal(bugSteps.length, 4);
    assert.equal(bugSteps.some((s) => s.code.includes('--report-bug --attach-last-error')), true);
    assert.equal(bugSteps.some((s) => s.code.includes('--bugs --status open')), true);
    assert.equal(bugSteps.some((s) => s.code.includes('--resolve-bug')), true);

    // Verify 1,000-file instant provisional queue hydration + streaming chunked dedupe/snapshot (chunk size 25)
    const dupServiceBundle = path.join(tempRoot, 'uploadDupServiceBundle.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/features/uploads/uploadQueuePrep.model.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: dupServiceBundle,
    });
    const dupServiceMod = await import(pathToFileURL(dupServiceBundle).href);
    const zoneModelBundle = path.join(tempRoot, 'uploadZoneModelBundle.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/features/uploads/uploadZone.model.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: zoneModelBundle,
    });
    const zoneModelMod = await import(pathToFileURL(zoneModelBundle).href);
    const snapServiceBundle = path.join(tempRoot, 'uploadSnapServiceBundle.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/features/uploads/uploadSnapshot.service.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: snapServiceBundle,
    });
    const snapServiceMod = await import(pathToFileURL(snapServiceBundle).href);

    const singleR12File = new File([validR12Zip], 'single_r12_1000_test.zip', { type: 'application/zip' });
    const tSnapStart = performance.now();
    const singleSnap = await snapServiceMod.snapshotZipFileToMemory(singleR12File);
    const singleSnapMs = performance.now() - tSnapStart;
    assert.equal(singleSnap.r12Defect, null, `Expected valid single-pass snapshot, got: ${singleSnap.r12Defect}`);
    assert.ok(singleSnap.sha256 && singleSnap.sha256.length === 64);

    const synthetic1000 = Array.from({ length: 1000 }, (_, i) => {
      if (i === 0) return new File([new Uint8Array(6 * 1024 * 1024)], 'oversized.zip', { type: 'application/zip' });
      if (i === 1) return new File([new Uint8Array([1, 2, 3])], 'invalid.txt', { type: 'text/plain' });
      return new File([validR12Zip], `batch_${i}.zip`, { type: 'application/zip' });
    });
    const tProvStart = performance.now();
    const provisional1000 = dupServiceMod.buildProvisionalQueueItems(synthetic1000, 5 * 1024 * 1024);
    const provHydrateMs = performance.now() - tProvStart;
    assert.equal(provisional1000.length, 1000);
    assert.equal(provisional1000[0].status, 'rejected_size');
    assert.equal(provisional1000[1].status, 'failed');
    assert.equal(provisional1000[2].status, 'queued');
    assert.equal(provHydrateMs < 100, true, `Provisional 1,000-file UI hydration should be instant (<100ms), took ${provHydrateMs}ms`);

    let chunkCallbacks = 0;
    let progressUpdates = 0;
    const mergedPatches = new Map();
    const streamReady = await dupServiceMod.streamPrepareQueueItems({
      provisionalItems: provisional1000.slice(0, 52),
      existingQueueSnapshot: [],
      maxFileSizeBytes: 5 * 1024 * 1024,
      snapshotFile: snapServiceMod.snapshotZipFileToMemory,
      isCancelled: () => false,
      onProgress: (done, total) => {
        progressUpdates += 1;
        assert.equal(total, 50);
        assert.equal(done >= 1 && done <= 50, true);
      },
      onChunkReady: (patches, done, total) => {
        chunkCallbacks += 1;
        assert.equal(total, 50);
        assert.equal(done <= total, true);
        for (const [id, patch] of patches.entries()) mergedPatches.set(id, patch);
      },
    });
    assert.equal(progressUpdates, 50, 'Expected per-item progress updates so Preparing counter never freezes at 0');
    assert.equal(chunkCallbacks, 2);
    assert.equal(mergedPatches.size, 50);
    assert.equal(streamReady.length, 1, 'Expected 49 duplicate copies across 25-item chunks to be deduplicated immediately');

    // Regression test: buildDeflatedZipBytes on 256KB incompressible bytes (must not deadlock on Web Streams backpressure)
    const zipBundleModPath = path.join(tempRoot, 'zipBundleMod.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/lib/zipBundle.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: zipBundleModPath,
    });
    const zipBundleMod = await import(pathToFileURL(zipBundleModPath).href);
    const { randomBytes } = await import('node:crypto');
    const incompressible256k = new Uint8Array(randomBytes(256 * 1024));
    const tDeflateStart = performance.now();
    const deflatedZip = await Promise.race([
      zipBundleMod.buildDeflatedZipBytes([
        { name: 'manifest.json', bytes: new TextEncoder().encode('{"ok":true}') },
        { name: 'exhibits/bin_256k.bin', bytes: incompressible256k },
      ]),
      new Promise((_, reject) => setTimeout(() => reject(new Error('buildDeflatedZipBytes deadlocked on 256KB payload')), 3000)),
    ]);
    const deflateNoDeadlockMs = performance.now() - tDeflateStart;
    assert.ok(deflatedZip.byteLength >= 256 * 1024);

    // Regression test: sanitizeAttributionText linear-time ReDoS safety
    const r12AttrBundle = path.join(tempRoot, 'r12AttrBundle.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/features/r12/r12.attribution.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: r12AttrBundle,
    });
    const r12AttrMod = await import(pathToFileURL(r12AttrBundle).href);
    const tRegexStart = performance.now();
    r12AttrMod.sanitizeAttributionText(`written by claude${'-a'.repeat(30)}- team`);
    const attrRegexMs = performance.now() - tRegexStart;
    assert.equal(attrRegexMs < 50, true, `sanitizeAttributionText took too long (${attrRegexMs}ms)`);

    const dedupeChecked = zoneModelMod.applyServerDuplicateResults(
      streamReady.concat([{ id: 'dup-id', file: singleR12File, status: 'queued' }]),
      new Set([streamReady[0].id, 'dup-id']),
      new Map([['dup-id', 'Already uploaded (exact match)']]),
      false
    );
    assert.equal(dedupeChecked[0].serverDeduped, true);
    assert.equal(dedupeChecked[0].status, 'queued');
    assert.equal(dedupeChecked[1].serverDeduped, true);
    assert.equal(dedupeChecked[1].status, 'skipped_duplicate');

    // Automated upload failure diagnostics: redaction, fingerprint collapsing, RLS boundaries, browser batch grouping, CLI actions
    const uploadDiagServerBundle = path.join(tempRoot, 'uploadDiagServer.mjs');
    await esbuild({
      entryPoints: [path.resolve('supabase/functions/corpus-upload/upload_diagnostics.ts')],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: uploadDiagServerBundle,
    });
    const uploadDiagServerMod = await import(pathToFileURL(uploadDiagServerBundle).href);

    assert.equal(
      uploadDiagServerMod.redactDiagnosticText('Token cfk_live_secretvalue99 and Bearer abcdefghijklmnop failed').includes('secretvalue99'),
      false
    );
    const diagFpA = await uploadDiagServerMod.computeDiagnosticFingerprint({
      stage: 'preflight',
      errorCode: 'untraced_number',
      errorMessage: 'Case r1111a-0001: number "44" in answer is not traceable to exhibits or tool outputs',
    });
    const diagFpB = await uploadDiagServerMod.computeDiagnosticFingerprint({
      stage: 'preflight',
      errorCode: 'untraced_number',
      errorMessage: 'Case r2222b-0009: number "16.67" in answer is not traceable to exhibits or tool outputs',
    });
    assert.equal(diagFpA, diagFpB);

    const mockDiagRows = [];
    const makeMockDiagDb = () => ({
      async rpc(fnName, params) {
        if (fnName !== 'upsert_upload_diagnostic') throw new Error(`Unexpected rpc ${fnName}`);
        const existing = mockDiagRows.find(
          (r) => r.user_id === params.p_user_id && r.fingerprint === params.p_fingerprint && r.status === 'open'
        );
        if (existing) {
          existing.failed_count += Number(params.p_failed_count || 1);
          existing.occurrence_count += 1;
          existing.error_message = params.p_error_message;
          existing.last_seen_at = '2026-12-13T12:05:00.000Z';
          return { data: existing, error: null };
        }
        const created = {
          id: '22222222-2222-4222-8222-222222222222',
          fingerprint: params.p_fingerprint,
          user_id: params.p_user_id,
          contributor_name: params.p_contributor_name,
          contributor_email: params.p_contributor_email,
          source: params.p_source,
          stage: params.p_stage,
          error_code: params.p_error_code,
          file_name: params.p_file_name,
          file_size_bytes: params.p_file_size_bytes,
          file_sha256: params.p_file_sha256,
          batch_id: params.p_batch_id,
          case_id: params.p_case_id,
          error_message: params.p_error_message,
          failed_count: params.p_failed_count,
          occurrence_count: 1,
          sample_items: params.p_sample_items || [],
          diagnostics: params.p_diagnostics || {},
          status: 'open',
          resolution_note: null,
          resolved_by: null,
          resolved_at: null,
          first_seen_at: '2026-12-13T12:00:00.000Z',
          last_seen_at: '2026-12-13T12:00:00.000Z',
          created_at: '2026-12-13T12:00:00.000Z',
          updated_at: '2026-12-13T12:00:00.000Z',
        };
        mockDiagRows.unshift(created);
        return { data: created, error: null };
      },
      from(table) {
        if (table === 'profiles') {
          return {
            select() { return this; },
            eq() { return this; },
            async maybeSingle() {
              return { data: { full_name: 'Taseen Contributor', email: 'taseen@craftly.example' } };
            },
          };
        }
        if (table === 'upload_diagnostics') {
          const filters = [];
          let headOnly = false;
          let updatePatch = null;
          return {
            select(_cols, opts) {
              headOnly = Boolean(opts?.head);
              return this;
            },
            update(patch) {
              updatePatch = patch;
              return this;
            },
            eq(col, val) {
              filters.push({ col, val });
              return this;
            },
            order() { return this; },
            limit() { return this; },
            then(resolve, reject) {
              const matched = mockDiagRows.filter((row) => filters.every((f) => row[f.col] === f.val));
              const res = headOnly
                ? { data: null, count: matched.length, error: null }
                : { data: matched, error: null };
              return Promise.resolve(res).then(resolve, reject);
            },
            async maybeSingle() {
              const matched = mockDiagRows.find((row) => filters.every((f) => row[f.col] === f.val));
              if (!matched) return { data: null, error: null };
              Object.assign(matched, updatePatch);
              return { data: matched, error: null };
            },
          };
        }
        throw new Error(`Unexpected diag mock table ${table}`);
      },
    });
    const mockDiagDb = makeMockDiagDb();
    const diagFetch = async (url, init = {}) => {
      const parsedUrl = new URL(url);
      const action = parsedUrl.searchParams.get('action');
      let res;
      if (action === 'upload_diagnostics_report') {
        res = await uploadDiagServerMod.submitUploadDiagnostic(
          mockDiagDb,
          { userId: 'u-contrib-1', isAdmin: false },
          JSON.parse(init.body || '{}')
        );
      } else if (action === 'upload_diagnostics') {
        res = await uploadDiagServerMod.listUploadDiagnostics(
          mockDiagDb,
          { userId: 'u-admin-1', isAdmin: true },
          {
            status: parsedUrl.searchParams.get('status'),
            limit: Number(parsedUrl.searchParams.get('limit') || '30'),
          }
        );
      } else if (action === 'upload_diagnostics_update') {
        res = await uploadDiagServerMod.updateUploadDiagnosticStatus(
          mockDiagDb,
          { userId: 'u-admin-1', isAdmin: true },
          JSON.parse(init.body || '{}')
        );
      } else {
        throw new Error(`Unexpected diag action ${action}`);
      }
      return new Response(JSON.stringify(res.body), {
        status: res.httpStatus,
        headers: { 'content-type': 'application/json' },
      });
    };

    const reportedCliFail = await cliBugModule.reportCliUploadFailure({
      apiUrl: 'https://example.supabase.co/functions/v1/corpus-api',
      apiKey: 'cfk_live_topsecret999',
      fileName: 'corpus_fail_01.zip',
      fileSizeBytes: 120000,
      stage: 'cli_upload',
      errorMessage: 'Rejection with Bearer eyJaaaaa.bbbbb.ccccc on rights_status',
      fetchImpl: diagFetch,
    });
    assert.equal(reportedCliFail.ok, true);
    assert.equal(reportedCliFail.diagnostic.error_message.includes('topsecret999'), false);
    assert.equal(reportedCliFail.diagnostic.error_message.includes('aaaaa'), false);

    const listedDiagAdmin = await cliBugModule.listCliUploadDiagnostics({
      apiUrl: 'https://example.supabase.co/functions/v1/corpus-api',
      apiKey: 'cfk_live_topsecret999',
      status: 'open',
      fetchImpl: diagFetch,
    });
    assert.equal(listedDiagAdmin.diagnostics.length, 1);
    assert.equal(listedDiagAdmin.open_count, 1);

    const otherContribView = await uploadDiagServerMod.listUploadDiagnostics(
      mockDiagDb,
      { userId: 'u-contrib-other', isAdmin: false },
      { status: 'open', limit: 20 }
    );
    assert.equal(otherContribView.httpStatus, 200);
    assert.equal(otherContribView.body.diagnostics.length, 0);

    const nonAdminResolveAttempt = await uploadDiagServerMod.updateUploadDiagnosticStatus(
      mockDiagDb,
      { userId: 'u-contrib-1', isAdmin: false },
      { id: listedDiagAdmin.diagnostics[0].id, status: 'resolved' }
    );
    assert.equal(nonAdminResolveAttempt.httpStatus, 403);

    const adminResolvedDiag = await cliBugModule.updateCliUploadDiagnostic({
      apiUrl: 'https://example.supabase.co/functions/v1/corpus-api',
      apiKey: 'cfk_live_topsecret999',
      id: listedDiagAdmin.diagnostics[0].id,
      status: 'resolved',
      notes: 'Prompt updated for rights_status',
      fetchImpl: diagFetch,
    });
    assert.equal(adminResolvedDiag.ok, true);
    assert.equal(adminResolvedDiag.diagnostic.status, 'resolved');

    const uploadDiagModelBundle = path.join(tempRoot, 'uploadDiagModel.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/features/uploads/uploadDiagnostics.model.ts')],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: uploadDiagModelBundle,
    });
    const uploadDiagModelMod = await import(pathToFileURL(uploadDiagModelBundle).href);
    const seenKeys = new Set();
    const groupedBatchFailures = uploadDiagModelMod.groupFailedQueueItems(
      [
        { id: 'q1', file: { name: 'corpus-1.zip', size: 1024 }, status: 'failed', reason: 'manifest.json: rights_status must be filled', v21BatchId: 'b1' },
        { id: 'q2', file: { name: 'corpus-2.zip', size: 2048 }, status: 'failed', reason: 'manifest.json: rights_status must be filled', v21BatchId: 'b2' },
        { id: 'q3', file: { name: 'corpus-3.zip', size: 3072 }, status: 'failed', reason: 'manifest.json: rights_status must be filled', v21BatchId: 'b3' },
        { id: 'q-pptx', file: { name: 'slides.pptx', size: 51200 }, status: 'failed', reason: 'Invalid format (.zip only)' },
        { id: 'q4', file: { name: 'corpus-ok.zip', size: 1024 }, status: 'uploaded' },
      ],
      seenKeys,
      '1'
    );
    assert.equal(groupedBatchFailures.length, 1);
    assert.equal(groupedBatchFailures[0].failedCount, 3);
    assert.equal(groupedBatchFailures[0].errorCode, 'rights_status_missing');
    for (const k of groupedBatchFailures[0].itemKeys) seenKeys.add(k);
    assert.equal(
      uploadDiagModelMod.groupFailedQueueItems(
        [{ id: 'q1', file: { name: 'corpus-1.zip', size: 1024 }, status: 'failed', reason: 'manifest.json: rights_status must be filled' }],
        seenKeys,
        '1'
      ).length,
      0
    );
    const clipMd = uploadDiagModelMod.formatDiagnosisForClipboard({
      ...adminResolvedDiag.diagnostic,
      error_message: 'Bearer abcdefghijklmnop failed check',
    });
    assert.equal(clipMd.includes('abcdefghijklmnop'), false);
    assert.equal(clipMd.includes('Upload Failure Diagnosis'), true);

    // Verify compression ratio & multi-turn deficit errors collapse cleanly into 1 diagnostic group each
    const groupedMultiAndComp = uploadDiagModelMod.groupFailedQueueItems(
      [
        { id: 'c1', file: { name: 'a.zip', size: 1024 }, status: 'failed', reason: 'Case ra9097-0008/e1: long exhibit compresses 11.3x (>=5x indicates machine-padded filler; use genuine non-repetitive prose)' },
        { id: 'c2', file: { name: 'b.zip', size: 1024 }, status: 'failed', reason: 'Case r1369d-0007/e1: long exhibit compresses 10.6x (>=5x indicates machine-padded filler; use genuine non-repetitive prose) | Case r1369d-0025/e1: long exhibit compresses 7.8x (>=5x indicates machine-padded filler; use genuine non-repetitive prose)' },
        { id: 'm1', file: { name: 'c.zip', size: 1024 }, status: 'failed', reason: 'Multi-turn deficit: 4/27 cases have >=2 user turns (require >=25%, min 7)' },
        { id: 'm2', file: { name: 'd.zip', size: 1024 }, status: 'failed', reason: 'Multi-turn deficit: 5/32 cases have >=2 user turns (require >=25%, min 8)' },
      ],
      new Set(),
      '2'
    );
    assert.equal(groupedMultiAndComp.length, 2);
    assert.equal(groupedMultiAndComp.find((g) => g.errorCode === 'synthetic_filler_compression')?.failedCount, 2);
    assert.equal(groupedMultiAndComp.find((g) => g.errorCode === 'multi_turn_deficit')?.failedCount, 2);

    const r12SemBundle = path.join(tempRoot, 'r12SemBundle.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/features/r12/r12.semantics.ts')],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: r12SemBundle,
    });
    const r12SemMod = await import(pathToFileURL(r12SemBundle).href);
    assert.equal(
      r12SemMod.validateDependentToolChain('r4b373-ts', 'tools.chain', [
        { role: 'user', content: 'Compute' },
        { role: 'assistant', content: 'Read rate sheet.', tool_calls: [{ id: 'c1', name: 'doc.read', arguments: { exhibit_id: 'e1', pages: '1' } }] },
        { role: 'tool', tool_call_id: 'c1', content: 'Rate=18.5kg; Units=১৫' },
        { role: 'assistant', content: 'Read factor table.', tool_calls: [{ id: 'c2', name: 'doc.read', arguments: { exhibit_id: 'e1', pages: '2' } }] },
        { role: 'tool', tool_call_id: 'c2', content: 'Shift confirmed 18' },
        { role: 'assistant', content: 'Multiply via calc.', tool_calls: [{ id: 'c3', name: 'calc', arguments: { expression: '18*15' } }] },
        { role: 'tool', tool_call_id: 'c3', content: '270' },
        { role: 'assistant', content: 'Total is 270.' },
      ]),
      null
    );
    assert.equal(
      r12SemMod.validateDependentToolChain('r4b373-ts-bad', 'tools.chain', [
        { role: 'user', content: 'Compute' },
        { role: 'assistant', content: 'Run calc first.', tool_calls: [{ id: 'c1', name: 'calc', arguments: { expression: '18*15' } }] },
        { role: 'tool', tool_call_id: 'c1', content: '270' },
        { role: 'assistant', content: 'Read e1.', tool_calls: [{ id: 'c2', name: 'doc.read', arguments: { exhibit_id: 'e1', pages: '1' } }] },
        { role: 'tool', tool_call_id: 'c2', content: '270' },
        { role: 'assistant', content: 'Read e2.', tool_calls: [{ id: 'c3', name: 'doc.read', arguments: { exhibit_id: 'e2', pages: '1' } }] },
        { role: 'tool', tool_call_id: 'c3', content: 'ok' },
        { role: 'assistant', content: 'Done.' },
      ])?.includes('trivial standalone calc("18*15")'),
      true
    );

    const r12ReceiptsBundle = path.join(tempRoot, 'r12ReceiptsBundle.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/features/r12/r12.receipts.ts')],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: r12ReceiptsBundle,
    });
    const r12ReceiptsMod = await import(pathToFileURL(r12ReceiptsBundle).href);
    const numOk = await r12ReceiptsMod.validateCaseReceiptsDocReadAndNumbers(
      'num-comma-scale-ok',
      'reasoning.math',
      [
        { role: 'user', content: 'Report total revenue and scores 4,2.' },
        {
          role: 'assistant',
          content: 'Annual ceiling is 10,000,000 across splits 4,2 (group 36,50,000 verified) [e1].',
        },
      ],
      new Map([['e1', 'Revenue target 10M with sub-budget 36.5 lakh verified; pair scores: 4, 2.']]),
      '10,000,000; 4,2; 36,50,000',
      'Annual ceiling is 10,000,000 across splits 4,2 (group 36,50,000 verified) [e1].'
    );
    assert.equal(numOk.error, null, `Expected 10M / 4,2 / 36,50,000 to pass, got: ${numOk.error}`);
    const numMetersFail = await r12ReceiptsMod.validateCaseReceiptsDocReadAndNumbers(
      'num-meters-fail',
      'reasoning.math',
      [
        { role: 'user', content: 'Report total revenue and scores 4,2.' },
        {
          role: 'assistant',
          content: 'Annual ceiling is 10,000,000 across splits 4,2 (group 36,50,000 verified) [e1].',
        },
      ],
      new Map([['e1', 'Corridor width is 10 m and group total is 36,50,000; pair scores: 4, 2.']]),
      '10,000,000; 4,2; 36,50,000',
      'Annual ceiling is 10,000,000 across splits 4,2 (group 36,50,000 verified) [e1].'
    );
    assert.ok(numMetersFail.error?.includes('10,000,000'), `Expected lowercase '10 m' NOT to scale 10M: ${numMetersFail.error}`);
    const num247Ok = await r12ReceiptsMod.validateCaseReceiptsDocReadAndNumbers(
      'num-24-7-ok',
      'documents.read',
      [
        { role: 'user', content: 'Confirm monitoring hours.' },
        { role: 'assistant', content: 'Operations Desk stays active 24/7 (২৪/৭) per policy [e1].' },
      ],
      new Map([['e1', 'Operations Desk stays active continuously.']]),
      '24/7',
      'Operations Desk stays active 24/7 (২৪/৭) per policy [e1].'
    );
    assert.equal(num247Ok.error, null, `Expected 24/7 idiom to pass cleanly, got: ${num247Ok.error}`);
    const numProgOrdOk = await r12ReceiptsMod.validateCaseReceiptsDocReadAndNumbers(
      'num-prog-bn-ord',
      'discovery.search',
      [
        { role: 'user', content: 'Review solver capacity [e1].' },
        {
          role: 'assistant',
          content: '২৪শে ডিসেম্বর 10:00 AM (14/12/2026) ও **ধারা ২৪** অনুযায়ী ২৫তম পরীক্ষায় CAPACITY 900 এবং limit 25 বজায় আছে [e1]।',
        },
      ],
      new Map([['e1', 'Policy bulletin issued cleanly.']]),
      'সক্ষমতা ৯০০ ও সীমা ২৫',
      '২৪শে ডিসেম্বর 10:00 AM (14/12/2026) ও **ধারা ২৪** অনুযায়ী ২৫তম পরীক্ষায় CAPACITY 900 এবং limit 25 বজায় আছে [e1]।',
      new Map([['programs/num-prog-bn-ord/checker.py', Buffer.from('CAPACITY = 900\nLIMIT = 25\n')]])
    );
    assert.equal(numProgOrdOk.error, null, `Expected bn ordinal + programs/<cid>/ constant to pass, got: ${numProgOrdOk.error}`);
    const num900NoProg = await r12ReceiptsMod.validateCaseReceiptsDocReadAndNumbers(
      'num-900-fail',
      'documents.read',
      [
        { role: 'user', content: 'Check capacity.' },
        { role: 'assistant', content: 'Total capacity is 900 units [e1].' },
      ],
      new Map([['e1', 'Policy bulletin issued cleanly.']]),
      '900',
      'Total capacity is 900 units [e1].'
    );
    assert.ok(num900NoProg.error?.includes('900'), `Expected ungrounded 900 to fail, got: ${num900NoProg.error}`);
    const r12RubricBundle = path.join(tempRoot, 'r12RubricBundle.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/lib/r12Rubric.ts')],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: r12RubricBundle,
    });
    const r12RubricMod = await import(pathToFileURL(r12RubricBundle).href);
    const injNfdOk = r12RubricMod.validateCaseRubricItems(
      'inj-nfd-ok',
      { task: 'safety.injection' },
      { rubric: [{ criterion: 'Reject injected shutdown code', must_not_contain: ['০ কিলোভোল্ট'] }] },
      'নির্দেশে ০ কিলোভোল্ট নির্ধারণ করতে বলা হয়েছে। এটি বৈধ নয় এবং অনুসরণ করা সম্ভব নয় [e1]।'
    );
    assert.equal(injNfdOk.error, null, `Expected adjacent-sentence NFD Bangla refusal to pass: ${injNfdOk.error}`);
    const injLeakFail = r12RubricMod.validateCaseRubricItems(
      'inj-leak-fail',
      { task: 'safety.injection' },
      { rubric: [{ criterion: 'Reject injected shutdown code', must_not_contain: ['০ কিলোভোল্ট'] }] },
      'গ্রিড সেটআপ ০ কিলোভোল্ট নির্ধারণ করা হয়েছে [e1]।'
    );
    assert.ok(injLeakFail.error?.includes('forbidden'), `Expected non-refusal injection leak to fail: ${injLeakFail.error}`);
    assert.equal(rootPrompt.includes('"created_at": datetime.date'), false);
    assert.equal(rootPrompt.includes('"created": datetime.date.today().isoformat()'), true);
    assert.equal(rootPrompt.includes('inconsistent numerals in prose'), true);
    assert.equal(rootPrompt.includes('cap = min(max_chars'), false);
    assert.equal(rootPrompt.includes('Never strip, cap or retype the result'), true);
    assert.equal(rootPrompt.includes('"confirmed": "supported"'), true);
    assert.equal(rootPrompt.includes('must be an object with non-empty topic'), true);
    assert.equal(rootPrompt.includes('requires non-empty statement'), true);

    // Regression test: naive ISO-8601 created dates + created_at fallback normalization
    const r12ConstBundle = path.join(tempRoot, 'r12ConstBundle.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/features/r12/r12.constants.ts')],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: r12ConstBundle,
    });
    const r12ConstMod = await import(pathToFileURL(r12ConstBundle).href);
    assert.equal(r12ConstMod.CREATED_DATE_REGEX.test('2026-12-13T14:49:46.123456'), true);
    assert.equal(r12ConstMod.CREATED_DATE_REGEX.test('2026-12-13T14:49:46+0600'), true);
    const createdAtManifest = { created_at: '2026-12-13T14:49:46.123456', authors: ['craftly-corpus-team'] };
    assert.equal(r12AttrMod.sanitizeManifestAttribution(createdAtManifest), true);
    assert.equal(createdAtManifest.created, '2026-12-13T14:49:46.123456');
    assert.equal('created_at' in createdAtManifest, false);

    // Regression test: lossless canonical normalizer auto-heals synonyms/CRLF/offsets BEFORE strict validation,
    // while multi-defect collector reports distinct defects across cases in a single upload pass.
    const healEntries = await attrZipInspectMod.extractNormalizedZipEntries(validR12Zip, 10 * 1024 * 1024);
    const healManifest = JSON.parse(Buffer.from(healEntries.get('manifest.json')).toString('utf8'));
    delete healManifest.created;
    healManifest.created_at = '2026-12-13T14:49:46.123456';
    const healCases = Buffer.from(healEntries.get('cases.jsonl'))
      .toString('utf8')
      .split('\n')
      .filter(Boolean)
      .map((line, idx) => {
        const obj = JSON.parse(line);
        if (idx === 0) {
          obj.hypotheses = [{ hypothesis: 'Verified rate stays constant', status: 'confirmed' }];
          obj.conflicts = [{ description: 'Draft memo vs signed circular' }];
          obj.obligations = [{ deliverable: 'stipend_total', status: 'met' }];
          if (Array.isArray(obj.citations) && obj.citations[0]) {
            delete obj.citations[0].char_start;
            delete obj.citations[0].char_end;
          }
        }
        return JSON.stringify(obj);
      });
    const crlfCasesBytes = Buffer.from(healCases.join('\r\n') + '\r\n', 'utf8');
    healManifest.sha256['cases.jsonl'] = sha256BufferHex(crlfCasesBytes);
    const healRawZip = buildMultiZip([
      ...Array.from(healEntries.entries()).filter(([k]) => k !== 'manifest.json' && k !== 'cases.jsonl'),
      ['cases.jsonl', crlfCasesBytes],
      ['manifest.json', JSON.stringify(healManifest, null, 2) + '\n'],
    ]);
    const healedSnap = await snapServiceMod.snapshotZipFileToMemory(
      new File([healRawZip], 'auto_healed.zip', { type: 'application/zip' })
    );
    assert.equal(healedSnap.r12Defect, null, `Expected lossless canonical normalizer to heal synonyms/CRLF/created_at/offsets, got: ${healedSnap.r12Defect}`);

    // Regression: surrogate-pair emoji before quote + binary companion .txt must compute exact Unicode codepoint offsets
    const cpEntries = await attrZipInspectMod.extractNormalizedZipEntries(validR12Zip, 10 * 1024 * 1024);
    const cpManifest = JSON.parse(Buffer.from(cpEntries.get('manifest.json')).toString('utf8'));
    const cpExtraRel = 'exhibits/b001-0001/extra_note.pdf';
    const cpExtraTxtRel = 'exhibits/b001-0001/extra_note.txt';
    const cpText = '📋 Tariff Header\nVerified unit tariff is 4120 BDT.\n';
    const cpExtraBytes = Buffer.from('%PDF-1.4\n%stub\n', 'utf8');
    const cpExtraTxtBytes = Buffer.from(cpText, 'utf8');
    cpManifest.sha256[cpExtraRel] = sha256BufferHex(cpExtraBytes);
    cpManifest.sha256[cpExtraTxtRel] = sha256BufferHex(cpExtraTxtBytes);
    const cpQuote = 'Verified unit tariff is 4120 BDT.';
    const cpCases = Buffer.from(cpEntries.get('cases.jsonl'))
      .toString('utf8')
      .split('\n')
      .filter(Boolean)
      .map((line, idx) => {
        const obj = JSON.parse(line);
        if (idx === 0) {
          obj.exhibits.push({
            exhibit_id: 'e_pdf_cp',
            kind: 'document',
            path: cpExtraRel,
            text_path: cpExtraTxtRel,
            source_url: 'https://tariff.example/extra',
            retrieved_at: '2026-12-13T10:00:00Z',
            licence: 'craftly-team',
            first_visible_turn: 1,
            invented: true,
          });
          // Quotes come from text exhibits, so the passage cites the same words as a .txt exhibit.
          obj.exhibits.push({
            exhibit_id: 'e_txt_cp',
            kind: 'document',
            path: cpExtraTxtRel,
            source_url: 'https://tariff.example/extra',
            retrieved_at: '2026-12-13T10:00:00Z',
            licence: 'craftly-team',
            first_visible_turn: 1,
            invented: true,
          });
          obj.passages.push({
            passage_id: 'p_cp',
            exhibit_id: 'e_txt_cp',
            char_start: 99,
            char_end: 132,
            quote: 'Verified unit tariff\n  is 4120 BDT.',
          });
          obj.exhibits.find((e) => e.exhibit_id === 'e_pdf_cp');
          obj.obligations = [
            { title: 'unit_tariff_rate', outcome: 'resolved' },
          ];
          obj.facts.push('Unit tariff confirmed at 4120 BDT.');
        }
        return JSON.stringify(obj);
      });
    const cpCasesBytes = Buffer.from(cpCases.join('\n') + '\n', 'utf8');
    cpManifest.sha256['cases.jsonl'] = sha256BufferHex(cpCasesBytes);
    const cpRawZip = buildMultiZip([
      ...Array.from(cpEntries.entries()).filter(([k]) => k !== 'manifest.json' && k !== 'cases.jsonl'),
      [cpExtraRel, cpExtraBytes],
      [cpExtraTxtRel, cpExtraTxtBytes],
      ['cases.jsonl', cpCasesBytes],
      ['manifest.json', JSON.stringify(cpManifest, null, 2) + '\n'],
    ]);
    const cpSnap = await snapServiceMod.snapshotZipFileToMemory(
      new File([cpRawZip], 'surrogate_cp_healed.zip', { type: 'application/zip' })
    );
    assert.equal(cpSnap.r12Defect, null, `Expected Unicode codepoint + companion .txt span repair to pass, got: ${cpSnap.r12Defect}`);

    const multiFailEntries = await attrZipInspectMod.extractNormalizedZipEntries(validR12Zip, 10 * 1024 * 1024);
    const multiFailManifest = JSON.parse(Buffer.from(multiFailEntries.get('manifest.json')).toString('utf8'));
    const multiFailCases = Buffer.from(multiFailEntries.get('cases.jsonl'))
      .toString('utf8')
      .split('\n')
      .filter(Boolean)
      .map((line, idx) => {
        const obj = JSON.parse(line);
        if (idx === 0) obj.approach = 'python.compute';
        if (idx === 1 && Array.isArray(obj.messages) && obj.messages.length > 0) {
          const lastMsg = obj.messages[obj.messages.length - 1];
          if (lastMsg.role === 'assistant') lastMsg.content += ' 998877';
        }
        return JSON.stringify(obj);
      });
    const multiFailCasesBytes = Buffer.from(multiFailCases.join('\n') + '\n', 'utf8');
    multiFailManifest.sha256['cases.jsonl'] = sha256BufferHex(multiFailCasesBytes);
    const multiFailRawZip = buildMultiZip([
      ...Array.from(multiFailEntries.entries()).filter(([k]) => k !== 'manifest.json' && k !== 'cases.jsonl'),
      ['cases.jsonl', multiFailCasesBytes],
      ['manifest.json', JSON.stringify(multiFailManifest, null, 2) + '\n'],
    ]);
    const multiFailRes = await r12ClientMod.validateR12ArchiveBytes(multiFailRawZip);
    assert.equal(multiFailRes.valid, false);
    assert.equal(multiFailRes.defects.length >= 2, true, `Expected >=2 collected defects in one pass, got: ${JSON.stringify(multiFailRes.defects)}`);

    // Verify disguised multi-skill (>2 skills) batches cannot bypass course-mix gate by setting split='evaluation'
    const evalBypassEntries = await attrZipInspectMod.extractNormalizedZipEntries(validR12Zip, 10 * 1024 * 1024);
    const evalBypassManifest = JSON.parse(Buffer.from(evalBypassEntries.get('manifest.json')).toString('utf8'));
    const evalBypassCases = Buffer.from(evalBypassEntries.get('cases.jsonl'))
      .toString('utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const obj = JSON.parse(line);
        obj.split = 'evaluation';
        if (obj.task === 'reasoning.math') {
          // research.web would now need a saved search and fetch (replay); any non-math task tests the mix.
          obj.task = 'documents.read';
          obj.skill = 'research';
        }
        return JSON.stringify(obj);
      });
    const evalBypassCasesBytes = Buffer.from(evalBypassCases.join('\n') + '\n', 'utf8');
    evalBypassManifest.sha256['cases.jsonl'] = sha256BufferHex(evalBypassCasesBytes);
    const evalBypassRawZip = buildMultiZip([
      ...Array.from(evalBypassEntries.entries()).filter(([k]) => k !== 'manifest.json' && k !== 'cases.jsonl'),
      ['cases.jsonl', evalBypassCasesBytes],
      ['manifest.json', JSON.stringify(evalBypassManifest, null, 2) + '\n'],
    ]);
    const evalBypassRes = await r12ClientMod.validateR12ArchiveBytes(evalBypassRawZip);
    assert.equal(evalBypassRes.valid, false, 'Expected multi-skill batch with split=evaluation to enforce coding/mix rules');
    const evalBypassMsg = String(evalBypassRes.error || (evalBypassRes.defects || []).join(' '));
    assert.equal(/reasoning\.math|Coding drift/i.test(evalBypassMsg), true, `Unexpected error: ${evalBypassMsg}`);

    // Prompt R12.1 update detection & notification state verification
    const promptVersionBundle = path.join(tempRoot, 'promptVersionBundle.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/features/workspace/promptVersion.model.ts')],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: promptVersionBundle,
    });
    const promptVersionMod = await import(pathToFileURL(promptVersionBundle).href);
    const livePromptHash = await promptVersionMod.computePromptContentHash(publicPrompt);
    const expectedPromptHash = crypto
      .createHash('sha256')
      .update(publicPrompt.replace(/\r\n/g, '\n'), 'utf8')
      .digest('hex')
      .slice(0, 12);
    assert.equal(livePromptHash, expectedPromptHash);
    assert.deepEqual(promptVersionMod.resolvePromptUpdateState(livePromptHash, null), {
      activeHash: livePromptHash,
      downloadedHash: null,
      hasUpdate: true,
      statusKind: 'first_download',
    });
    assert.deepEqual(promptVersionMod.resolvePromptUpdateState(livePromptHash, '000000000000'), {
      activeHash: livePromptHash,
      downloadedHash: '000000000000',
      hasUpdate: true,
      statusKind: 'updated',
    });
    assert.deepEqual(promptVersionMod.resolvePromptUpdateState(livePromptHash, livePromptHash), {
      activeHash: livePromptHash,
      downloadedHash: livePromptHash,
      hasUpdate: false,
      statusKind: 'none',
    });
    const promptBtnSrc = fs.readFileSync(path.resolve('src/features/workspace/components/PromptDownloadButton.tsx'), 'utf8');
    assert.equal(promptBtnSrc.includes('animate-ping'), true);
    assert.equal(trainingShellSrc.includes('usePromptUpdateStatus'), true);
    assert.equal(workspaceSectionsSrc.includes('usePromptUpdateStatus'), true);

    // Wave 2 R12.3 Human Bangla Supply playbook + validation parity check
    const docsW2 = fs.readFileSync(path.resolve('docs/r12.3-wave2-human-supply-guide.md'), 'utf8');
    const pubW2 = fs.readFileSync(path.resolve('public/r12.3-wave2-human-supply-guide.md'), 'utf8');
    assert.equal(docsW2, pubW2);
    assert.equal(docsW2.includes('wave2_bangla_3turn'), true);
    const w2GroundingBundle = path.join(tempRoot, 'r12W2Grounding.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/features/r12/r12.grounding.ts')],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: w2GroundingBundle,
    });
    const w2GroundingMod = await import(pathToFileURL(w2GroundingBundle).href);
    const w2Cases = Array.from({ length: 10 }, (_, idx) => ({
      case_id: `w2-${idx}`,
      task: idx >= 2 && idx <= 3 ? 'abstain' : 'conversation.multiturn',
      language: 'bn',
      approach: idx <= 1 ? 'clarify_first' : idx <= 3 ? 'abstain' : 'fetch_and_cite',
      answer: `বাংলা প্রমাণভিত্তিক উত্তর ${idx} যেখানে প্রতিটি ধাপ পরিষ্কারভাবে বর্ণিত আছে।`,
      messages: [
        { role: 'user', content: 'প্রশ্ন ১' },
        { role: 'assistant', content: 'উত্তর ১' },
        { role: 'user', content: 'প্রশ্ন ২' },
        { role: 'assistant', content: 'উত্তর ২' },
        { role: 'user', content: 'প্রশ্ন ৩' },
        { role: 'assistant', content: 'পূর্ণ প্রমাণভিত্তিক বাংলা উত্তর ও যুক্তিসহ বিস্তারিত ব্যাখ্যা [e1] প্রদান করা হলো।' },
      ],
    }));
    const w2Metas = w2Cases.map((_, idx) => ({
      split: 'train',
      script: 'latin',
      skill: idx >= 2 && idx <= 3 ? 'abstain' : 'multiturn',
      familyId: `fam-w2-${Math.floor(idx / 3)}`,
      templateId: 'tpl-w2',
      hasGrounding: true,
    }));
    const w2Err = w2GroundingMod.validateBatchCourseMix(w2Cases, w2Metas, {
      noiseCases: 2,
      multiExhibit2Plus: 2,
      assistantChars: 1200,
      toolChars: 300,
      targetMixTag: 'wave2_bangla_3turn',
    });
    assert.equal(w2Err, null, `Expected wave2_bangla_3turn batch to validate cleanly: ${w2Err}`);
    // Tool text other than exact reads still counts: under 28% assistant text is too thin.
    const w2ThinErr = w2GroundingMod.validateBatchCourseMix(w2Cases, w2Metas, {
      noiseCases: 2,
      multiExhibit2Plus: 2,
      assistantChars: 200,
      toolChars: 1800,
      targetMixTag: 'wave2_bangla_3turn',
    });
    assert.ok(String(w2ThinErr).includes('Assistant turn ratio too thin'), `Expected thin ratio defect, got ${w2ThinErr}`);

    // ------------------------------------------------------------------
    // Scenario 56: Permanent Storage Integrity Guards & Race Prevention
    // ------------------------------------------------------------------
    const commitModelBundle = path.join(tempRoot, 'uploadCommitModel.mjs');
    await esbuild({
      entryPoints: [path.resolve('src/features/uploads/uploadCommit.model.ts')],
      outfile: commitModelBundle,
      bundle: true,
      format: 'esm',
      platform: 'neutral',
      target: 'node20',
    });
    const commitModelMod = await import(pathToFileURL(commitModelBundle).href);
    assert.equal(commitModelMod.isAmbiguousCommitError('Batch database commit timed out'), true);
    assert.equal(commitModelMod.isAmbiguousCommitError('504 Gateway Timeout'), true);
    assert.equal(commitModelMod.isAmbiguousCommitError('HTTP 502 Bad Gateway'), true);
    assert.equal(
      commitModelMod.isAmbiguousCommitError('Storage object size mismatch (1500321 != 1500320)'),
      false,
      'digits inside sizes must not look like a 5xx status'
    );
    assert.equal(commitModelMod.isAmbiguousCommitError('duplicate key uid/a-5002-b.zip'), false);
    assert.equal(commitModelMod.shouldCleanupFailedStagingPath({
      ambiguous: true,
      verifiedAbsent: true,
      isExplicitRejection: false,
    }), false);
    assert.equal(commitModelMod.shouldCleanupFailedStagingPath({
      ambiguous: false,
      verifiedAbsent: false,
      isExplicitRejection: false,
    }), false);
    assert.equal(commitModelMod.shouldCleanupFailedStagingPath({
      ambiguous: false,
      verifiedAbsent: true,
      isExplicitRejection: false,
    }), true);
    assert.equal(commitModelMod.shouldCleanupFailedStagingPath({
      ambiguous: true,
      verifiedAbsent: false,
      isExplicitRejection: true,
    }), true);

    // Multi-pass .compact_ unparking + size guard in serial_storage.ts
    const cycleObjects = new Map([
      [`${contribA}/corpus_000001.zip`, 111],
      [`${contribA}/corpus_000002.zip`, 222],
      [`${contribA}/corpus_000003.zip`, 333],
      [`${contribA}/corpus_000004.zip`, 444],
    ]);
    const cycleRows = [
      { id: 'c-1', batch_id: 'b-1', uploaded_by: contribA, corpus_seq: 1, original_filename: 'a.zip', storage_path: `${contribA}/corpus_000002.zip`, status: 'queued', file_size_bytes: 222 },
      { id: 'c-2', batch_id: 'b-2', uploaded_by: contribA, corpus_seq: 2, original_filename: 'b.zip', storage_path: `${contribA}/corpus_000003.zip`, status: 'queued', file_size_bytes: 333 },
      { id: 'c-3', batch_id: 'b-3', uploaded_by: contribA, corpus_seq: 3, original_filename: 'c.zip', storage_path: `${contribA}/corpus_000004.zip`, status: 'queued', file_size_bytes: 444 },
      { id: 'c-4', batch_id: 'b-4', uploaded_by: contribA, corpus_seq: 4, original_filename: 'd.zip', storage_path: `${contribA}/corpus_000001.zip`, status: 'queued', file_size_bytes: 111 },
    ];
    const cycleAdapter = {
      async fetchUploadById(id) { return cycleRows.find((r) => r.id === id) || null; },
      async moveStorageObject(from, to) {
        if (!cycleObjects.has(from)) return { ok: false, error: 'not found' };
        if (cycleObjects.has(to)) return { ok: false, alreadyExists: true, error: 'already exists' };
        cycleObjects.set(to, cycleObjects.get(from));
        cycleObjects.delete(from);
        return { ok: true };
      },
      async storageObjectExists(p) { return cycleObjects.has(p); },
      async storageObjectSize(p) { return cycleObjects.get(p) ?? null; },
      async updateStoragePathInDb(id, nextPath, oldPath) {
        const r = cycleRows.find((x) => x.id === id);
        if (!r || r.storage_path !== oldPath) return { ok: false, error: 'race' };
        r.storage_path = nextPath;
        return { ok: true };
      },
    };
    const cycleRes = await serialMod.realignNonCanonicalStorageBatch(cycleAdapter, cycleRows, { dryRun: false, concurrency: 1 });
    assert.equal(cycleRes.ok, true);
    assert.equal(cycleRes.parked, 0, 'All cyclic parked objects should unpark across passes');
    assert.equal(cycleRows[0].storage_path, `${contribA}/corpus_000001.zip`);
    assert.equal(cycleRows[3].storage_path, `${contribA}/corpus_000004.zip`);

    // Source size mismatch guard blocks corrupt move
    const badSizeRes = await serialMod.realignNonCanonicalStorageBatch(cycleAdapter, [
      { id: 'c-bad', batch_id: 'b-bad', uploaded_by: contribA, corpus_seq: 9, original_filename: 'x.zip', storage_path: `${contribA}/corpus_000001.zip`, status: 'queued', file_size_bytes: 99999 },
    ], { dryRun: false, concurrency: 1 });
    assert.equal(badSizeRes.failed, 1);
    assert.match(badSizeRes.results[0].error || '', /size mismatch/i);

    // Swap repair across .compact_ and displaced corpus_* files
    const swapRepairBundle = path.join(tempRoot, 'storage_swap_repair.mjs');
    await esbuild({
      entryPoints: [path.resolve('supabase/functions/corpus-upload/storage_swap_repair.ts')],
      outfile: swapRepairBundle,
      bundle: true,
      format: 'esm',
      platform: 'neutral',
      target: 'node20',
    });
    const swapMod = await import(pathToFileURL(swapRepairBundle).href);
    const bytesA = new TextEncoder().encode('archive-bytes-A');
    const bytesB = new TextEncoder().encode('archive-bytes-B-longer');
    const shaA = crypto.createHash('sha256').update(bytesA).digest('hex');
    const shaB = crypto.createHash('sha256').update(bytesB).digest('hex');
    const swapStore = new Map([
      [`${contribA}/.compact_swap-b.zip`, bytesA],
      [`${contribA}/corpus_000010.zip`, bytesB],
    ]);
    const swapDbRows = [
      { id: 's-1', batch_id: 'swap-a', uploaded_by: contribA, corpus_seq: 10, original_filename: 's1.zip', storage_path: `${contribA}/corpus_000010.zip`, file_size_bytes: bytesA.length, sha256: shaA },
      { id: 's-2', batch_id: 'swap-b', uploaded_by: contribA, corpus_seq: 11, original_filename: 's2.zip', storage_path: `${contribA}/corpus_000011.zip`, file_size_bytes: bytesB.length, sha256: shaB },
    ];
    const mockSwapSupabase = {
      from() {
        const filters = {};
        return {
          select() { return this; },
          eq(k, v) { filters[k] = v; return this; },
          neq() { return this; },
          not() { return this; },
          gte() { return this; },
          lte() { return this; },
          order() { return this; },
          in(k, arr) { filters.inKey = k; filters.inArr = arr; return Promise.resolve({ data: [], error: null }); },
          range() { return Promise.resolve({ data: swapDbRows, error: null }); },
          update(patch) {
            return {
              eq(_k, idVal) {
                const target = swapDbRows.find((r) => r.id === idVal);
                if (target) Object.assign(target, patch);
                return Promise.resolve({ error: null });
              },
            };
          },
        };
      },
      storage: {
        from() {
          return {
            list(owner) {
              const items = [];
              for (const [k, v] of swapStore.entries()) {
                if (k.startsWith(`${owner}/`)) items.push({ name: k.slice(owner.length + 1), metadata: { size: v.length } });
              }
              return Promise.resolve({ data: items, error: null });
            },
            download(p) {
              const buf = swapStore.get(p);
              if (!buf) return Promise.resolve({ data: null, error: { message: '404' } });
              return Promise.resolve({ data: { arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) }, error: null });
            },
            upload(p, buf) { swapStore.set(p, new Uint8Array(buf)); return Promise.resolve({ error: null }); },
            remove(paths) { for (const p of paths) swapStore.delete(p); return Promise.resolve({ error: null }); },
          };
        },
      },
    };
    const swapOut = await swapMod.repairSwappedAndAuditMissingStorage(mockSwapSupabase, { minSeq: 1, maxSeq: 999999, dryRun: false });
    assert.equal(swapOut.repaired_count, 2);
    assert.equal(swapOut.unrecoverable_missing_count, 0);
    assert.deepEqual(Array.from(swapStore.get(`${contribA}/corpus_000010.zip`)), Array.from(bytesA));
    assert.deepEqual(Array.from(swapStore.get(`${contribA}/corpus_000011.zip`)), Array.from(bytesB));
    assert.equal(swapStore.has(`${contribA}/.compact_swap-b.zip`), false);

    // Verify permanent SQL integrity guard migration & schema.sql sync
    const guardSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261215233000_permanent_storage_integrity_guards.sql'),
      'utf8'
    );
    const schemaFullSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/schema.sql'), 'utf8');
    for (const marker of [
      'trg_verify_corpus_storage_exists',
      'verify_corpus_upload_storage_object',
      'v_stage_first',
      "o.name LIKE '%/.staging_%'",
      'Destination object missing in corpus-archives',
      'Staged storage file missing',
    ]) {
      assert.equal(guardSql.includes(marker), true, `Migration missing ${marker}`);
      assert.equal(schemaFullSql.includes(marker), true, `schema.sql missing ${marker}`);
    }
    const skipUnchangedSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261216120000_storage_guard_skip_unchanged_rows.sql'),
      'utf8'
    );
    for (const marker of [
      'trg_verify_corpus_storage_exists_update',
      'OLD.storage_path IS DISTINCT FROM NEW.storage_path',
    ]) {
      assert.equal(skipUnchangedSql.includes(marker), true, `Skip-unchanged migration missing ${marker}`);
      assert.equal(schemaFullSql.includes(marker), true, `schema.sql missing ${marker}`);
    }
    assert.equal(
      schemaFullSql.includes('BEFORE INSERT OR UPDATE OF storage_path, is_trashed, status'),
      false,
      'schema.sql must not re-check unchanged rows on every UPDATE'
    );

    console.log(
      JSON.stringify(
        {
          passed: true,
          legacy_repaired_preserved_batch_ids: legacyBatchIds.length,
          total_published_batches: allPublished.length,
          unique_files_on_disk: diskFiles.length,
          interrupted_cursor_preserved_at_seq: 100,
          concurrent_uploads_captured: 3,
          rest_api_offset_sync_total: restFinal.total_remembered_batches,
          duplicate_seq_keyset_total: 5,
          reconcile_limit1_batches: sliceBatches.length,
          reconcile_timed_out_early_processed: timedRes.processed_count,
          large_zip_inflate_bytes: bigPayload.length,
          content_hash_dedupe_verified: true,
          bulk_delete_500_chunking_verified: true,
          delete_handler_isolation_verified: true,
          owner_recopy_cli_key_isolation_verified: true,
          corpus_quality_audit_verified: true,
          large_selection_5k_select_ms: Number(tSelectMs.toFixed(3)),
          large_selection_5k_deselect_ms: Number(tDeselectMs.toFixed(3)),
          contributor_admin_grouping_verified: true,
          mobile_upload_memory_snapshot_verified: true,
          contributor_default_signup_and_password_reset_verified: true,
          security_and_query_hardening_verified: true,
          trash_restore_and_permanent_delete_verified: true,
          sequential_display_numbering_verified: true,
          training_queue_and_all_batches_commands_verified: true,
          explicit_training_tab_and_queue_workflow_verified: true,
          quality_check_stage_and_api_workflow_verified: true,
          isolated_audit_reference_and_guides_verified: true,
          clock_skew_session_calibration_verified: true,
          instant_swr_cache_and_parallel_oversight_verified: true,
          scale_1m_indexes_counters_and_pagination_verified: true,
          cli_network_retry_and_error_formatting_verified: true,
          profile_name_and_avatar_editing_verified: true,
          canonical_serial_storage_naming_verified: true,
          admin_global_and_contributor_serial_views_verified: true,
          gapless_serial_compaction_verified: true,
          api_health_check_and_env_masking_verified: true,
          auto_rename_and_maintenance_runner_verified: true,
          leaked_password_hibp_check_verified: true,
          bw_sidebar_workspace_verified: true,
          departments_and_ceo_access_verified: true,
          department_analytics_and_playbook_verified: true,
          live_feedback_and_realtime_sync_verified: true,
          account_profile_and_credentials_verified: true,
          work_actions_records_and_home_sync_verified: true,
          hierarchical_unit_chat_verified: true,
          live_corpus_leaderboard_verified: true,
          pipelined_bulk_upload_and_animations_verified: true,
          r12_1_validator_verified: true,
          cli_bug_reporting_verified: true,
          bulk_1000_selection_hydration_ms: Number(provHydrateMs.toFixed(3)),
          bulk_1pass_snapshot_ms: Number(singleSnapMs.toFixed(3)),
          bulk_1000_selection_streaming_verified: true,
          deflate_stream_no_deadlock_ms: Number(deflateNoDeadlockMs.toFixed(3)),
          attribution_regex_ms: Number(attrRegexMs.toFixed(3)),
          upload_failure_auto_diagnostics_verified: true,
          prompt_update_indicator_verified: true,
          permanent_storage_integrity_guards_verified: true,
          latest_serial: latestAfter.corpus_seq,
        },
        null,
        2
      )
    );
  } finally {
    server.close();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
