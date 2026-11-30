import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const apiUrl = process.env.CRAFTLY_CORPUS_URL;
const apiKey = process.env.CRAFTLY_CLI_KEY;
const outZip = process.env.CRAFTLY_OUT_ZIP || './corpus.zip';
const extractDir = process.env.CRAFTLY_EXTRACT_DIR || './corpus_data';

if (!apiUrl || !apiKey) {
  console.error('Set CRAFTLY_CORPUS_URL and CRAFTLY_CLI_KEY in environment.');
  process.exit(1);
}

const endpoint = `${apiUrl.replace(/\/+$/, '')}?action=latest`;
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

const buffer = Buffer.from(await fileRes.arrayBuffer());
fs.mkdirSync(path.dirname(path.resolve(outZip)), { recursive: true });
fs.writeFileSync(outZip, buffer);

fs.mkdirSync(path.resolve(extractDir), { recursive: true });
execSync(`unzip -o "${outZip}" -d "${extractDir}"`, { stdio: 'inherit' });

console.log(
  JSON.stringify(
    {
      downloaded: true,
      batch_id: data.batch_id,
      original_filename: data.original_filename,
      saved_to: outZip,
      extracted_to: extractDir,
    },
    null,
    2
  )
);
