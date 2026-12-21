import {
  BENCHMARK_MARKERS_REGEX,
  CREATED_DATE_REGEX,
  R12_FORMAT_VERSION,
  R12_MAX_CASES,
  R12_MIN_CASES,
  SAFE_ID_REGEX,
  SHA256_HEX_REGEX,
} from './r12.constants';
import {
  checkNoPadding,
  checkPii,
  decodeStrictText,
  isLikelyTextPath,
  sha256HexBytes,
} from './r12.textModel';
import { extractDeclaredTools, unwrapR12ArchiveMembers } from './r12.toolModel';
import { PLACEHOLDER_RIGHTS_RE } from './r12.grounding';
import { INTAKE_CONTRACT, intakeManifestError } from './r12.intakeContract';
import { MISSING_LICENCE_MESSAGE, manifestLicence } from './r12.intakeTolerance';

export interface ManifestLayoutResult {
  error: string | null;
  batchId: string;
  targetMixTag: string;
  declaredTools: Set<string>;
  members: Map<string, Uint8Array>;
  caseIds: string[];
  parsedCases: Record<string, unknown>[];
  /** The manifest declares contract r12.5-intake/1: every case is held to it. */
  intakeContract: boolean;
}

/** Validates root manifest fields, member SHA-256 digests, cases.jsonl JSONL lines, and layout. */
export async function validateR12ManifestAndLayout(
  rawMembers: Map<string, Uint8Array>,
  options?: { requireCourseCorrection?: boolean }
): Promise<ManifestLayoutResult> {
  const requireCourseCorrection = options?.requireCourseCorrection ?? true;
  const errOut = (error: string): ManifestLayoutResult => ({
    error,
    batchId: '',
    targetMixTag: '',
    declaredTools: new Set(),
    members: rawMembers,
    caseIds: [],
    parsedCases: [],
    intakeContract: false,
  });

  const { members, wrapperPrefix } = unwrapR12ArchiveMembers(rawMembers);

  if (members.has('MANIFEST.json') && !members.has('manifest.json')) {
    return errOut('Legacy V21 format (MANIFEST.json) is no longer accepted — use r12.1-zip/1 (manifest.json + cases.jsonl)');
  }
  if (!members.has('manifest.json')) {
    return errOut('Missing required root file: manifest.json (r12.1-zip/1 format required)');
  }
  if (!members.has('cases.jsonl')) {
    return errOut('Missing required root file: cases.jsonl');
  }

  const manifestDecoded = decodeStrictText(members.get('manifest.json')!, 'manifest.json');
  if (manifestDecoded.defect || manifestDecoded.text === null) {
    return errOut(manifestDecoded.defect || 'Invalid manifest.json encoding');
  }

  let manifest: Record<string, unknown>;
  try {
    const parsed = JSON.parse(manifestDecoded.text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return errOut('manifest.json must be a JSON object');
    }
    manifest = parsed as Record<string, unknown>;
  } catch {
    return errOut('manifest.json is not valid JSON');
  }

  if (manifest.format_version !== R12_FORMAT_VERSION) {
    return errOut(`Unsupported format_version "${String(manifest.format_version ?? '')}" — expected "${R12_FORMAT_VERSION}"`);
  }
  const contractError = intakeManifestError(manifest);
  if (contractError) return errOut(contractError);

  const batchId = typeof manifest.batch_id === 'string' ? manifest.batch_id.trim() : '';
  if (!SAFE_ID_REGEX.test(batchId)) {
    return errOut('manifest.json: invalid or missing batch_id');
  }
  if (wrapperPrefix && wrapperPrefix !== batchId) {
    return errOut(`ZIP outer folder "${wrapperPrefix}" must match manifest.batch_id "${batchId}" (or omit wrapper folder)`);
  }

  const createdRaw =
    typeof manifest.created === 'string' && manifest.created.trim()
      ? manifest.created
      : typeof manifest.created_at === 'string'
        ? manifest.created_at
        : '';
  const created = createdRaw.trim();
  if (!CREATED_DATE_REGEX.test(created)) {
    return errOut('manifest.json: invalid or missing created date (use YYYY-MM-DD or ISO-8601)');
  }

  if (!Array.isArray(manifest.authors) || manifest.authors.length === 0 || manifest.authors.some((a) => typeof a !== 'string' || !a.trim())) {
    return errOut('manifest.json: authors must be a non-empty array of pseudonym strings');
  }

  if (manifest.tools_used !== undefined) {
    if (
      !Array.isArray(manifest.tools_used) ||
      manifest.tools_used.some(
        (t) =>
          !t ||
          typeof t !== 'object' ||
          typeof (t as Record<string, unknown>).name !== 'string' ||
          !(t as Record<string, unknown>).name ||
          typeof (t as Record<string, unknown>).purpose !== 'string' ||
          !(t as Record<string, unknown>).purpose
      )
    ) {
      return errOut('manifest.json: tools_used items must have {name, purpose} strings');
    }
  } else {
    return errOut('manifest.json: missing tools_used array (record consistent tool entries)');
  }

  if (!manifestLicence(manifest as Record<string, unknown>)) {
    return errOut(MISSING_LICENCE_MESSAGE);
  }
  const targetMixTag = typeof manifest.target_mix_tag === 'string' ? manifest.target_mix_tag.trim() : '';
  if (requireCourseCorrection) {
    const rights = typeof manifest.rights_status === 'string' ? manifest.rights_status.trim() : '';
    if (!rights || PLACEHOLDER_RIGHTS_RE.test(rights)) {
      return errOut(
        'manifest.json: rights_status must be filled (not empty or "pending review"; use "cleared_original_work", or "cleared_original_and_open_seed" when a case uses a real page)'
      );
    }
    if (!targetMixTag) {
      return errOut('manifest.json: target_mix_tag is required (use "r12.5-intake")');
    }
    if (
      (manifest.tools_used as Record<string, unknown>[]).some((t) =>
        /^(?:developed\s+by\s+craftly|craftly'?s?\s+development\s+team)/i.test(String(t.name || '').trim())
      )
    ) {
      return errOut(
        'manifest.json: tools_used must name real drafting tool(s) (e.g. "gemini-2.5-pro", "claude-sonnet"), not "Developed by Craftly\'s Development Team"'
      );
    }
  }

  const caseCount = manifest.case_count;
  if (typeof caseCount !== 'number' || !Number.isInteger(caseCount) || caseCount < R12_MIN_CASES || caseCount > R12_MAX_CASES) {
    return errOut(`manifest.json: case_count must be ${R12_MIN_CASES}-${R12_MAX_CASES} cases per zip`);
  }
  if (BENCHMARK_MARKERS_REGEX.test(manifestLicence(manifest as Record<string, unknown>))) {
    return errOut('manifest.json: benchmark dataset licences are forbidden');
  }
  const declaredTools = extractDeclaredTools(manifest);

  const rawHashMap =
    manifest.sha256 && typeof manifest.sha256 === 'object' && !Array.isArray(manifest.sha256)
      ? (manifest.sha256 as Record<string, unknown>)
      : manifest.file_sha256 && typeof manifest.file_sha256 === 'object' && !Array.isArray(manifest.file_sha256)
        ? (manifest.file_sha256 as Record<string, unknown>)
        : null;

  if (!rawHashMap) {
    return errOut('manifest.json: missing sha256 object mapping archive files to SHA-256 hex digests');
  }

  for (const [entryPath, data] of members.entries()) {
    if (entryPath === 'manifest.json') continue;
    const expectedHash = rawHashMap[entryPath];
    if (typeof expectedHash !== 'string' || !SHA256_HEX_REGEX.test(expectedHash.toLowerCase())) {
      return errOut(`manifest.json: missing or invalid sha256 entry for ${entryPath}`);
    }
    const actualHash = await sha256HexBytes(data);
    if (actualHash !== expectedHash.toLowerCase()) {
      return errOut(`manifest.json: sha256 mismatch for ${entryPath}`);
    }
  }
  for (const listedPath of Object.keys(rawHashMap)) {
    if (listedPath !== 'manifest.json' && !members.has(listedPath)) {
      return errOut(`manifest.json: lists sha256 for missing file ${listedPath} (build the manifest last, from the files that are in the ZIP)`);
    }
  }

  const casesDecoded = decodeStrictText(members.get('cases.jsonl')!, 'cases.jsonl');
  if (casesDecoded.defect || casesDecoded.text === null) {
    return errOut(casesDecoded.defect || 'Invalid cases.jsonl encoding');
  }
  const caseLines = casesDecoded.text.split('\n').filter((l) => l.trim().length > 0);
  if (caseLines.length !== caseCount) {
    return errOut(`manifest.json: case_count (${caseCount}) does not match cases.jsonl lines (${caseLines.length})`);
  }

  const caseIds: string[] = [];
  const caseIdSet = new Set<string>();
  const parsedCases: Record<string, unknown>[] = [];

  for (let i = 0; i < caseLines.length; i++) {
    let row: unknown;
    try {
      row = JSON.parse(caseLines[i]);
    } catch {
      return errOut(`cases.jsonl line ${i + 1}: invalid JSON`);
    }
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      return errOut(`cases.jsonl line ${i + 1}: must be a JSON object`);
    }
    const c = row as Record<string, unknown>;
    const cid = typeof c.case_id === 'string' ? c.case_id.trim() : '';
    if (!SAFE_ID_REGEX.test(cid)) {
      return errOut(`cases.jsonl line ${i + 1}: invalid or missing case_id`);
    }
    if (caseIdSet.has(cid)) {
      return errOut(`cases.jsonl: duplicate case_id "${cid}"`);
    }
    caseIdSet.add(cid);
    caseIds.push(cid);
    parsedCases.push(c);
  }

  for (const entryPath of members.keys()) {
    if (
      entryPath === 'manifest.json' ||
      entryPath === 'cases.jsonl' ||
      entryPath === 'scorer_only.jsonl' ||
      entryPath.startsWith('library/') ||
      entryPath.startsWith('scorer/')
    ) {
      continue;
    }
    const parts = entryPath.split('/');
    if (parts.length < 3 || (parts[0] !== 'exhibits' && parts[0] !== 'programs') || !caseIdSet.has(parts[1])) {
      return errOut(`Unexpected file outside r12.1-zip/1 layout: ${entryPath} (no case in cases.jsonl has that id: when you drop a case, delete its files and their lines in manifest.json too)`);
    }
    if (isLikelyTextPath(entryPath)) {
      const dec = decodeStrictText(members.get(entryPath)!, entryPath);
      if (dec.defect) return errOut(dec.defect);
      if (parts[0] === 'exhibits') {
        const padErr = checkNoPadding(dec.text!, entryPath);
        if (padErr) return errOut(padErr);
        const piiErr = checkPii(dec.text!, entryPath);
        if (piiErr) return errOut(piiErr);
      }
    }
  }

  return { error: null, batchId, targetMixTag, declaredTools, members, caseIds, parsedCases, intakeContract: manifest.contract === INTAKE_CONTRACT };
}
