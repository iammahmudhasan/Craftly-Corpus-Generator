import { buildDeflatedZipBytes } from '../../lib/zipBundle';
import { extractNormalizedZipEntries } from '../../lib/zipContentInspect';
import { R12_FORMAT_VERSION, SHA256_HEX_REGEX } from './r12.constants';
import { isLikelyTextPath, sha256HexBytes } from './r12.textModel';
import { unwrapR12ArchiveMembers } from './r12.toolModel';

/**
 * Deterministically normalizes harmless CRLF (`\r\n`) -> LF (`\n`) line endings in text/CSV entries
 * of an already hash-verified `r12.1-zip/1` archive and updates `manifest.json` SHA-256 digests cleanly.
 * Returns `null` if no CRLF is present or if the original archive fails hash verification.
 */
export async function repairR12CrlfArchiveBytes(raw: Uint8Array): Promise<Uint8Array<ArrayBuffer> | null> {
  const extracted = await extractNormalizedZipEntries(raw, 64 << 20);
  if (!extracted || extracted.size === 0) return null;

  const { members } = unwrapR12ArchiveMembers(extracted);
  const manifestBytes = members.get('manifest.json');
  if (!manifestBytes) return null;

  let manifestText: string;
  try {
    manifestText = new TextDecoder('utf-8', { fatal: true }).decode(manifestBytes);
  } catch {
    return null;
  }
  if (manifestText.startsWith('\uFEFF')) return null;

  let manifest: Record<string, unknown>;
  try {
    const parsed = JSON.parse(manifestText.replace(/\r\n/g, '\n').replace(/\r/g, '\n'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    manifest = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  if (manifest.format_version !== R12_FORMAT_VERSION) return null;

  const hashField =
    manifest.sha256 && typeof manifest.sha256 === 'object' && !Array.isArray(manifest.sha256)
      ? 'sha256'
      : manifest.file_sha256 && typeof manifest.file_sha256 === 'object' && !Array.isArray(manifest.file_sha256)
        ? 'file_sha256'
        : null;
  if (!hashField) return null;
  const hashMap = { ...(manifest[hashField] as Record<string, unknown>) };

  // Verify original manifest hashes BEFORE normalizing CRLF so tampered archives cannot pass
  for (const [entryPath, data] of members.entries()) {
    if (entryPath === 'manifest.json') continue;
    const expected = hashMap[entryPath];
    if (typeof expected !== 'string' || !SHA256_HEX_REGEX.test(expected.toLowerCase())) {
      return null;
    }
    const actual = await sha256HexBytes(data);
    if (actual !== expected.toLowerCase()) {
      return null;
    }
  }

  let changed = false;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const updatedMembers = new Map<string, Uint8Array>();

  for (const [entryPath, data] of members.entries()) {
    if (entryPath === 'manifest.json') continue;
    if (isLikelyTextPath(entryPath) && data.includes(13)) {
      let decoded: string;
      try {
        decoded = decoder.decode(data);
      } catch {
        return null;
      }
      if (decoded.startsWith('\uFEFF')) return null;
      const lfText = decoded.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      const lfBytes = encoder.encode(lfText);
      hashMap[entryPath] = await sha256HexBytes(lfBytes);
      updatedMembers.set(entryPath, lfBytes);
      changed = true;
    } else {
      updatedMembers.set(entryPath, data);
    }
  }

  if (manifestText.includes('\r')) changed = true;
  if (!changed) return null;

  manifest[hashField] = hashMap;
  const newManifestBytes = encoder.encode(JSON.stringify(manifest, null, 2) + '\n');
  updatedMembers.set('manifest.json', newManifestBytes);

  const entries = Array.from(updatedMembers.keys())
    .sort()
    .map((name) => ({ name, bytes: updatedMembers.get(name)! }));
  return await buildDeflatedZipBytes(entries);
}
