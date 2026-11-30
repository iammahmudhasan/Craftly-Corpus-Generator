import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

// Load variables from .env in current working directory if not already set in process.env
function loadEnvFile(envPath = path.resolve(process.cwd(), '.env')) {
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

loadEnvFile();

const derivedUrl = process.env.VITE_SUPABASE_URL
  ? `${process.env.VITE_SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/corpus-cli`
  : '';
const apiUrl = process.env.CRAFTLY_CORPUS_URL || derivedUrl;
const apiKey = process.env.CRAFTLY_CLI_KEY;
const outZip = process.env.CRAFTLY_OUT_ZIP || './corpus.zip';
const extractDir = process.env.CRAFTLY_EXTRACT_DIR || './corpus_data';
const dataset = process.env.CRAFTLY_DATASET?.trim();

if (!apiUrl || !apiKey) {
  console.error(
    'Set CRAFTLY_CORPUS_URL (or VITE_SUPABASE_URL) and CRAFTLY_CLI_KEY in environment or .env.'
  );
  process.exit(1);
}

const baseApiUrl = apiUrl.replace(/\/+$/, '');
const syncMode = process.argv.includes('--sync') || process.env.CRAFTLY_SYNC === '1';
const stateFile = path.resolve(process.env.CRAFTLY_STATE_FILE || './.craftly-synced.json');

function extractZipArchive(resolvedZip, resolvedExtractDir) {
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

async function fetchCliJson(params) {
  const endpoint = `${baseApiUrl}?${params.toString()}`;
  const res = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(`CLI request failed (${res.status}): ${JSON.stringify(data)}`);
  }
  return data;
}

async function downloadAndVerifyArchive(meta, resolvedZip, resolvedExtractDir) {
  if (!meta.download_url) {
    throw new Error(`Missing download_url for batch ${meta.batch_id || 'unknown'}`);
  }
  const fileRes = await fetch(meta.download_url);
  if (!fileRes.ok) {
    throw new Error(`Failed to download corpus archive: ${fileRes.statusText}`);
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
  fs.mkdirSync(path.dirname(resolvedZip), { recursive: true });
  fs.writeFileSync(resolvedZip, buffer);
  try {
    extractZipArchive(resolvedZip, resolvedExtractDir);
  } catch (err) {
    fs.rmSync(resolvedZip, { force: true });
    throw err;
  }
  return buffer.length;
}

function loadSyncedBatchIds() {
  if (!fs.existsSync(stateFile)) return new Set();
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    if (Array.isArray(raw?.synced_batch_ids)) {
      return new Set(raw.synced_batch_ids.filter((id) => typeof id === 'string'));
    }
  } catch {
    // Ignore malformed state file and resync cleanly
  }
  return new Set();
}

function saveSyncedBatchIds(batchSet) {
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  fs.writeFileSync(
    stateFile,
    JSON.stringify({ synced_batch_ids: Array.from(batchSet) }, null, 2)
  );
}

if (syncMode) {
  const seen = loadSyncedBatchIds();
  const resolvedExtractDir = path.resolve(extractDir);
  let cursor = null;
  let downloadedNow = 0;

  while (true) {
    const query = new URLSearchParams({ action: 'list', order: 'asc', limit: '100' });
    if (dataset) query.set('dataset', dataset);
    if (cursor) query.set('cursor', cursor);

    const page = await fetchCliJson(query);
    for (const item of page.archives ?? []) {
      if (!item?.batch_id || seen.has(item.batch_id)) continue;
      const meta = await fetchCliJson(
        new URLSearchParams({ action: 'download', batch_id: item.batch_id })
      );
      const zipTarget = path.resolve(
        path.dirname(path.resolve(outZip)),
        `corpus_${item.batch_id}.zip`
      );
      await downloadAndVerifyArchive(meta, zipTarget, resolvedExtractDir);
      seen.add(item.batch_id);
      saveSyncedBatchIds(seen);
      downloadedNow += 1;
    }

    cursor = page.next_cursor || null;
    if (!cursor) break;
  }

  console.log(
    JSON.stringify(
      {
        synced: true,
        newly_downloaded: downloadedNow,
        total_remembered_batches: seen.size,
        state_file: stateFile,
        extracted_to: extractDir,
      },
      null,
      2
    )
  );
} else {
  const query = new URLSearchParams({ action: 'latest' });
  if (dataset) {
    query.set('dataset', dataset);
  }

  const data = await fetchCliJson(query);
  const resolvedZip = path.resolve(outZip);
  const resolvedExtractDir = path.resolve(extractDir);
  await downloadAndVerifyArchive(data, resolvedZip, resolvedExtractDir);

  console.log(
    JSON.stringify(
      {
        downloaded: true,
        corpus_seq: data.corpus_seq ?? null,
        batch_id: data.batch_id,
        original_filename: data.original_filename,
        file_size_bytes: data.file_size_bytes,
        saved_to: outZip,
        extracted_to: extractDir,
      },
      null,
      2
    )
  );
}
