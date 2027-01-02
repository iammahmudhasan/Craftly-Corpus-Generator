import crypto from 'node:crypto';
import { downloadCaseHashes, downloadIntakeHashes } from './lib/cli-case-hashes.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import {
  compareArchiveGroups,
  inspectArchiveBytes,
} from '../supabase/functions/corpus-api/audit_metrics.mjs';
import { uploadCorpusArchiveViaCli } from './lib/cli-upload.mjs';
import { runTaskCommand } from './lib/cli-tasks.mjs';
import {
  listCliBugReports,
  listCliUploadDiagnostics,
  recordLastCliError,
  submitCliBugReport,
  updateCliBugReport,
  updateCliUploadDiagnostic,
  listMyCliBugReports,
} from './lib/cli-bug-report.mjs';

// Standard IEEE 802.3 CRC-32 lookup table for pure-Node ZIP integrity checks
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

export function sha256BufferHex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function formatSerialFilename(corpusSeq) {
  if (typeof corpusSeq !== 'number' || !Number.isInteger(corpusSeq) || corpusSeq <= 0) {
    throw new Error(`Invalid published corpus_seq: ${corpusSeq}`);
  }
  return `corpus_${String(corpusSeq).padStart(6, '0')}.zip`;
}

/**
 * Verifies ZIP EOCD, Central Directory, Local File Headers, compression streams, and CRC-32 checksums.
 */
export function verifyZipBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    throw new Error('Archive is smaller than minimum ZIP size (22 bytes)');
  }

  const minOffset = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let pos = buffer.length - 22; pos >= minOffset; pos--) {
    if (buffer.readUInt32LE(pos) === 0x06054b50) {
      const commentLen = buffer.readUInt16LE(pos + 20);
      if (pos + 22 + commentLen === buffer.length) {
        eocdOffset = pos;
        break;
      }
    }
  }

  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP: End of Central Directory record not found');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (cdOffset + cdSize > eocdOffset) {
    throw new Error('Invalid ZIP: Central Directory extends past EOCD');
  }

  let cursor = cdOffset;
  for (let entryIndex = 0; entryIndex < totalEntries; entryIndex++) {
    if (cursor + 46 > cdOffset + cdSize || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error(`Invalid ZIP: corrupt Central Directory entry ${entryIndex}`);
    }

    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const expectedCrc = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    if (localHeaderOffset + 30 > cdOffset || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Invalid ZIP: corrupt Local File Header at entry ${entryIndex}`);
    }

    const lfhNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const lfhExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + compressedSize;

    if (dataEnd > cdOffset) {
      throw new Error(`Invalid ZIP: entry ${entryIndex} compressed data out of bounds`);
    }

    if ((flags & 0x0001) !== 0) {
      throw new Error(`Unsupported encrypted ZIP entry ${entryIndex}`);
    }

    const compressedSlice = buffer.subarray(dataStart, dataEnd);
    let payload;
    if (method === 0) {
      payload = compressedSlice;
    } else if (method === 8) {
      payload = zlib.inflateRawSync(compressedSlice);
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} at entry ${entryIndex}`);
    }

    if (payload.length !== uncompressedSize) {
      throw new Error(
        `ZIP entry ${entryIndex} size mismatch: expected ${uncompressedSize}, got ${payload.length}`
      );
    }
    if (crc32(payload) !== expectedCrc) {
      throw new Error(`ZIP entry ${entryIndex} CRC-32 mismatch`);
    }

    cursor += 46 + nameLen + extraLen + commentLen;
  }

  return totalEntries;
}

/** The name of a downloaded file, from a name the server sent: one plain file name, whatever was in it. */
export function localFileName(name, fallback) {
  const clean = String(name ?? '').split(/[\\/]/).pop().replace(/[^\p{L}\p{M}\p{N} ._()-]+/gu, '_').replace(/^[. -]+/, '').slice(-180);
  return clean || fallback;
}

/** Unpacks without a shell, so nothing inside a path is ever read as a command. */
export function extractZipArchive(resolvedZip, resolvedExtractDir) {
  fs.mkdirSync(resolvedExtractDir, { recursive: true });
  const run = (program, args) => execFileSync(program, args, { stdio: 'inherit' });
  if (process.platform === 'win32') {
    try {
      run('tar.exe', ['-xf', resolvedZip, '-C', resolvedExtractDir]);
    } catch {
      const quoted = (text) => `'${text.replace(/['\u2018-\u201b]/g, '$&$&')}'`;
      run('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath ${quoted(resolvedZip)} -DestinationPath ${quoted(resolvedExtractDir)} -Force`]);
    }
  } else {
    run('unzip', ['-o', resolvedZip, '-d', resolvedExtractDir]);
  }
}

export function writeFileAtomic(targetPath, data) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tempPath = `${targetPath}.part.${process.pid}.${Date.now()}`;
  try {
    fs.writeFileSync(tempPath, data);
    fs.renameSync(tempPath, targetPath);
  } catch (err) {
    fs.rmSync(tempPath, { force: true });
    throw err;
  }
}

export function loadEnvFile(envPath = path.resolve(process.cwd(), '.env')) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

function loadSyncState(stateFile) {
  const empty = { cursor: null, offset: 0, verified_batches: {} };
  let state = empty;
  if (fs.existsSync(stateFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      const verified =
        parsed?.verified_batches && typeof parsed.verified_batches === 'object'
          ? parsed.verified_batches
          : {};
      state = {
        cursor: typeof parsed?.cursor === 'string' && parsed.cursor ? parsed.cursor : null,
        offset: typeof parsed?.offset === 'number' && parsed.offset >= 0 ? parsed.offset : 0,
        verified_batches: verified,
      };
    } catch {
      state = empty;
    }
  }

  const journalPath = `${stateFile}.journal`;
  if (fs.existsSync(journalPath)) {
    try {
      const lines = fs.readFileSync(journalPath, 'utf8').split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const entry = JSON.parse(trimmed);
        if (entry?.batch_id && typeof entry.sha256 === 'string') {
          state.verified_batches[entry.batch_id] = {
            corpus_seq: entry.corpus_seq,
            filename: entry.filename,
            sha256: entry.sha256,
            file_size_bytes: entry.file_size_bytes,
          };
        }
      }
    } catch {
      // Ignore partial trailing journal line after abrupt crash
    }
  }
  return state;
}

function appendVerifiedBatchJournal(stateFile, batchId, record) {
  const journalPath = `${stateFile}.journal`;
  fs.mkdirSync(path.dirname(journalPath), { recursive: true });
  fs.appendFileSync(
    journalPath,
    `${JSON.stringify({ batch_id: batchId, ...record })}\n`
  );
}

function saveSyncState(stateFile, state) {
  writeFileAtomic(stateFile, JSON.stringify(state, null, 2));
  fs.rmSync(`${stateFile}.journal`, { force: true });
}

async function fetchCliJson(baseApiUrl, apiKey, params) {
  const endpoint = `${baseApiUrl}?${params.toString()}`;
  const res = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(`CLI request failed (${res.status}): ${JSON.stringify(data)}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function isMissingArchiveError(err) {
  return err?.status === 404 || err?.data?.code === 'storage_object_not_found';
}

function isBatchAlreadyVerifiedOnDisk(item, targetPath, state) {
  const rec = state.verified_batches?.[item.batch_id];
  if (!rec || typeof rec.sha256 !== 'string' || rec.sha256.length !== 64) {
    return false;
  }
  if (rec.corpus_seq !== item.corpus_seq) {
    return false;
  }
  if (typeof item.sha256 === 'string' && item.sha256.length === 64 && rec.sha256 !== item.sha256) {
    return false;
  }
  if (!fs.existsSync(targetPath)) {
    return false;
  }

  const diskBuffer = fs.readFileSync(targetPath);
  if (
    typeof item.file_size_bytes === 'number' &&
    item.file_size_bytes > 0 &&
    diskBuffer.length !== item.file_size_bytes
  ) {
    return false;
  }
  const actualDiskSha = sha256BufferHex(diskBuffer);
  return actualDiskSha === rec.sha256;
}

async function fetchVerifiedArchiveBuffer(meta) {
  if (!meta.download_url) {
    throw new Error(`Missing download_url for batch ${meta.batch_id || 'unknown'}`);
  }
  const fileRes = await fetch(meta.download_url);
  if (!fileRes.ok) {
    const err = new Error(`Failed to download corpus archive (${fileRes.status}): ${fileRes.statusText}`);
    err.status = fileRes.status;
    throw err;
  }
  const buffer = Buffer.from(await fileRes.arrayBuffer());
  if (
    typeof meta.file_size_bytes === 'number' &&
    meta.file_size_bytes > 0 &&
    buffer.length !== meta.file_size_bytes
  ) {
    throw new Error(
      `Byte size mismatch for ${meta.batch_id}: expected ${meta.file_size_bytes}, got ${buffer.length}`
    );
  }

  const actualSha256 = sha256BufferHex(buffer);
  if (typeof meta.sha256 === 'string' && meta.sha256.length === 64 && actualSha256 !== meta.sha256) {
    throw new Error(
      `SHA-256 mismatch for ${meta.batch_id}: expected ${meta.sha256}, got ${actualSha256}`
    );
  }

  verifyZipBuffer(buffer);
  return { buffer, sha256: actualSha256 };
}

async function downloadAndVerifyArchive(meta, targetPath) {
  const { buffer, sha256 } = await fetchVerifiedArchiveBuffer(meta);
  writeFileAtomic(targetPath, buffer);

  return {
    bytes: buffer.length,
    sha256,
  };
}

function resolveLocalArchiveFilename(item, state, ownerByFilename) {
  const existingRec = state.verified_batches?.[item.batch_id];
  if (existingRec && typeof existingRec.filename === 'string' && existingRec.filename) {
    ownerByFilename.set(existingRec.filename, item.batch_id);
    return existingRec.filename;
  }

  const hasValidSeq =
    typeof item.corpus_seq === 'number' && Number.isInteger(item.corpus_seq) && item.corpus_seq > 0;
  const baseName = hasValidSeq ? formatSerialFilename(item.corpus_seq) : localFileName(`corpus_${item.batch_id}.zip`);
  const existingOwner = ownerByFilename.get(baseName);

  if (!existingOwner || existingOwner === item.batch_id) {
    ownerByFilename.set(baseName, item.batch_id);
    return baseName;
  }

  const disambiguated = localFileName(
    hasValidSeq ? `corpus_${String(item.corpus_seq).padStart(6, '0')}_${item.batch_id}.zip` : `corpus_${item.batch_id}.zip`
  );
  ownerByFilename.set(disambiguated, item.batch_id);
  return disambiguated;
}

async function postCliJson(baseApiUrl, apiKey, params, body, method = 'POST') {
  const qs = params ? `?${params.toString()}` : '';
  const endpoint = `${baseApiUrl}${qs}`;
  const res = await fetch(endpoint, {
    method,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(`CLI request failed (${res.status}): ${JSON.stringify(data)}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export async function fetchCorpusStats({ apiUrl, apiKey, dataset }) {
  const baseApiUrl = apiUrl.replace(/\/+$/, '');
  const query = new URLSearchParams({ action: 'stats' });
  if (dataset) query.set('dataset', dataset);
  return await fetchCliJson(baseApiUrl, apiKey, query);
}

export async function listCorporaMetadata({
  apiUrl,
  apiKey,
  mode = 'list',
  status,
  qualityStatus,
  contributor,
  dataset,
  batchIds,
  seqs,
  order = 'asc',
  limit = 100,
  offset = 0,
  cursor,
  includeTrashed = false,
  includeFailed = false,
  includeUrls = false,
}) {
  const baseApiUrl = apiUrl.replace(/\/+$/, '');
  const action =
    mode === 'quality_queue' || mode === 'quality-queue' || mode === 'quality_check'
      ? 'quality_queue'
      : mode === 'training_queue' || mode === 'training-queue'
        ? 'training_queue'
        : 'list';
  const query = new URLSearchParams({
    action,
    order: order === 'desc' ? 'desc' : 'asc',
    limit: String(Math.min(Math.max(Number(limit) || 100, 1), 500)),
  });
  if (cursor) {
    query.set('cursor', cursor);
  } else {
    query.set('offset', String(Math.max(0, Number(offset) || 0)));
  }
  if (dataset) query.set('dataset', dataset);
  if (contributor) query.set('contributor', contributor);
  if (qualityStatus) query.set('quality_status', qualityStatus);
  if (mode === 'all_batches' && !status) {
    query.set('status', 'all');
  } else if (status) {
    query.set('status', status);
  }
  if (includeTrashed) query.set('include_trashed', '1');
  if (includeFailed) query.set('include_failed', '1');
  if (includeUrls) query.set('include_urls', '1');
  if (Array.isArray(batchIds) && batchIds.length > 0) {
    query.set('batch_ids', batchIds.join(','));
  }
  if (Array.isArray(seqs) && seqs.length > 0) {
    query.set('seqs', seqs.join(','));
  }
  return await fetchCliJson(baseApiUrl, apiKey, query);
}

export async function fetchAuditReference({
  apiUrl,
  apiKey,
  outDir = './ref_zip',
  outZip,
  extract = false,
  extractDir = './ref_data',
  download = false,
}) {
  const baseApiUrl = apiUrl.replace(/\/+$/, '');
  const data = await fetchCliJson(
    baseApiUrl,
    apiKey,
    new URLSearchParams({ action: 'audit_reference' })
  );
  const ref = data?.reference ?? null;
  if (!ref || (!download && !outZip && !extract)) {
    return data;
  }
  const targetPath = outZip
    ? path.resolve(outZip)
    : path.resolve(outDir, localFileName(ref.original_filename, 'reference-corpus.zip'));
  const { bytes, sha256 } = await downloadAndVerifyArchive(ref, targetPath);
  if (extract) {
    extractZipArchive(targetPath, path.resolve(extractDir));
  }
  return {
    ok: true,
    reference: ref,
    downloaded_to: targetPath,
    verified_bytes: bytes,
    verified_sha256: sha256,
    extracted_to: extract ? path.resolve(extractDir) : null,
  };
}

export async function updateQualityStatus({
  apiUrl,
  apiKey,
  action = 'quality_status',
  qualityStatus,
  qualityNotes,
  hasNotes = false,
  moveToActive,
  batchIds = [],
  uploadIds = [],
  seqs = [],
  dataset,
  fromStateFile,
  dryRun = false,
}) {
  const baseApiUrl = apiUrl.replace(/\/+$/, '');
  const resolvedBatchIds = [...batchIds];

  if (fromStateFile) {
    const state = loadSyncState(path.resolve(fromStateFile));
    for (const bid of Object.keys(state.verified_batches || {})) {
      if (bid && !resolvedBatchIds.includes(bid)) {
        resolvedBatchIds.push(bid);
      }
    }
  }

  const uniqueBatchIds = Array.from(new Set(resolvedBatchIds.map((s) => s.trim()).filter(Boolean)));
  const uniqueUploadIds = Array.from(new Set(uploadIds.map((s) => s.trim()).filter(Boolean)));
  const uniqueSeqs = Array.from(
    new Set(seqs.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 1))
  );

  if (uniqueBatchIds.length === 0 && uniqueUploadIds.length === 0 && uniqueSeqs.length === 0) {
    return {
      ok: true,
      dry_run: dryRun,
      action,
      quality_status: qualityStatus ?? null,
      move_to_active: Boolean(moveToActive),
      updated_count: 0,
      updated_batches: [],
    };
  }

  if (dryRun) {
    return {
      ok: true,
      dry_run: true,
      action,
      quality_status: qualityStatus ?? null,
      move_to_active: Boolean(moveToActive),
      planned_batch_ids: uniqueBatchIds,
      planned_upload_ids: uniqueUploadIds,
      planned_seqs: uniqueSeqs,
      updated_count: 0,
      updated_batches: [],
    };
  }

  const params = new URLSearchParams({ action });
  const updatedBatches = [];
  const CHUNK_SIZE = 100;

  const extraFields = {
    ...(qualityStatus ? { quality_status: qualityStatus } : {}),
    ...(typeof moveToActive === 'boolean' ? { move_to_active: moveToActive } : {}),
    ...(hasNotes || qualityNotes !== undefined ? { quality_notes: qualityNotes ?? null } : {}),
    ...(dataset ? { dataset } : {}),
  };

  for (let i = 0; i < uniqueBatchIds.length; i += CHUNK_SIZE) {
    const res = await postCliJson(baseApiUrl, apiKey, params, {
      batch_ids: uniqueBatchIds.slice(i, i + CHUNK_SIZE),
      ...extraFields,
    });
    if (Array.isArray(res.updated_batches)) updatedBatches.push(...res.updated_batches);
  }
  for (let i = 0; i < uniqueUploadIds.length; i += CHUNK_SIZE) {
    const res = await postCliJson(baseApiUrl, apiKey, params, {
      upload_ids: uniqueUploadIds.slice(i, i + CHUNK_SIZE),
      ...extraFields,
    });
    if (Array.isArray(res.updated_batches)) updatedBatches.push(...res.updated_batches);
  }
  for (let i = 0; i < uniqueSeqs.length; i += CHUNK_SIZE) {
    const res = await postCliJson(baseApiUrl, apiKey, params, {
      seqs: uniqueSeqs.slice(i, i + CHUNK_SIZE),
      ...extraFields,
    });
    if (Array.isArray(res.updated_batches)) updatedBatches.push(...res.updated_batches);
  }

  return {
    ok: true,
    dry_run: false,
    action,
    quality_status: qualityStatus ?? null,
    move_to_active: Boolean(moveToActive),
    updated_count: updatedBatches.length,
    updated_batches: updatedBatches,
  };
}

export async function replaceQualityArchive({
  apiUrl,
  apiKey,
  filePath,
  batchId,
  uploadId,
  seq,
  qualityStatus = 'quality_passed',
  notes,
  moveToActive = false,
}) {
  const baseApiUrl = apiUrl.replace(/\/+$/, '');
  const resolved = path.resolve(filePath);
  const buffer = fs.readFileSync(resolved);
  verifyZipBuffer(buffer);

  const query = new URLSearchParams({
    action: 'quality_replace',
    quality_status: qualityStatus,
  });
  if (batchId) query.set('batch_id', batchId);
  if (uploadId) query.set('upload_id', uploadId);
  if (seq) query.set('seq', String(seq));
  if (moveToActive) query.set('move_to_active', '1');

  const res = await fetch(`${baseApiUrl}?${query.toString()}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/zip',
      ...(notes !== undefined ? { 'X-Quality-Notes': String(notes).slice(0, 1000) } : {}),
    },
    body: buffer,
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(`CLI replace request failed (${res.status}): ${JSON.stringify(data)}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export async function updateBatchStatus({
  apiUrl,
  apiKey,
  status = 'completed',
  batchIds = [],
  uploadIds = [],
  seqs = [],
  dataset,
  fromStateFile,
  dryRun = false,
}) {
  const baseApiUrl = apiUrl.replace(/\/+$/, '');
  const resolvedBatchIds = [...batchIds];

  if (fromStateFile) {
    const state = loadSyncState(path.resolve(fromStateFile));
    for (const bid of Object.keys(state.verified_batches || {})) {
      if (bid && !resolvedBatchIds.includes(bid)) {
        resolvedBatchIds.push(bid);
      }
    }
  }

  const uniqueBatchIds = Array.from(new Set(resolvedBatchIds.map((s) => s.trim()).filter(Boolean)));
  const uniqueUploadIds = Array.from(new Set(uploadIds.map((s) => s.trim()).filter(Boolean)));
  const uniqueSeqs = Array.from(
    new Set(seqs.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 1))
  );

  if (uniqueBatchIds.length === 0 && uniqueUploadIds.length === 0 && uniqueSeqs.length === 0) {
    return {
      ok: true,
      dry_run: dryRun,
      status,
      updated_count: 0,
      updated_batches: [],
    };
  }

  if (dryRun) {
    return {
      ok: true,
      dry_run: true,
      status,
      planned_batch_ids: uniqueBatchIds,
      planned_upload_ids: uniqueUploadIds,
      planned_seqs: uniqueSeqs,
      updated_count: 0,
      updated_batches: [],
    };
  }

  const actionName = status === 'completed' ? 'complete' : 'mark_status';
  const params = new URLSearchParams({ action: actionName });
  const updatedBatches = [];
  const CHUNK_SIZE = 100;

  for (let i = 0; i < uniqueBatchIds.length; i += CHUNK_SIZE) {
    const res = await postCliJson(baseApiUrl, apiKey, params, {
      status,
      batch_ids: uniqueBatchIds.slice(i, i + CHUNK_SIZE),
      ...(dataset ? { dataset } : {}),
    });
    if (Array.isArray(res.updated_batches)) updatedBatches.push(...res.updated_batches);
  }
  for (let i = 0; i < uniqueUploadIds.length; i += CHUNK_SIZE) {
    const res = await postCliJson(baseApiUrl, apiKey, params, {
      status,
      upload_ids: uniqueUploadIds.slice(i, i + CHUNK_SIZE),
      ...(dataset ? { dataset } : {}),
    });
    if (Array.isArray(res.updated_batches)) updatedBatches.push(...res.updated_batches);
  }
  for (let i = 0; i < uniqueSeqs.length; i += CHUNK_SIZE) {
    const res = await postCliJson(baseApiUrl, apiKey, params, {
      status,
      seqs: uniqueSeqs.slice(i, i + CHUNK_SIZE),
      ...(dataset ? { dataset } : {}),
    });
    if (Array.isArray(res.updated_batches)) updatedBatches.push(...res.updated_batches);
  }

  return {
    ok: true,
    dry_run: false,
    status,
    updated_count: updatedBatches.length,
    updated_batches: updatedBatches,
  };
}

export async function syncCorpus({
  apiUrl,
  apiKey,
  outDir = './',
  stateFile = './.craftly-synced.json',
  limit = 100,
  dataset,
  extract = false,
  extractDir = './corpus_data',
  maxItems,
  onItemSaved,
  mode = 'sync',
  status,
  qualityStatus,
  contributor,
  batchIds,
  seqs,
  order = 'asc',
  includeTrashed = false,
  includeFailed = false,
  markCompleted = false,
}) {
  const baseApiUrl = apiUrl.replace(/\/+$/, '');
  const resolvedOutDir = path.resolve(outDir);
  const resolvedStateFile = path.resolve(stateFile);
  const resolvedExtractDir = path.resolve(extractDir);
  fs.mkdirSync(resolvedOutDir, { recursive: true });

  const state = loadSyncState(resolvedStateFile);
  const ownerByFilename = new Map();
  for (const [batchId, rec] of Object.entries(state.verified_batches || {})) {
    if (rec && typeof rec.filename === 'string' && rec.filename) {
      ownerByFilename.set(rec.filename, batchId);
    }
  }
  let cursor = state.cursor;
  let offset = state.offset || 0;
  let downloadedNow = 0;
  let skippedVerified = 0;
  const newlyDownloadedBatchIds = [];
  const missingItems = [];
  const usesCorpusApi = baseApiUrl.endsWith('/corpus-api');
  const listAction =
    mode === 'quality_queue'
      ? 'quality_queue'
      : mode === 'training_queue'
        ? 'training_queue'
        : 'list';

  while (true) {
    const query = new URLSearchParams({
      action: listAction,
      order: order === 'desc' ? 'desc' : 'asc',
      limit: String(limit),
    });
    if (dataset) query.set('dataset', dataset);
    if (contributor) query.set('contributor', contributor);
    if (qualityStatus) query.set('quality_status', qualityStatus);
    if (mode === 'all_batches' && !status) {
      query.set('status', 'all');
    } else if (status) {
      query.set('status', status);
    }
    if (includeTrashed && mode !== 'training_queue' && mode !== 'quality_queue') {
      query.set('include_trashed', '1');
    }
    if (includeFailed && mode !== 'training_queue' && mode !== 'quality_queue') {
      query.set('include_failed', '1');
    }
    if (Array.isArray(batchIds) && batchIds.length > 0) {
      query.set('batch_ids', batchIds.join(','));
    }
    if (Array.isArray(seqs) && seqs.length > 0) {
      query.set('seqs', seqs.join(','));
    }
    if (cursor) {
      query.set('cursor', cursor);
    } else if (offset > 0 || usesCorpusApi || mode !== 'sync') {
      query.set('offset', String(offset));
    }

    const page = await fetchCliJson(baseApiUrl, apiKey, query);
    const items = Array.isArray(page.corpora)
      ? page.corpora
      : Array.isArray(page.archives)
      ? page.archives
      : [];

    if (items.length === 0) {
      break;
    }

    for (const item of items) {
      if (!item?.batch_id) {
        throw new Error(`Invalid archive entry in list response: ${JSON.stringify(item)}`);
      }

      const filename = resolveLocalArchiveFilename(item, state, ownerByFilename);
      const targetPath = path.join(resolvedOutDir, filename);

      if (isBatchAlreadyVerifiedOnDisk(item, targetPath, state)) {
        skippedVerified += 1;
        continue;
      }

      if (typeof maxItems === 'number' && downloadedNow >= maxItems) {
        const stopErr = new Error(`Simulated interruption after ${downloadedNow} downloads`);
        stopErr.code = 'SIMULATED_INTERRUPT';
        throw stopErr;
      }

      const detailAction = Array.isArray(page.corpora) ? 'get' : 'download';
      let downloadResult;
      try {
        const meta = item.download_url
          ? item
          : await fetchCliJson(
              baseApiUrl,
              apiKey,
              new URLSearchParams({ action: detailAction, batch_id: item.batch_id })
            );
        downloadResult = await downloadAndVerifyArchive(meta, targetPath);
      } catch (err) {
        if (isMissingArchiveError(err)) {
          console.warn(
            `[craftly-corpus] Skipping missing archive (404): seq=${item.corpus_seq ?? 'null'} batch_id=${item.batch_id} filename=${filename} — ${err.message}`
          );
          missingItems.push({
            corpus_seq: item.corpus_seq ?? null,
            batch_id: item.batch_id,
            filename,
            reason: err.message,
          });
          continue;
        }
        throw err;
      }

      const { bytes, sha256 } = downloadResult;

      if (extract) {
        extractZipArchive(targetPath, path.join(resolvedExtractDir, filename.replace(/\.zip$/, '')));
      }

      const record = {
        corpus_seq: item.corpus_seq ?? null,
        filename,
        sha256,
        file_size_bytes: bytes,
      };
      state.verified_batches[item.batch_id] = record;
      // Persist verified batch record to journal while keeping page cursor/offset at last completed page
      appendVerifiedBatchJournal(resolvedStateFile, item.batch_id, record);
      newlyDownloadedBatchIds.push(item.batch_id);
      downloadedNow += 1;

      if (onItemSaved) {
        await onItemSaved({ corpus_seq: item.corpus_seq, batch_id: item.batch_id, filename });
      }
    }

    // Advance cursor/offset ONLY after every item on the entire page has been safely saved
    const pageCheckpointCursor = page.next_cursor || page.end_cursor || null;
    if (cursor || pageCheckpointCursor) {
      if (pageCheckpointCursor) {
        state.cursor = pageCheckpointCursor;
        cursor = pageCheckpointCursor;
      }
      state.offset = offset + items.length;
      offset = state.offset;
      saveSyncState(resolvedStateFile, state);
      if (!pageCheckpointCursor && !page.has_more) break;
    } else {
      offset += items.length;
      state.offset = offset;
      saveSyncState(resolvedStateFile, state);
      if (!page.has_more) {
        break;
      }
    }
  }

  let completedUpdate = null;
  if (markCompleted && newlyDownloadedBatchIds.length > 0) {
    completedUpdate = await updateBatchStatus({
      apiUrl: baseApiUrl,
      apiKey,
      status: 'completed',
      batchIds: newlyDownloadedBatchIds,
      dataset,
    });
  }

  return {
    synced: true,
    mode,
    newly_downloaded: downloadedNow,
    skipped_verified: skippedVerified,
    missing_count: missingItems.length,
    missing_items: missingItems,
    total_remembered_batches: Object.keys(state.verified_batches).length,
    ...(completedUpdate ? { marked_completed_count: completedUpdate.updated_count } : {}),
    cursor: state.cursor,
    offset: state.offset,
    out_dir: resolvedOutDir,
    state_file: resolvedStateFile,
  };
}

export async function fetchLatestCorpus({
  apiUrl,
  apiKey,
  outDir = './',
  outZip,
  dataset,
  extract = true,
  extractDir = './corpus_data',
}) {
  const baseApiUrl = apiUrl.replace(/\/+$/, '');
  const query = new URLSearchParams({ action: 'latest' });
  if (dataset) query.set('dataset', dataset);

  const data = await fetchCliJson(baseApiUrl, apiKey, query);
  const filename =
    typeof data.filename === 'string' && data.filename
      ? localFileName(data.filename, 'corpus.zip')
      : formatSerialFilename(data.corpus_seq);
  const targetPath = outZip
    ? path.resolve(outZip)
    : path.resolve(outDir, filename);

  const { bytes, sha256 } = await downloadAndVerifyArchive(data, targetPath);

  if (extract) {
    extractZipArchive(targetPath, path.resolve(extractDir));
  }

  return {
    downloaded: true,
    corpus_seq: data.corpus_seq,
    filename,
    batch_id: data.batch_id,
    sha256,
    original_filename: data.original_filename,
    file_size_bytes: bytes,
    saved_to: targetPath,
    extracted_to: extract ? extractDir : null,
  };
}

function getCliArgValue(argv, flag) {
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === flag && i + 1 < argv.length) {
      return argv[i + 1];
    }
    if (token.startsWith(`${flag}=`)) {
      return token.slice(flag.length + 1);
    }
  }
  return '';
}

async function mapWithConcurrency(items, concurrency, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length || 1));

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < items.length) {
        const index = cursor++;
        results[index] = await fn(items[index], index);
      }
    })
  );

  return results;
}

async function collectContributorItems({
  baseApiUrl,
  apiKey,
  contributor,
  queue = '',
  dataset,
  order,
  limit,
  offset = 0,
  excludeUserIds,
}) {
  const collected = [];
  let currentOffset = Math.max(0, offset);
  const pageSize = Math.min(Math.max(limit, 1), 200);
  const listAction = queue === 'quality_check' || queue === 'quality-check' ? 'quality_queue' : 'list';

  while (collected.length < limit) {
    const query = new URLSearchParams({
      action: listAction,
      order,
      limit: String(pageSize),
      offset: String(currentOffset),
    });
    if (dataset) query.set('dataset', dataset);
    if (contributor) query.set('contributor', contributor);

    const page = await fetchCliJson(baseApiUrl, apiKey, query);
    const items = Array.isArray(page.corpora)
      ? page.corpora
      : Array.isArray(page.items)
        ? page.items
        : [];
    for (const item of items) {
      if (excludeUserIds && item.uploaded_by && excludeUserIds.has(item.uploaded_by)) {
        continue;
      }
      collected.push(item);
      if (collected.length >= limit) break;
    }

    if (!page.has_more || items.length === 0) break;
    currentOffset += items.length;
  }

  return collected;
}

export async function compareContributorArchives({
  apiUrl,
  apiKey,
  target = '',
  baseline = '',
  queue = '',
  dataset,
  targetLimit = 10,
  baselineLimit = 10,
  offset = 0,
  sampleLimit = 5,
  remote = false,
  outJsonPath = '',
}) {
  const baseApiUrl = apiUrl.replace(/\/+$/, '');
  const boundedTargetLimit = Math.min(Math.max(Number(targetLimit) || 10, 1), 200);
  const boundedBaselineLimit = Math.min(Math.max(Number(baselineLimit) || 10, 1), 200);
  const boundedOffset = Math.max(Number(offset) || 0, 0);
  const boundedSampleLimit = Math.min(Math.max(Number(sampleLimit) || 5, 1), 20);

  let report;

  if (remote) {
    const query = new URLSearchParams({
      action: 'audit',
      target_limit: String(boundedTargetLimit),
      baseline_limit: String(boundedBaselineLimit),
      offset: String(boundedOffset),
      sample_limit: String(boundedSampleLimit),
    });
    if (target) query.set('target', target);
    if (baseline) query.set('baseline', baseline);
    if (queue) query.set('queue', queue);
    if (dataset) query.set('dataset', dataset);
    report = await fetchCliJson(baseApiUrl, apiKey, query);
  } else {
    const targetItems = await collectContributorItems({
      baseApiUrl,
      apiKey,
      contributor: target,
      queue,
      dataset,
      order: 'desc',
      limit: boundedTargetLimit,
      offset: boundedOffset,
    });

    if (targetItems.length === 0) {
      throw new Error(
        target
          ? `No target corpus archives matched contributor filter "${target}".`
          : 'No target corpus archives found.'
      );
    }

    const useExplicitBaseline =
      Boolean(baseline) && baseline.toLowerCase() !== 'earliest';
    const targetUserIds = new Set(
      targetItems.map((item) => item.uploaded_by).filter((id) => typeof id === 'string' && id)
    );

    const baselineItems = await collectContributorItems({
      baseApiUrl,
      apiKey,
      contributor: useExplicitBaseline ? baseline : '',
      dataset,
      order: 'asc',
      limit: boundedBaselineLimit,
      offset: 0,
      excludeUserIds: !useExplicitBaseline && targetUserIds.size > 0 ? targetUserIds : undefined,
    });

    const fetchWithMeta = async (item) => {
      const meta = item.download_url
        ? item
        : await fetchCliJson(
            baseApiUrl,
            apiKey,
            new URLSearchParams({ action: 'get', batch_id: item.batch_id })
          );
      const { buffer } = await fetchVerifiedArchiveBuffer(meta);
      return inspectArchiveBytes(buffer, item, { sampleLimit: boundedSampleLimit });
    };

    const targetInspected = await mapWithConcurrency(targetItems, 4, fetchWithMeta);

    const baselineInspected = await mapWithConcurrency(baselineItems, 4, fetchWithMeta);

    const analysis = compareArchiveGroups(targetInspected, baselineInspected, {
      sampleLimit: boundedSampleLimit,
    });

    report = {
      mode: 'local_cli_storage_audit',
      audited_at: new Date().toISOString(),
      filters: {
        target: target || null,
        baseline: baseline || 'earliest_non_target',
        dataset: dataset || null,
        target_limit: boundedTargetLimit,
        baseline_limit: boundedBaselineLimit,
        offset: boundedOffset,
        sample_limit: boundedSampleLimit,
      },
      ...analysis,
    };
  }

  if (outJsonPath) {
    const resolvedOutPath = path.resolve(outJsonPath);
    writeFileAtomic(resolvedOutPath, JSON.stringify(report, null, 2));
    report.saved_report_to = resolvedOutPath;
  }

  return report;
}

export function formatCliHelp() {
  return `Craftly Corpus CLI (scripts/craftly-corpus.mjs)

Required environment variables (or .env):
  CRAFTLY_CLI_KEY=<cfk_live_...>
  CRAFTLY_CORPUS_URL=https://<project>.supabase.co/functions/v1/corpus-api  (or VITE_SUPABASE_URL)

Commands:
  1) Quality Check Queue (pull & audit contributor archives in Quality Check):
     node scripts/craftly-corpus.mjs --quality-queue --out-dir ./qc_zips [--contributor "<name>"] [--quality-status in_quality_check|needs_fix|quality_passed] [--extract]
     node scripts/craftly-corpus.mjs --audit-reference [--out-dir ./ref_zip] [--extract]
     node scripts/craftly-corpus.mjs --send-to-quality-check (--batch-ids <uuid,...> | --seqs 1,2,3)
     node scripts/craftly-corpus.mjs --quality-status needs_fix --seqs 10,11 --notes "Duplicate prompt prefixes"
     node scripts/craftly-corpus.mjs --mark-quality-passed (--from-state ./qc_zips/.craftly-quality-check.json | --batch-ids <uuid,...>) [--move-to-active]
     node scripts/craftly-corpus.mjs --send-to-training (--from-state ./qc_zips/.craftly-quality-check.json | --batch-ids <uuid,...> | --seqs 1,2,3)
     node scripts/craftly-corpus.mjs --move-to-active (--from-state ./qc_zips/.craftly-quality-check.json | --batch-ids <uuid,...>)
     node scripts/craftly-corpus.mjs --replace-archive ./fixed_corpus.zip --batch-id <uuid> [--quality-status quality_passed] [--move-to-active]

  2) Training Queue (pull active non-trashed batches explicitly sent to Training):
     node scripts/craftly-corpus.mjs --training-queue --out-dir ./training_zips [--extract] [--mark-completed]

  3) Testing / All Batches (pull all non-trashed batches across all statuses):
     node scripts/craftly-corpus.mjs --all-batches --out-dir ./test_zips [--status completed|all] [--include-failed] [--include-trashed]

  4) Mark Batches Completed / Update Status (after training finishes):
     node scripts/craftly-corpus.mjs --complete --from-state ./training_zips/.craftly-training-queue.json [--dry-run]
     node scripts/craftly-corpus.mjs --complete --batch-ids <uuid1,uuid2,...>
     node scripts/craftly-corpus.mjs --mark-status processing --seqs 1,2,3

  5) Inspect Stats / Metadata / Single Archive:
     node scripts/craftly-corpus.mjs --stats [--dataset <name>]
     node scripts/craftly-corpus.mjs --list [--queue quality_check|training | --status queued|processing|completed|all] [--limit 50]
     node scripts/craftly-corpus.mjs --get (--batch-id <uuid> | --seq <n>) [--out-dir ./dir]

  6) Quality & Augmentation Audit:
     node scripts/craftly-corpus.mjs --compare --target "<name>" [--baseline "<name>"] [--queue quality_check] [--remote]

  7) Large & CLI Upload (a corpus ZIP is 200–800 KB; an admin key may send up to 200 MB with --signed):
     node scripts/craftly-corpus.mjs --upload ./corpus.zip [--dataset "<name>"] [--model-version "v1.0"]
     node scripts/craftly-corpus.mjs --r12-audit ./training_zips [--sim-threshold 0.78]
     node scripts/craftly-corpus.mjs --sft-export ./training_zips --out-dir ./sft_out [--general-chat ./gen.jsonl] [--safety-chat ./saf.jsonl] [--holdout-jsonl ./golden.holdout.jsonl]
     node scripts/craftly-corpus.mjs --dpo-export ./training_zips --out-dir ./dpo_out [--rejected-dir ./rejected_zips] [--holdout-jsonl ./golden.holdout.jsonl]
     node scripts/craftly-corpus.mjs --rlvr-export ./training_zips --out-dir ./rlvr_out [--holdout-jsonl ./golden.holdout.jsonl]
     node scripts/craftly-corpus.mjs --rubric-eval ./training_zips [--min-score 0.80] [--hard-negatives-out ./hard_negatives.jsonl]
     node scripts/craftly-corpus.mjs --golden-eval --holdout ./.craftly-private-holdout/golden.holdout.jsonl [--init-starter | --build-from-zips ./eval_zips | --predictions ./preds.jsonl | --model-cmd "..."] [--baseline-report ./base.json] [--max-regression 0.02] [--out-report ./eval_report.json]

  7b) Coding tasks (craftly-task/1; works with a contributor's upload-only key):
     node scripts/craftly-corpus.mjs --task-check ./ct-yourname-0001(.zip|/) [--trust-local-code] [--out-zip out.zip] [--make-patch ./fixed-repo]
     node scripts/craftly-corpus.mjs --task-upload ./ct-yourname-0001.zip   (a directory is checked and zipped first)

  8) Legacy Sync / Latest Archive:
     node scripts/craftly-corpus.mjs --sync [--extract]
     node scripts/craftly-corpus.mjs                       (downloads & extracts latest archive)

  9) CLI Bug Reports & Upload Failure Diagnostics:
     node scripts/craftly-corpus.mjs --report-bug --title "Short summary" [--description "..."] [--priority low|medium|high|critical] [--attach-last-error]
     node scripts/craftly-corpus.mjs --my-bugs [--limit 25]            (your own reports, status and admin note; any key)
     node scripts/craftly-corpus.mjs --case-hashes prior-hashes.txt     (every case hash on the server, for the batch gate's --prior-hashes; any key)
     node scripts/craftly-corpus.mjs --intake-hashes prior-hashes.txt   (every intake key, for intake_check.py via PRIOR_HASHES; any key)
     node scripts/craftly-corpus.mjs --bugs [--status open|in_review|in_progress|resolved|closed|all] [--limit 25]
     node scripts/craftly-corpus.mjs --resolve-bug <uuid> [--status resolved|in_progress|in_review|planned|closed] [--notes "Fix details"]
     node scripts/craftly-corpus.mjs --upload-failures [--status open|resolved|ignored|all] [--limit 30]
     node scripts/craftly-corpus.mjs --resolve-failure <uuid> [--status resolved|open|ignored] [--notes "Rule or prompt fix"]`;
}

function parseCsvFlag(raw) {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

async function runFromCli() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h') || args[0] === 'help') {
    console.log(formatCliHelp());
    return;
  }

  loadEnvFile();

  const derivedUrl = process.env.VITE_SUPABASE_URL
    ? `${process.env.VITE_SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/corpus-api`
    : '';
  const apiUrl = getCliArgValue(args, '--url') || process.env.CRAFTLY_CORPUS_URL || derivedUrl;
  const apiKey = process.env.CRAFTLY_CLI_KEY;
  if (await runTaskCommand(args, { apiUrl, apiKey })) return;
  const outZip = getCliArgValue(args, '--out-zip') || process.env.CRAFTLY_OUT_ZIP || '';
  const outDir =
    getCliArgValue(args, '--out-dir') ||
    process.env.CRAFTLY_OUT_DIR ||
    (outZip ? path.dirname(path.resolve(outZip)) : './');
  const extractDir =
    getCliArgValue(args, '--extract-dir') || process.env.CRAFTLY_EXTRACT_DIR || './corpus_data';
  const dataset =
    (getCliArgValue(args, '--dataset') || process.env.CRAFTLY_DATASET || '').trim() || undefined;
  const limit = Math.min(
    Math.max(Number(getCliArgValue(args, '--limit') || process.env.CRAFTLY_LIMIT || '100') || 100, 1),
    500
  );
  const order = (getCliArgValue(args, '--order') || process.env.CRAFTLY_ORDER || 'asc').toLowerCase();
  const statusFlag = (getCliArgValue(args, '--status') || process.env.CRAFTLY_STATUS || '').trim() || undefined;
  const qualityStatusFlag =
    (getCliArgValue(args, '--quality-status') || process.env.CRAFTLY_QUALITY_STATUS || '').trim() || undefined;
  const qualityNotesFlag = getCliArgValue(args, '--notes') || getCliArgValue(args, '--quality-notes');
  const hasNotesFlag = args.some((a) => a === '--notes' || a.startsWith('--notes=') || a === '--quality-notes' || a.startsWith('--quality-notes='));
  const contributor = (getCliArgValue(args, '--contributor') || process.env.CRAFTLY_CONTRIBUTOR || '').trim() || undefined;
  const batchIds = parseCsvFlag(
    getCliArgValue(args, '--batch-ids') || getCliArgValue(args, '--batch-id') || process.env.CRAFTLY_BATCH_IDS || ''
  );
  const uploadIds = parseCsvFlag(getCliArgValue(args, '--upload-ids') || '');
  const seqs = parseCsvFlag(
    getCliArgValue(args, '--seqs') || getCliArgValue(args, '--seq') || ''
  ).map((n) => Number(n));

  const subcmd = args[0] && !args[0].startsWith('-') ? args[0].toLowerCase() : '';
  const qualityQueueMode =
    args.includes('--quality-queue') ||
    subcmd === 'quality-queue' ||
    subcmd === 'quality_queue' ||
    process.env.CRAFTLY_QUALITY_QUEUE === '1';
  const sendToQualityCheckMode =
    args.includes('--send-to-quality-check') || subcmd === 'send-to-quality-check';
  const markQualityPassedMode = args.includes('--mark-quality-passed');
  const markNeedsFixMode = args.includes('--mark-needs-fix');
  const moveToActiveMode =
    args.includes('--move-to-active') ||
    args.includes('--promote-to-active') ||
    subcmd === 'move-to-active';
  const replaceArchivePath = getCliArgValue(args, '--replace-archive');
  const trainingQueueMode =
    args.includes('--training-queue') ||
    subcmd === 'training-queue' ||
    subcmd === 'training_queue' ||
    process.env.CRAFTLY_TRAINING_QUEUE === '1';
  const allBatchesMode =
    args.includes('--all-batches') ||
    args.includes('--test-all') ||
    subcmd === 'all-batches' ||
    process.env.CRAFTLY_ALL_BATCHES === '1';
  const completeMode =
    args.includes('--complete') || subcmd === 'complete';
  const sendToTrainingMode =
    args.includes('--send-to-training') || subcmd === 'send-to-training';
  const markStatusArg = getCliArgValue(args, '--mark-status');
  const statsMode = args.includes('--stats') || subcmd === 'stats';
  const listMode = args.includes('--list') || subcmd === 'list';
  const getMode = args.includes('--get') || subcmd === 'get';
  const auditReferenceMode =
    args.includes('--audit-reference') ||
    args.includes('--reference') ||
    subcmd === 'audit-reference';
  const compareMode =
    args.includes('--compare') || args.includes('--audit') || process.env.CRAFTLY_COMPARE === '1';
  const r12AuditDir = getCliArgValue(args, '--r12-audit');
  const sftExportDir = getCliArgValue(args, '--sft-export');
  const dpoExportDir = getCliArgValue(args, '--dpo-export');
  const rlvrExportDir = getCliArgValue(args, '--rlvr-export');
  const rubricEvalDir = getCliArgValue(args, '--rubric-eval');
  const goldenEvalMode = args.includes('--golden-eval') || subcmd === 'golden-eval';
  const holdoutJsonlFlag = getCliArgValue(args, '--holdout-jsonl');
  const uploadPath = getCliArgValue(args, '--upload');
  const syncMode = args.includes('--sync') || subcmd === 'sync' || process.env.CRAFTLY_SYNC === '1';
  const reportBugMode =
    args.includes('--report-bug') ||
    args.includes('--bug-report') ||
    subcmd === 'report-bug' ||
    subcmd === 'bug-report';
  const myBugsMode = args.includes('--my-bugs') || subcmd === 'my-bugs';
  const caseHashesOut = getCliArgValue(args, '--case-hashes');
  const intakeHashesOut = getCliArgValue(args, '--intake-hashes');
  const listBugsMode =
    args.includes('--bugs') ||
    args.includes('--bug-reports') ||
    subcmd === 'bugs' ||
    subcmd === 'bug-reports';
  const resolveBugId =
    getCliArgValue(args, '--resolve-bug') ||
    getCliArgValue(args, '--update-bug') ||
    (subcmd === 'resolve-bug' ? args[1] && !args[1].startsWith('-') ? args[1] : '' : '');
  const uploadFailuresMode =
    args.includes('--upload-failures') ||
    args.includes('--upload-diagnostics') ||
    subcmd === 'upload-failures';
  const resolveFailureId =
    getCliArgValue(args, '--resolve-failure') ||
    (subcmd === 'resolve-failure' ? args[1] && !args[1].startsWith('-') ? args[1] : '' : '');

  const defaultStateFilename = qualityQueueMode
    ? '.craftly-quality-check.json'
    : trainingQueueMode
      ? '.craftly-training-queue.json'
      : allBatchesMode
        ? '.craftly-all-batches.json'
        : '.craftly-synced.json';
  const stateFile =
    getCliArgValue(args, '--state-file') ||
    process.env.CRAFTLY_STATE_FILE ||
    path.join(outDir, defaultStateFilename);

  if (r12AuditDir) {
    const pyScript = path.resolve(process.cwd(), 'static-suite/r12_corpus_audit.py');
    const simThresh = getCliArgValue(args, '--sim-threshold') || '0.78';
    execFileSync('python3', [pyScript, path.resolve(r12AuditDir), '--sim-threshold', simThresh], { stdio: 'inherit' });
    return;
  }

  if (sftExportDir) {
    const pyScript = path.resolve(process.cwd(), 'static-suite/r12_sft_export.py');
    const pyArgs = [pyScript, path.resolve(sftExportDir), '--out-dir', path.resolve(outDir || './sft_out')];
    const genChat = getCliArgValue(args, '--general-chat');
    const safChat = getCliArgValue(args, '--safety-chat');
    const reasoningStyle = getCliArgValue(args, '--reasoning-style');
    if (genChat) pyArgs.push('--general-chat', path.resolve(genChat));
    if (safChat) pyArgs.push('--safety-chat', path.resolve(safChat));
    if (reasoningStyle) pyArgs.push('--reasoning-style', reasoningStyle);
    if (args.includes('--require-tool-reasoning')) pyArgs.push('--require-tool-reasoning');
    if (holdoutJsonlFlag) pyArgs.push('--holdout-jsonl', path.resolve(holdoutJsonlFlag));
    execFileSync('python3', pyArgs, { stdio: 'inherit' });
    return;
  }

  if (dpoExportDir) {
    const pyScript = path.resolve(process.cwd(), 'static-suite/r12_dpo_export.py');
    const pyArgs = [pyScript, path.resolve(dpoExportDir), '--out-dir', path.resolve(outDir || './dpo_out')];
    const rejectedDir = getCliArgValue(args, '--rejected-dir');
    if (rejectedDir) pyArgs.push('--rejected-dir', path.resolve(rejectedDir));
    if (holdoutJsonlFlag) pyArgs.push('--holdout-jsonl', path.resolve(holdoutJsonlFlag));
    if (args.includes('--validate')) pyArgs.push('--validate');
    execFileSync('python3', pyArgs, { stdio: 'inherit' });
    return;
  }

  if (rlvrExportDir) {
    const pyScript = path.resolve(process.cwd(), 'static-suite/r12_rlvr.py');
    const pyArgs = [pyScript, path.resolve(rlvrExportDir), '--out-dir', path.resolve(outDir || './rlvr_out')];
    if (holdoutJsonlFlag) pyArgs.push('--holdout-jsonl', path.resolve(holdoutJsonlFlag));
    if (args.includes('--validate')) pyArgs.push('--validate');
    execFileSync('python3', pyArgs, { stdio: 'inherit' });
    return;
  }

  if (rubricEvalDir) {
    const pyScript = path.resolve(process.cwd(), 'static-suite/r12_rubric.py');
    const pyArgs = [pyScript, path.resolve(rubricEvalDir)];
    const minScore = getCliArgValue(args, '--min-score');
    const hnOut = getCliArgValue(args, '--hard-negatives-out');
    const judgeCmd = getCliArgValue(args, '--judge-cmd');
    if (minScore) pyArgs.push('--min-score', minScore);
    if (hnOut) pyArgs.push('--hard-negatives-out', path.resolve(hnOut));
    if (judgeCmd) pyArgs.push('--judge-cmd', judgeCmd);
    execFileSync('python3', pyArgs, { stdio: 'inherit' });
    return;
  }

  if (goldenEvalMode) {
    const pyScript = path.resolve(process.cwd(), 'static-suite/r12_golden_eval.py');
    const holdoutPath = getCliArgValue(args, '--holdout');
    if (!holdoutPath) {
      throw new Error('--golden-eval requires --holdout <path>');
    }
    const pyArgs = [pyScript, '--holdout', path.resolve(holdoutPath)];
    const buildFromZips = getCliArgValue(args, '--build-from-zips');
    const predictionsPath = getCliArgValue(args, '--predictions');
    const modelCmd = getCliArgValue(args, '--model-cmd');
    const baselineReport = getCliArgValue(args, '--baseline-report');
    const maxRegression = getCliArgValue(args, '--max-regression');
    const outReport = getCliArgValue(args, '--out-report');
    if (args.includes('--init-starter')) pyArgs.push('--init-starter');
    if (buildFromZips) pyArgs.push('--build-from-zips', path.resolve(buildFromZips));
    if (predictionsPath) pyArgs.push('--predictions', path.resolve(predictionsPath));
    if (modelCmd) pyArgs.push('--model-cmd', modelCmd);
    if (baselineReport) pyArgs.push('--baseline-report', path.resolve(baselineReport));
    if (maxRegression) pyArgs.push('--max-regression', maxRegression);
    if (outReport) pyArgs.push('--out-report', path.resolve(outReport));
    execFileSync('python3', pyArgs, { stdio: 'inherit' });
    return;
  }

  if (!apiUrl || !apiKey) {
    console.error(
      'Set CRAFTLY_CORPUS_URL (or VITE_SUPABASE_URL) and CRAFTLY_CLI_KEY in environment or .env.'
    );
    process.exit(1);
  }

  if (uploadPath) {
    const uploadRes = await uploadCorpusArchiveViaCli({
      apiUrl,
      apiKey,
      filePath: uploadPath,
      datasetName: dataset || 'default-corpus',
      modelVersion: getCliArgValue(args, '--model-version') || 'v1.0',
      skipValidator: args.includes('--skip-python-validator'),
      forceSigned: args.includes('--signed'),
    });
    console.log(JSON.stringify(uploadRes, null, 2));
    const checker = uploadRes?.r12_summary?.checker;
    if (checker && checker !== 'passed') {
      console.error('[craftly-corpus] Accepted, but this ZIP was not passed by the current corpus_check.py. Run "python3 corpus_check.py corpus.zip" before the next upload: it lists every problem at once.');
    }
    const replay = uploadRes?.replay;
    if (replay?.failed_cases) {
      console.error(`[craftly-corpus] Replay check: ${replay.failed_cases} of ${replay.checked_cases} cases would be refused from ${String(replay.enforced_from).slice(0, 10)}:\n  ${replay.reasons.join('\n  ')}`);
    }
  } else if (reportBugMode) {
    const bugTitle = getCliArgValue(args, '--title') || '';
    const bugDesc =
      getCliArgValue(args, '--description') ||
      getCliArgValue(args, '--desc') ||
      qualityNotesFlag ||
      '';
    const bugPriority = (getCliArgValue(args, '--priority') || '').trim().toLowerCase() || undefined;
    const bugCmd = getCliArgValue(args, '--command') || '';
    const bugErr = getCliArgValue(args, '--error') || '';
    const attachLastError =
      args.includes('--attach-last-error') || args.includes('--attach-last');
    const bugRes = await submitCliBugReport({
      apiUrl,
      apiKey,
      title: bugTitle,
      description: bugDesc,
      priority: bugPriority,
      command: bugCmd,
      errorText: bugErr,
      attachLastError,
    });
    console.log(JSON.stringify(bugRes, null, 2));
  } else if (caseHashesOut) {
    const out = await downloadCaseHashes({ apiUrl, apiKey, outFile: caseHashesOut, log: (m) => process.stderr.write(`${m}\r`) });
    console.log(`\n[craftly] Wrote ${out.hashes} case hashes to ${out.file}. Run the gate with --prior-hashes ${out.file}`);
  } else if (intakeHashesOut) {
    const out = await downloadIntakeHashes({ apiUrl, apiKey, outFile: intakeHashesOut, log: (m) => process.stderr.write(`${m}\r`) });
    console.log(`\n[craftly] Wrote ${out.hashes} intake keys to ${out.file}. Run: PRIOR_HASHES=${out.file} python3 -I static-suite/intake_check.py <folder> report.json`);
  } else if (myBugsMode) {
    const mine = await listMyCliBugReports({ apiUrl, apiKey, limit: Number(getCliArgValue(args, '--limit') || '25') || 25 });
    console.log(JSON.stringify(mine, null, 2));
  } else if (listBugsMode) {
    const bugList = await listCliBugReports({
      apiUrl,
      apiKey,
      status: statusFlag || 'all',
      limit: Number(getCliArgValue(args, '--limit') || '25') || 25,
      includeAll: args.includes('--all'),
    });
    console.log(JSON.stringify(bugList, null, 2));
  } else if (resolveBugId) {
    const updatedBug = await updateCliBugReport({
      apiUrl,
      apiKey,
      id: resolveBugId,
      status: statusFlag || 'resolved',
      notes: hasNotesFlag ? qualityNotesFlag : '',
    });
    console.log(JSON.stringify(updatedBug, null, 2));
  } else if (uploadFailuresMode) {
    const failureList = await listCliUploadDiagnostics({
      apiUrl,
      apiKey,
      status: statusFlag || 'open',
      stage: getCliArgValue(args, '--stage') || 'all',
      source: getCliArgValue(args, '--source') || 'all',
      limit: Number(getCliArgValue(args, '--limit') || '30') || 30,
    });
    console.log(JSON.stringify(failureList, null, 2));
  } else if (resolveFailureId) {
    const updatedFailure = await updateCliUploadDiagnostic({
      apiUrl,
      apiKey,
      id: resolveFailureId,
      status: statusFlag || 'resolved',
      notes: hasNotesFlag ? qualityNotesFlag : '',
    });
    console.log(JSON.stringify(updatedFailure, null, 2));
  } else if (statsMode) {
    const stats = await fetchCorpusStats({ apiUrl, apiKey, dataset });
    console.log(JSON.stringify(stats, null, 2));
  } else if (auditReferenceMode) {
    const refRes = await fetchAuditReference({
      apiUrl,
      apiKey,
      outDir,
      outZip: outZip || undefined,
      extract: args.includes('--extract') || process.env.CRAFTLY_EXTRACT === '1',
      extractDir,
      download: Boolean(getCliArgValue(args, '--out-dir') || outZip || args.includes('--extract')),
    });
    console.log(JSON.stringify(refRes, null, 2));
  } else if (replaceArchivePath) {
    const res = await replaceQualityArchive({
      apiUrl,
      apiKey,
      filePath: replaceArchivePath,
      batchId: batchIds[0],
      uploadId: uploadIds[0],
      seq: seqs[0],
      qualityStatus: qualityStatusFlag || 'quality_passed',
      notes: hasNotesFlag ? qualityNotesFlag : undefined,
      moveToActive: moveToActiveMode,
    });
    console.log(JSON.stringify(res, null, 2));
  } else if (
    sendToQualityCheckMode ||
    markQualityPassedMode ||
    markNeedsFixMode ||
    (moveToActiveMode && !qualityQueueMode && !listMode) ||
    (qualityStatusFlag && !qualityQueueMode && !listMode)
  ) {
    const fromStateFile = getCliArgValue(args, '--from-state') || undefined;
    const dryRun = args.includes('--dry-run');
    const resolvedAction = sendToQualityCheckMode
      ? 'send_to_quality_check'
      : moveToActiveMode && !markQualityPassedMode && !markNeedsFixMode && !qualityStatusFlag
        ? 'move_to_active'
        : 'quality_status';
    const resolvedQStatus = sendToQualityCheckMode
      ? qualityStatusFlag || 'in_quality_check'
      : markQualityPassedMode
        ? 'quality_passed'
        : markNeedsFixMode
          ? 'needs_fix'
          : qualityStatusFlag;
    const result = await updateQualityStatus({
      apiUrl,
      apiKey,
      action: resolvedAction,
      qualityStatus: resolvedQStatus,
      qualityNotes: hasNotesFlag ? qualityNotesFlag : undefined,
      hasNotes: hasNotesFlag,
      moveToActive: moveToActiveMode ? true : undefined,
      batchIds,
      uploadIds,
      seqs,
      dataset,
      fromStateFile,
      dryRun,
    });
    console.log(JSON.stringify(result, null, 2));
  } else if (completeMode || sendToTrainingMode || markStatusArg) {
    const targetStatus = markStatusArg
      ? markStatusArg.trim().toLowerCase()
      : sendToTrainingMode
        ? 'processing'
        : 'completed';
    const fromStateFile = getCliArgValue(args, '--from-state') || undefined;
    const dryRun = args.includes('--dry-run');
    const result = await updateBatchStatus({
      apiUrl,
      apiKey,
      status: targetStatus,
      batchIds,
      uploadIds,
      seqs,
      dataset,
      fromStateFile,
      dryRun,
    });
    console.log(JSON.stringify(result, null, 2));
  } else if (listMode) {
    const queueArg = (getCliArgValue(args, '--queue') || '').trim().toLowerCase();
    const offset = Math.max(0, Number(getCliArgValue(args, '--offset') || '0') || 0);
    const listModeResolved =
      queueArg === 'quality_check' || queueArg === 'quality-check' || queueArg === 'quality'
        ? 'quality_queue'
        : queueArg === 'training'
          ? 'training_queue'
          : 'list';
    const page = await listCorporaMetadata({
      apiUrl,
      apiKey,
      mode: listModeResolved,
      status: statusFlag,
      qualityStatus: qualityStatusFlag,
      contributor,
      dataset,
      batchIds,
      seqs,
      order,
      limit,
      offset,
      includeTrashed: args.includes('--include-trashed'),
      includeFailed: args.includes('--include-failed'),
      includeUrls: args.includes('--include-urls') || listModeResolved === 'quality_queue',
    });
    console.log(JSON.stringify(page, null, 2));
  } else if (getMode) {
    const baseApiUrl = apiUrl.replace(/\/+$/, '');
    const q = new URLSearchParams({ action: 'get' });
    if (batchIds[0]) q.set('batch_id', batchIds[0]);
    else if (seqs[0]) q.set('seq', String(seqs[0]));
    else throw new Error('--get requires --batch-id <uuid> or --seq <number>.');
    if (args.includes('--include-trashed')) q.set('include_trashed', '1');
    const meta = await fetchCliJson(baseApiUrl, apiKey, q);
    if (getCliArgValue(args, '--out-dir') || outZip) {
      const targetPath = outZip
        ? path.resolve(outZip)
        : path.resolve(outDir, meta.filename || formatSerialFilename(meta.corpus_seq));
      const { bytes, sha256 } = await downloadAndVerifyArchive(meta, targetPath);
      console.log(JSON.stringify({ ...meta, downloaded_to: targetPath, verified_bytes: bytes, verified_sha256: sha256 }, null, 2));
    } else {
      console.log(JSON.stringify(meta, null, 2));
    }
  } else if (compareMode) {
    const target = getCliArgValue(args, '--target') || process.env.CRAFTLY_TARGET || '';
    const baseline = getCliArgValue(args, '--baseline') || process.env.CRAFTLY_BASELINE || '';
    const queueArg = (getCliArgValue(args, '--queue') || '').trim().toLowerCase();
    const targetLimit = Number(
      getCliArgValue(args, '--target-limit') || process.env.CRAFTLY_TARGET_LIMIT || '10'
    );
    const baselineLimit = Number(
      getCliArgValue(args, '--baseline-limit') || process.env.CRAFTLY_BASELINE_LIMIT || '10'
    );
    const offset = Number(getCliArgValue(args, '--offset') || process.env.CRAFTLY_OFFSET || '0');
    const sampleLimit = Number(
      getCliArgValue(args, '--samples') || process.env.CRAFTLY_SAMPLE_LIMIT || '5'
    );
    const outJsonPath = getCliArgValue(args, '--out') || process.env.CRAFTLY_OUT_JSON || '';
    const remote = args.includes('--remote') || process.env.CRAFTLY_REMOTE === '1';

    const report = await compareContributorArchives({
      apiUrl,
      apiKey,
      target,
      baseline,
      queue: queueArg,
      dataset,
      targetLimit,
      baselineLimit,
      offset,
      sampleLimit,
      remote,
      outJsonPath,
    });
    console.log(JSON.stringify(report, null, 2));
  } else if (qualityQueueMode || trainingQueueMode || allBatchesMode || syncMode) {
    const extract = args.includes('--extract') || process.env.CRAFTLY_EXTRACT === '1';
    const mode = qualityQueueMode
      ? 'quality_queue'
      : trainingQueueMode
        ? 'training_queue'
        : allBatchesMode
          ? 'all_batches'
          : 'sync';
    const summary = await syncCorpus({
      apiUrl,
      apiKey,
      outDir,
      stateFile,
      limit,
      dataset,
      extract,
      extractDir,
      mode,
      status: statusFlag,
      qualityStatus: qualityStatusFlag,
      contributor,
      batchIds,
      seqs,
      order,
      includeTrashed: args.includes('--include-trashed'),
      includeFailed: args.includes('--include-failed'),
      markCompleted: args.includes('--mark-completed'),
    });
    console.log(JSON.stringify(summary, null, 2));
  } else {
    const extract = process.env.CRAFTLY_EXTRACT !== '0';
    const summary = await fetchLatestCorpus({
      apiUrl,
      apiKey,
      outDir,
      outZip: outZip || undefined,
      dataset,
      extract,
      extractDir,
    });
    console.log(JSON.stringify(summary, null, 2));
  }
}

const isMainModule =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainModule) {
  runFromCli().catch((err) => {
    const rawArgs = process.argv.slice(2);
    console.error(err instanceof Error ? err.message : err);
    const isBugSubcmd = rawArgs.some((a) =>
      ['--report-bug', '--bug-report', 'report-bug', 'bug-report'].includes(a)
    );
    if (!isBugSubcmd && recordLastCliError(rawArgs, err)) {
      const self = path.basename(process.argv[1] || 'craftly.mjs');
      console.error(
        `Tip: Report this CLI issue with: node ${self} --report-bug --attach-last-error --title "Short summary"`
      );
    }
    process.exit(1);
  });
}
