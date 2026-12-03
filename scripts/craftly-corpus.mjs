import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import {
  compareArchiveGroups,
  inspectArchiveBytes,
} from '../supabase/functions/corpus-api/audit_metrics.mjs';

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

export function extractZipArchive(resolvedZip, resolvedExtractDir) {
  fs.mkdirSync(resolvedExtractDir, { recursive: true });
  if (process.platform === 'win32') {
    try {
      execSync(`tar.exe -xf "${resolvedZip}" -C "${resolvedExtractDir}"`, { stdio: 'inherit' });
    } catch {
      execSync(
        `powershell -NoProfile -Command "Expand-Archive -Path '${resolvedZip.replace(/'/g, "''")}' -DestinationPath '${resolvedExtractDir.replace(/'/g, "''")}' -Force"`,
        { stdio: 'inherit' }
      );
    }
  } else {
    execSync(`unzip -o "${resolvedZip}" -d "${resolvedExtractDir}"`, { stdio: 'inherit' });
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
  const baseName = hasValidSeq ? formatSerialFilename(item.corpus_seq) : `corpus_${item.batch_id}.zip`;
  const existingOwner = ownerByFilename.get(baseName);

  if (!existingOwner || existingOwner === item.batch_id) {
    ownerByFilename.set(baseName, item.batch_id);
    return baseName;
  }

  const disambiguated = hasValidSeq
    ? `corpus_${String(item.corpus_seq).padStart(6, '0')}_${item.batch_id}.zip`
    : `corpus_${item.batch_id}.zip`;
  ownerByFilename.set(disambiguated, item.batch_id);
  return disambiguated;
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
  const missingItems = [];
  const usesCorpusApi = baseApiUrl.endsWith('/corpus-api');

  while (true) {
    const query = new URLSearchParams({
      action: 'list',
      order: 'asc',
      limit: String(limit),
    });
    if (dataset) query.set('dataset', dataset);
    if (cursor) {
      query.set('cursor', cursor);
    } else if (offset > 0 || usesCorpusApi) {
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
        const meta = await fetchCliJson(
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

  return {
    synced: true,
    newly_downloaded: downloadedNow,
    skipped_verified: skippedVerified,
    missing_count: missingItems.length,
    missing_items: missingItems,
    total_remembered_batches: Object.keys(state.verified_batches).length,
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
      ? data.filename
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
  dataset,
  order,
  limit,
  offset = 0,
  excludeUserIds,
}) {
  const collected = [];
  let currentOffset = Math.max(0, offset);
  const pageSize = Math.min(Math.max(limit, 1), 200);

  while (collected.length < limit) {
    const query = new URLSearchParams({
      action: 'list',
      order,
      limit: String(pageSize),
      offset: String(currentOffset),
    });
    if (dataset) query.set('dataset', dataset);
    if (contributor) query.set('contributor', contributor);

    const page = await fetchCliJson(baseApiUrl, apiKey, query);
    const items = Array.isArray(page.items) ? page.items : [];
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
    if (dataset) query.set('dataset', dataset);
    report = await fetchCliJson(baseApiUrl, apiKey, query);
  } else {
    const targetItems = await collectContributorItems({
      baseApiUrl,
      apiKey,
      contributor: target,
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

    const targetInspected = await mapWithConcurrency(targetItems, 4, async (item) => {
      const { buffer } = await fetchVerifiedArchiveBuffer(item);
      return inspectArchiveBytes(buffer, item, { sampleLimit: boundedSampleLimit });
    });

    const baselineInspected = await mapWithConcurrency(baselineItems, 4, async (item) => {
      const { buffer } = await fetchVerifiedArchiveBuffer(item);
      return inspectArchiveBytes(buffer, item, { sampleLimit: boundedSampleLimit });
    });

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

async function runFromCli() {
  loadEnvFile();

  const args = process.argv.slice(2);
  const derivedUrl = process.env.VITE_SUPABASE_URL
    ? `${process.env.VITE_SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/corpus-api`
    : '';
  const apiUrl = getCliArgValue(args, '--url') || process.env.CRAFTLY_CORPUS_URL || derivedUrl;
  const apiKey = process.env.CRAFTLY_CLI_KEY;
  const outZip = process.env.CRAFTLY_OUT_ZIP || '';
  const outDir = process.env.CRAFTLY_OUT_DIR || (outZip ? path.dirname(path.resolve(outZip)) : './');
  const extractDir = process.env.CRAFTLY_EXTRACT_DIR || './corpus_data';
  const dataset = (getCliArgValue(args, '--dataset') || process.env.CRAFTLY_DATASET || '').trim() || undefined;
  const limit = Math.min(Math.max(Number(process.env.CRAFTLY_LIMIT || '100') || 100, 1), 500);
  const compareMode =
    args.includes('--compare') || args.includes('--audit') || process.env.CRAFTLY_COMPARE === '1';
  const syncMode = args.includes('--sync') || process.env.CRAFTLY_SYNC === '1';
  const stateFile = process.env.CRAFTLY_STATE_FILE || path.join(outDir, '.craftly-synced.json');

  if (!apiUrl || !apiKey) {
    console.error(
      'Set CRAFTLY_CORPUS_URL (or VITE_SUPABASE_URL) and CRAFTLY_CLI_KEY in environment or .env.'
    );
    process.exit(1);
  }

  if (compareMode) {
    const target = getCliArgValue(args, '--target') || process.env.CRAFTLY_TARGET || '';
    const baseline = getCliArgValue(args, '--baseline') || process.env.CRAFTLY_BASELINE || '';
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
      dataset,
      targetLimit,
      baselineLimit,
      offset,
      sampleLimit,
      remote,
      outJsonPath,
    });
    console.log(JSON.stringify(report, null, 2));
  } else if (syncMode) {
    const extract = args.includes('--extract') || process.env.CRAFTLY_EXTRACT === '1';
    const summary = await syncCorpus({
      apiUrl,
      apiKey,
      outDir,
      stateFile,
      limit,
      dataset,
      extract,
      extractDir,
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
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
