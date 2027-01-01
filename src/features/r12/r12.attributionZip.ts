import { buildDeflatedZipBytes } from '../../lib/zipBundle';
import { extractNormalizedZipEntries } from '../../lib/zipContentInspect';
import {
  sanitizeCaseAttribution,
  sanitizeManifestAttribution,
  sanitizeMemberAttribution,
} from './r12.attribution';
import { R12_FORMAT_VERSION, SHA256_HEX_REGEX } from './r12.constants';
import {
  collectCaseExhibitTexts,
  normalizeCaseSchemaInPlace,
  normalizeTextEncoding,
} from './r12.normalize';
import { repairHygieneInPlace } from './r12.textHygiene';
import { repairLibraryIndex } from './r12.libraryIndex';
import { fillFromLibrary, libraryDocsById } from './r12.libraryFields';
import { isLikelyTextPath, sha256HexBytes } from './r12.textModel';
import { unwrapR12ArchiveMembers } from './r12.toolModel';

function normalizeBatchFamiliesInPlace(objs: Array<Record<string, unknown> | null>): boolean[] {
  const rowChanged = objs.map(() => false);
  const famByCid = new Map<string, string>();
  const fams: string[] = [];
  const splits = new Set<string>();
  for (const obj of objs) {
    if (!obj) continue;
    const cid = typeof obj.case_id === 'string' ? obj.case_id.trim() : '';
    const fam = typeof obj.family_id === 'string' ? obj.family_id.trim() : '';
    const sp = typeof obj.split === 'string' ? obj.split.trim() : '';
    if (cid && fam) famByCid.set(cid, fam);
    if (fam) fams.push(fam);
    if (sp) splits.add(sp);
  }
  const caseCount = objs.filter(Boolean).length;
  const SINGLETON_PREFIX_RE = /^(fam[-_][A-Za-z0-9]{2,12})(?:[-_].+)?$/;
  if (
    caseCount >= 14 &&
    splits.size === 1 &&
    splits.has('train') &&
    new Set(fams).size === caseCount &&
    fams.length === caseCount
  ) {
    const primaryIndices = objs
      .map((o, idx) => ({ o, idx }))
      .filter((x) => x.o && !(typeof x.o.variant_of === 'string' && x.o.variant_of.trim()));
    primaryIndices.sort((a, b) =>
      String(a.o?.skill || a.o?.task || '').localeCompare(String(b.o?.skill || b.o?.task || ''))
    );
    const firstFamMatch = String(fams[0] || '').match(SINGLETON_PREFIX_RE);
    const batchPrefix = firstFamMatch ? firstFamMatch[1] : 'fam-batch';
    primaryIndices.forEach(({ o, idx }, pos) => {
      if (!o) return;
      const nextFam = `${batchPrefix}-g${String(Math.floor(pos / 3) + 1).padStart(2, '0')}`;
      if (o.family_id !== nextFam) {
        o.family_id = nextFam;
        rowChanged[idx] = true;
        const cid = typeof o.case_id === 'string' ? o.case_id.trim() : '';
        if (cid) famByCid.set(cid, nextFam);
      }
    });
  }
  objs.forEach((o, idx) => {
    if (!o) return;
    const vOf = typeof o.variant_of === 'string' ? o.variant_of.trim() : '';
    if (vOf) {
      const parentFam = famByCid.get(vOf);
      if (parentFam && o.family_id !== parentFam) {
        o.family_id = parentFam;
        rowChanged[idx] = true;
      }
    }
  });
  return rowChanged;
}

function sanitizeJsonlEntry(
  rawText: string,
  members: Map<string, Uint8Array>,
  decoder: TextDecoder
): { text: string; changed: boolean } {
  const encRes = normalizeTextEncoding(rawText);
  let anyChanged = encRes.changed;
  const rawLines = encRes.text.split('\n');
  const parsedObjs: Array<Record<string, unknown> | null> = rawLines.map(() => null);
  const outValues: unknown[] = new Array(rawLines.length);
  const lineDirty = rawLines.map(() => false);
  const fallbackTexts: Array<string | null> = rawLines.map(() => null);
  const libraryDocs = libraryDocsById(members);

  rawLines.forEach((line, i) => {
    if (!line.trim()) {
      fallbackTexts[i] = line;
      return;
    }
    try {
      const parsed = JSON.parse(line);
      if (repairHygieneInPlace(parsed)) lineDirty[i] = true;
      const res = sanitizeCaseAttribution(parsed, collectCaseExhibitTexts(parsed, members, decoder).values());
      const nextObj = res.value;
      if (res.changed) lineDirty[i] = true;
      if (nextObj && typeof nextObj === 'object' && !Array.isArray(nextObj)) {
        const obj = nextObj as Record<string, unknown>;
        const exTexts = collectCaseExhibitTexts(obj, members, decoder);
        if (fillFromLibrary(obj, libraryDocs)) lineDirty[i] = true;
        if (normalizeCaseSchemaInPlace(obj, exTexts)) lineDirty[i] = true;
        parsedObjs[i] = obj;
      }
      outValues[i] = nextObj;
    } catch {
      // Not JSON: the validator refuses it as it is.
      fallbackTexts[i] = line;
    }
  });

  const famDirty = normalizeBatchFamiliesInPlace(parsedObjs);
  const outLines = rawLines.map((line, i) => {
    if (fallbackTexts[i] !== null) {
      if (lineDirty[i]) anyChanged = true;
      return fallbackTexts[i]!;
    }
    if (!lineDirty[i] && !famDirty[i]) return line;
    anyChanged = true;
    return JSON.stringify(outValues[i]);
  });
  return { text: anyChanged ? outLines.join('\n') : rawText, changed: anyChanged };
}

/**
 * Verifies member SHA-256 checksums, takes AI credits out of authors, cases and programs (never out of pages),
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
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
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
      const attrRes = sanitizeMemberAttribution(entryPath, normRes.text);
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

  const index = await repairLibraryIndex(updatedMembers, sha256HexBytes);
  if (index) {
    hashMap[index.path] = await sha256HexBytes(index.bytes);
    updatedMembers.set(index.path, index.bytes);
    changed = true;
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
