import fs from 'node:fs';
import { deriveUploadEndpointUrl } from './cli-upload.mjs';

/**
 * Downloads every case hash already on the server (corpus-upload?action=case_hashes) into
 * outFile, one per line, for the batch gate's repeat check:
 *   python3 -I static-suite/r12_batch_gate.py <folder> --prior-hashes <outFile>
 * Any key works, upload-only included; a hash reveals nothing of the case.
 */
export async function downloadCaseHashes({ apiUrl, apiKey, outFile, fetchImpl = fetch, log = () => {} }) {
  const uploadUrl = deriveUploadEndpointUrl(apiUrl);
  const seen = new Set();
  let after = null;
  for (let page = 0; page < 1000; page++) {
    const res = await fetchImpl(`${uploadUrl}?action=case_hashes`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(after === null ? {} : { after }),
    });
    const text = await res.text();
    let body = {};
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      body = { error: text.slice(0, 200) };
    }
    if (!res.ok) throw new Error(`Could not download case hashes (HTTP ${res.status}): ${body.error || 'no detail'}`);
    for (const h of Array.isArray(body.hashes) ? body.hashes : []) seen.add(h);
    log(`[craftly] case hashes: ${seen.size}`);
    if (!body.next_after) break;
    after = body.next_after;
  }
  fs.writeFileSync(outFile, `${Array.from(seen).sort().join('\n')}\n`);
  return { file: outFile, hashes: seen.size };
}
