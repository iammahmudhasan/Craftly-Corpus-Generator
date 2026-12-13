import { buildDeflatedZipBytes } from '../../lib/zipBundle';
import { extractNormalizedZipEntries } from '../../lib/zipContentInspect';
import {
  sanitizeAttributionJsonValue,
  sanitizeAttributionText,
  sanitizeManifestAttribution,
} from './r12.attribution';
import { R12_FORMAT_VERSION, SHA256_HEX_REGEX } from './r12.constants';
import {
  collectCaseExhibitTexts,
  normalizeCaseSchemaInPlace,
  normalizeTextEncoding,
} from './r12.normalize';
import { isLikelyTextPath, sha256HexBytes } from './r12.textModel';
import { unwrapR12ArchiveMembers } from './r12.toolModel';

function sanitizeJsonlEntry(
  rawText: string,
  members: Map<string, Uint8Array>,
  decoder: TextDecoder
): { text: string; changed: boolean } {
  const encRes = normalizeTextEncoding(rawText);
  let anyChanged = encRes.changed;
  const outLines = encRes.text.split('\n').map((line) => {
    if (!line.trim()) return line;
    try {
      const parsed = JSON.parse(line);
      const res = sanitizeAttributionJsonValue(parsed);
      const nextObj = res.value;
      let lineChanged = res.changed;
      if (nextObj && typeof nextObj === 'object' && !Array.isArray(nextObj)) {
        const obj = nextObj as Record<string, unknown>;
        const exTexts = collectCaseExhibitTexts(obj, members, decoder);
        if (normalizeCaseSchemaInPlace(obj, exTexts)) lineChanged = true;
      }
      if (!lineChanged) return line;
      anyChanged = true;
      return JSON.stringify(nextObj);
    } catch {
      const txtRes = sanitizeAttributionText(line);
      if (txtRes.changed) anyChanged = true;
      return txtRes.text;
    }
  });
  return { text: anyChanged ? outLines.join('\n') : rawText, changed: anyChanged };
}

/**
 * Verifies member SHA-256 checksums, strips AI attribution across authors/cases/exhibits/programs,
 * normalizes lossless text/schema synonyms & UTF-8 offsets, updates SHA-256 digests, and rebuilds the ZIP.
 */
export async function sanitizeR12AttributionArchiveBytes(
  raw: Uint8Array,
  preExtracted?: Map<string, Uint8Array> | null
): Promise<Uint8Array<ArrayBuffer> | null> {
  const extracted = preExtracted ?? (await extractNormalizedZipEntries(raw, 64 << 20));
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

  let manifest: Record<string, unknown>;
  try {
    const parsed = JSON.parse(manifestText.replace(/\r\n/g, '\n'));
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

  // Verify member integrity before rewriting any member
  for (const [entryPath, data] of members.entries()) {
    if (entryPath === 'manifest.json') continue;
    const expected = hashMap[entryPath];
    if (typeof expected !== 'string' || !SHA256_HEX_REGEX.test(expected.toLowerCase())) return null;
    if ((await sha256HexBytes(data)) !== expected.toLowerCase()) return null;
  }

  let changed = sanitizeManifestAttribution(manifest);

  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const updatedMembers = new Map<string, Uint8Array>();

  for (const [entryPath, data] of members.entries()) {
    if (entryPath === 'manifest.json' || entryPath === 'cases.jsonl') continue;
    if (isLikelyTextPath(entryPath)) {
      let decoded: string;
      try {
        decoded = decoder.decode(data);
      } catch {
        updatedMembers.set(entryPath, data);
        continue;
      }
      const normRes = normalizeTextEncoding(decoded);
      const attrRes = sanitizeAttributionText(normRes.text);
      if (normRes.changed || attrRes.changed) {
        const nextBytes = encoder.encode(attrRes.text);
        hashMap[entryPath] = await sha256HexBytes(nextBytes);
        updatedMembers.set(entryPath, nextBytes);
        changed = true;
      } else {
        updatedMembers.set(entryPath, data);
      }
    } else {
      updatedMembers.set(entryPath, data);
    }
  }

  const casesData = members.get('cases.jsonl');
  if (casesData) {
    let casesDecoded: string | null = null;
    try {
      casesDecoded = decoder.decode(casesData);
    } catch {
      updatedMembers.set('cases.jsonl', casesData);
    }
    if (casesDecoded !== null) {
      const jsonlRes = sanitizeJsonlEntry(casesDecoded, updatedMembers, decoder);
      if (jsonlRes.changed) {
        const nextBytes = encoder.encode(jsonlRes.text);
        hashMap['cases.jsonl'] = await sha256HexBytes(nextBytes);
        updatedMembers.set('cases.jsonl', nextBytes);
        changed = true;
      } else {
        updatedMembers.set('cases.jsonl', casesData);
      }
    }
  }

  if (!changed) return null;

  manifest[hashField] = hashMap;
  updatedMembers.set('manifest.json', encoder.encode(JSON.stringify(manifest, null, 2) + '\n'));
  const entries = Array.from(updatedMembers.keys())
    .sort()
    .map((name) => ({ name, bytes: updatedMembers.get(name)! }));
  return await buildDeflatedZipBytes(entries);
}
