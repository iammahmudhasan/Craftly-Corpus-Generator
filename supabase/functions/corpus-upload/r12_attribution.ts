import { sha256Hex } from './static_worker.ts';
import {
  sanitizeCaseAttribution,
  sanitizeManifestAttribution,
  sanitizeMemberAttribution,
} from './r12_attribution_text.ts';
import { repairHygieneInPlace } from './r12_text_hygiene.ts';
import { repairLibraryIndex } from './r12_library_index.ts';
import { fillFromLibrary, libraryDocsById } from './r12_library_fields.ts';
import {
  collectCaseExhibitTexts,
  normalizeCaseSchemaInPlace,
  normalizeTextEncoding,
} from './r12_normalize.ts';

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

function sanitizeJsonlText(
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
      const nextVal = res.value;
      if (res.changed) lineDirty[i] = true;
      if (nextVal && typeof nextVal === 'object' && !Array.isArray(nextVal)) {
        const obj = nextVal as Record<string, unknown>;
        const exTexts = collectCaseExhibitTexts(obj, members, decoder);
        if (fillFromLibrary(obj, libraryDocs)) lineDirty[i] = true;
        if (normalizeCaseSchemaInPlace(obj, exTexts)) lineDirty[i] = true;
        parsedObjs[i] = obj;
      }
      outValues[i] = nextVal;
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
 * Takes AI credits out of authors, cases and programs (never out of pages) in place and updates sha256 entries.
 */
export async function sanitizeR12AttributionMembers(
  manifest: Record<string, unknown>,
  rawHashMap: Record<string, unknown>,
  members: Map<string, Uint8Array>,
  isLikelyTextPath: (path: string) => boolean
): Promise<boolean> {
  let changed = sanitizeManifestAttribution(manifest);

  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  for (const [entryPath, data] of Array.from(members.entries())) {
    if (entryPath === 'manifest.json' || entryPath === 'cases.jsonl') continue;
    if (!isLikelyTextPath(entryPath)) continue;
    let decoded: string;
    try {
      decoded = decoder.decode(data);
    } catch {
      continue;
    }
    const normRes = normalizeTextEncoding(decoded);
    const attrRes = sanitizeMemberAttribution(entryPath, normRes.text);
    if (normRes.changed || attrRes.changed) {
      const nextBytes = encoder.encode(attrRes.text);
      members.set(entryPath, nextBytes);
      rawHashMap[entryPath] = await sha256Hex(nextBytes);
      changed = true;
    }
  }
  const index = await repairLibraryIndex(members, sha256Hex);
  if (index) {
    members.set(index.path, index.bytes);
    rawHashMap[index.path] = await sha256Hex(index.bytes);
    changed = true;
  }
  const casesBytes = members.get('cases.jsonl');
  if (casesBytes) {
    try {
      const decodedCases = decoder.decode(casesBytes);
      const res = sanitizeJsonlText(decodedCases, members, decoder);
      if (res.changed) {
        const nextBytes = encoder.encode(res.text);
        members.set('cases.jsonl', nextBytes);
        rawHashMap['cases.jsonl'] = await sha256Hex(nextBytes);
        changed = true;
      }
    } catch {
      // Malformed UTF-8 will be rejected cleanly downstream
    }
  }

  return changed;
}
