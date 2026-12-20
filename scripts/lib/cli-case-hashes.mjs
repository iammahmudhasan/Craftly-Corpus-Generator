import fs from 'node:fs';
import { deriveUploadEndpointUrl } from './cli-upload.mjs';

/**
 * Downloads every case hash already on the server (corpus-upload?action=case_hashes) into
 * outFile, one per line, for the batch gate's repeat check:
 *   python3 -I static-suite/r12_batch_gate.py <folder> --prior-hashes <outFile>
 * Any key works, upload-only included; a hash reveals nothing of the case.
 */
export function downloadCaseHashes(opts) {
  return downloadHashList({ ...opts, action: 'case_hashes', label: 'case hashes' });
}

/**
 * Downloads every intake key (corpus-upload?action=intake_hashes; 16 hex digits per case, the
 * repeat key of static-suite/intake_check.py rule D1) into outFile:
 *   PRIOR_HASHES=<outFile> python3 -I static-suite/intake_check.py <folder> report.json
 * The list is the lead's prior-hashes-to-011414.txt plus every archive uploaded since.
 */
export function downloadIntakeHashes(opts) {
  return downloadHashList({ ...opts, action: 'intake_hashes', label: 'intake keys' });
}

async function downloadHashList({ apiUrl, apiKey, outFile, action, label, fetchImpl = fetch, log = () => {} }) {
  const uploadUrl = deriveUploadEndpointUrl(apiUrl);
  const seen = new Set();
  let after = null;
  for (let page = 0; page < 1000; page++) {
    const res = await fetchImpl(`${uploadUrl}?action=${action}`, {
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
    if (!res.ok) throw new Error(`Could not download ${label} (HTTP ${res.status}): ${body.error || 'no detail'}`);
    for (const h of Array.isArray(body.hashes) ? body.hashes : []) seen.add(h);
    log(`[craftly] ${label}: ${seen.size}`);
    if (!body.next_after) break;
    after = body.next_after;
  }
  fs.writeFileSync(outFile, `${Array.from(seen).sort().join('\n')}\n`);
  return { file: outFile, hashes: seen.size };
}
