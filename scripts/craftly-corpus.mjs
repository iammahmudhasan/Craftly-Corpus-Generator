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

const query = new URLSearchParams({ action: 'latest' });
if (dataset) {
  query.set('dataset', dataset);
}

const endpoint = `${apiUrl.replace(/\/+$/, '')}?${query.toString()}`;
const res = await fetch(endpoint, {
  headers: { Authorization: `Bearer ${apiKey}` },
});

const data = await res.json();
if (!res.ok || !data.download_url) {
  console.error('CLI fetch failed:', data);
  process.exit(1);
}

const fileRes = await fetch(data.download_url);
if (!fileRes.ok) {
  console.error('Failed to download corpus archive:', fileRes.statusText);
  process.exit(1);
}

const resolvedZip = path.resolve(outZip);
const resolvedExtractDir = path.resolve(extractDir);
const buffer = Buffer.from(await fileRes.arrayBuffer());

fs.mkdirSync(path.dirname(resolvedZip), { recursive: true });
fs.writeFileSync(resolvedZip, buffer);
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
