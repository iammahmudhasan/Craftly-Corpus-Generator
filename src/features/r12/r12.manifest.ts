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
  /** Every problem found, in the order of the file; empty when the archive may go on. */
  errors: string[];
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
  // Problems are collected, so one upload shows all of them; only a file that cannot be read stops the check.
  const errors: string[] = [];
  const errOut = (error: string): ManifestLayoutResult => ({
    errors: [...errors, error],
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
  if (contractError) errors.push(contractError);

  const batchId = typeof manifest.batch_id === 'string' ? manifest.batch_id.trim() : '';
  if (!SAFE_ID_REGEX.test(batchId)) {
    errors.push('manifest.json: invalid or missing batch_id');
  }
  if (wrapperPrefix && wrapperPrefix !== batchId) {
    errors.push(`ZIP outer folder "${wrapperPrefix}" must match manifest.batch_id "${batchId}" (or omit wrapper folder)`);
  }

  const createdRaw =
    typeof manifest.created === 'string' && manifest.created.trim()
      ? manifest.created
      : typeof manifest.created_at === 'string'
        ? manifest.created_at
        : '';
  const created = createdRaw.trim();
  if (!CREATED_DATE_REGEX.test(created)) {
    errors.push('manifest.json: invalid or missing created date (use YYYY-MM-DD or ISO-8601)');
  }

  if (!Array.isArray(manifest.authors) || manifest.authors.length === 0 || manifest.authors.some((a) => typeof a !== 'string' || !a.trim())) {
    errors.push('manifest.json: authors must be a non-empty array of pseudonym strings');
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
      errors.push('manifest.json: tools_used items must have {name, purpose} strings');
    }
  } else {
    errors.push('manifest.json: missing tools_used array (record consistent tool entries)');
  }

  if (!manifestLicence(manifest as Record<string, unknown>)) {
    errors.push(MISSING_LICENCE_MESSAGE);
  }
  const targetMixTag = typeof manifest.target_mix_tag === 'string' ? manifest.target_mix_tag.trim() : '';
  if (requireCourseCorrection) {
    const rights = typeof manifest.rights_status === 'string' ? manifest.rights_status.trim() : '';
    if (!rights || PLACEHOLDER_RIGHTS_RE.test(rights)) {
      errors.push(
        'manifest.json: rights_status must be filled (not empty or "pending review"; use "cleared_original_work", or "cleared_original_and_open_seed" when a case uses a real page)'
      );
    }
    if (!targetMixTag) {
      errors.push('manifest.json: target_mix_tag is required (use "r12.5-intake")');
    }
    if (
      (Array.isArray(manifest.tools_used) ? (manifest.tools_used as (Record<string, unknown> | null)[]) : []).some((t) =>
        /^(?:developed\s+by\s+craftly|craftly'?s?\s+development\s+team)/i.test(String(t?.name || '').trim())
      )
    ) {
      errors.push(
        'manifest.json: tools_used must name real drafting tool(s) (e.g. "gemini-2.5-pro", "claude-sonnet"), not "Developed by Craftly\'s Development Team"'
      );
    }
  }

  const caseCount = manifest.case_count;
  if (typeof caseCount !== 'number' || !Number.isInteger(caseCount) || caseCount < R12_MIN_CASES || caseCount > R12_MAX_CASES) {
    errors.push(`manifest.json: case_count must be ${R12_MIN_CASES}-${R12_MAX_CASES} cases per zip`);
  }
  if (BENCHMARK_MARKERS_REGEX.test(manifestLicence(manifest as Record<string, unknown>))) {
    errors.push('manifest.json: benchmark dataset licences are forbidden');
  }
  const declaredTools = extractDeclaredTools(manifest);

  const rawHashMap =
    manifest.sha256 && typeof manifest.sha256 === 'object' && !Array.isArray(manifest.sha256)
      ? (manifest.sha256 as Record<string, unknown>)
      : manifest.file_sha256 && typeof manifest.file_sha256 === 'object' && !Array.isArray(manifest.file_sha256)
        ? (manifest.file_sha256 as Record<string, unknown>)
        : null;

  if (!rawHashMap) {
    errors.push('manifest.json: missing sha256 object mapping archive files to SHA-256 hex digests');
  }

  for (const [entryPath, data] of rawHashMap ? members.entries() : []) {
    if (entryPath === 'manifest.json') continue;
    const expectedHash = rawHashMap?.[entryPath];
    if (typeof expectedHash !== 'string' || !SHA256_HEX_REGEX.test(expectedHash.toLowerCase())) {
      errors.push(`manifest.json: missing or invalid sha256 entry for ${entryPath}`);
      continue;
    }
    const actualHash = await sha256HexBytes(data);
    if (actualHash !== expectedHash.toLowerCase()) {
      errors.push(`manifest.json: sha256 mismatch for ${entryPath}`);
    }
  }
  for (const listedPath of Object.keys(rawHashMap ?? {})) {
    if (listedPath !== 'manifest.json' && !members.has(listedPath)) {
      errors.push(`manifest.json: lists sha256 for missing file ${listedPath} (build the manifest last, from the files that are in the ZIP)`);
    }
  }

  const casesDecoded = decodeStrictText(members.get('cases.jsonl')!, 'cases.jsonl');
  if (casesDecoded.defect || casesDecoded.text === null) {
    return errOut(casesDecoded.defect || 'Invalid cases.jsonl encoding');
  }
  const caseLines = casesDecoded.text.split('\n').filter((l) => l.trim().length > 0);
  if (caseLines.length !== caseCount) {
    errors.push(`manifest.json: case_count (${caseCount}) does not match cases.jsonl lines (${caseLines.length})`);
  }

  const caseIds: string[] = [];
  const caseIdSet = new Set<string>();
  const parsedCases: Record<string, unknown>[] = [];

  for (let i = 0; i < caseLines.length; i++) {
    let row: unknown;
    try {
      row = JSON.parse(caseLines[i]);
    } catch {
      errors.push(`cases.jsonl line ${i + 1}: invalid JSON`);
      continue;
    }
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      errors.push(`cases.jsonl line ${i + 1}: must be a JSON object`);
      continue;
    }
    const c = row as Record<string, unknown>;
    const cid = typeof c.case_id === 'string' ? c.case_id.trim() : '';
    if (!SAFE_ID_REGEX.test(cid)) {
      errors.push(`cases.jsonl line ${i + 1}: invalid or missing case_id`);
      continue;
    }
    if (caseIdSet.has(cid)) {
      errors.push(`cases.jsonl: duplicate case_id "${cid}"`);
      continue;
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
      errors.push(`Unexpected file outside r12.1-zip/1 layout: ${entryPath} (no case in cases.jsonl has that id: when you drop a case, delete its files and their lines in manifest.json too)`);
      continue;
    }
    if (isLikelyTextPath(entryPath)) {
      const dec = decodeStrictText(members.get(entryPath)!, entryPath);
      if (dec.defect || dec.text === null) {
        errors.push(dec.defect || `${entryPath}: invalid UTF-8`);
        continue;
      }
      if (parts[0] === 'exhibits') {
        const padErr = checkNoPadding(dec.text, entryPath);
        if (padErr) errors.push(padErr);
        const piiErr = checkPii(dec.text, entryPath);
        if (piiErr) errors.push(piiErr);
      }
    }
  }

  return { errors, batchId, targetMixTag, declaredTools, members, caseIds, parsedCases, intakeContract: manifest.contract === INTAKE_CONTRACT };
}
