import {
  IntakeError,
  MAX_CRAFTLY_UPLOAD_BYTES,
  buildCanonicalZip,
  computeZipContentSha256,
  readZipMembers,
  sha256Hex,
  type ScreenedArchive,
} from './static_worker.ts';
import { quotedWithDigits, withoutQuotes } from './r12_answer_span.ts';
import {
  inspectCaseToolReasoning,
  validateBatchToolReasoning,
  validateCaseToolReasoning,
} from './r12_reasoning.ts';
import { validateRepoExecutionGrounding, type OrderedToolCallPair } from './r12_repo_grounding.ts';
import {
  checkAntiRepetitionExhibit,
  checkAntiRepetitionOpenSeedMonoculture,
  checkAntiRepetitionPrograms,
  checkExhibitCompressionRatio,
} from './r12_anti_repetition.ts';
import { sanitizeR12AttributionMembers } from './r12_attribution.ts';
import { csvCompanionError } from './r12_csv_companion.ts';
import { findSelfCitationError } from './r12_self_citation.ts';
import { validateCaseRubricItems } from './r12_rubric.ts';
import {
  PLACEHOLDER_RIGHTS_RE,
  type CaseMetaSummary,
  validateBatchCourseMix,
  validateCaseGroundingAndMeta,
} from './r12_grounding.ts';
import {
  type CaseSemanticSignals,
  inspectCaseSemanticSignals,
  validateApproachAndPresentation,
  validateBatchSemanticQuality,
  validateDependentToolChain,
} from './r12_semantics.ts';
import { validateCaseReceiptsDocReadAndNumbers } from './r12_receipts.ts';
import { INTAKE_CONTRACT, intakeManifestError } from './r12_intake_contract.ts';
import { caseShapeKeys } from './r12_case_shape.ts';
import type { CheckerState } from './r12_checker_stamp.ts';
import { newReplayTracker, replaySummary, trackCaseReplay, type ReplaySummary } from './r12_replay_gate.ts';
import { validateCaseAstraAndLibrary, validateLibraryArchiveStore } from './r12_library.ts';
import {
  MISSING_LICENCE_MESSAGE,
  exactMismatchMessage,
  isRoleEmail,
  manifestLicence,
  refusalNeedsExhibit,
  sameExactAnswer,
} from './r12_intake_tolerance.ts';

export const R12_FORMAT_VERSION = 'r12.1-zip/1';
export const R12_MIN_CASES = 10;
export const R12_MAX_CASES = 100;
export const R12_STANDARD_TOOLS = new Set(['web.search', 'web.fetch', 'doc.read', 'doc.write', 'files.write', 'python.run', 'calc', 'search', 'read']);

export const R12_VALID_TASKS = new Set([
  'research.web',
  'documents.read',
  'documents.create',
  'tools.chain',
  'code.write',
  'code.debug',
  'reasoning.math',
  'output.structured',
  'conversation.multiturn',
  'discovery.search',
  'safety.injection',
  'abstain',
]);

export const R12_VALID_LANGUAGES = new Set(['en', 'bn', 'mixed']);
export const R12_VALID_EXHIBIT_KINDS = new Set(['document', 'web_page', 'table', 'log']);
export const R12_VALID_CHECK_TYPES = new Set([
  'exact',
  'number',
  'json_schema',
  'program_tests',
  'citations',
]);
export const R12_VALID_ROLES = new Set(['system', 'user', 'assistant', 'tool']);
const CITATION_REQUIRED_TASKS = new Set(['research.web', 'documents.read']);
// A .csv is quoted as itself; only binary formats need a UTF-8 transcript (CORPUS-NOTE-20DEC).
const DOC_NEEDS_TXT_EXTS = new Set(['.pdf', '.docx', '.xlsx']);
const BENCHMARK_MARKERS_REGEX = /\b(gsm8k|humaneval|mmlu|mbpp|hellaswag)\b/i;
const EX_BRACKET_REGEX = /\[([A-Za-z0-9][A-Za-z0-9._-]{0,63})\]/g;
const TECH_ALNUM_REGEX =
  /\b(?:[A-Za-z][A-Za-z0-9._/-]*\d[A-Za-z0-9._/-]*|\d+(?:\.\d+)?[A-Za-z][A-Za-z0-9._/-]*|(?:HTTP|TLS|SSL|ISO|IEC|IEEE|IS|ASTM|BS|EN|RFC|API|SQL|HS\s*Code|HS|ICD|SKU|PFD|INC|SOP|QC|LOT|PN|SN|REV|CL|Python|Node|React|TypeScript|Postgres|PostgreSQL|MySQL|SQLite|Redis|Docker|exit\s*code|exit_code|exit|status|line|port|tier|phase|step|draft|version|ver|sha|utf|ascii|utc|gmt|v|Section|Part|Clause|Article|Table|Annex|Appendix|Figure|Fig\.?|Form|Rule|Batch|Unit|Zone|Bay|Gate|Slot|Channel|Type|Level|Grade|Stage|Round|Attempt|Retry|Shift|Page|Pages|Row|Col|Column|Sheet|Tab|Box|Rack|Ward|Plot|Sector|No\.?|Ref|Error|Code|pH)\s*[:=#+-]?\s*\d+(?:[.:-]\d+)*)\b/gi;
const DOTTED_TRIPLE_REGEX = /\b\d+(?:\.\d+){2,}\b/g;
const KNOWN_EX_PREFIX_REGEX = /^(?:e\d+|w\d+|doc\d+|ex[-_]?\d+)$/i;

const SAFE_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;
const CREATED_DATE_REGEX = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const PADDING_REGEX = /\badministrative\s+appendix\b/i;
const SAFE_EMAIL_DOMAINS = new Set(['example.com', 'example.org', 'example.net', 'test.local', 'localhost']);
const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;
const BD_MOBILE_REGEX = /(?:\+?88)?01[3-9]\d{8}\b/g;
const NID_LABELED_REGEX = /\b(?:nid|national\s+id|জাতীয়\s*পরিচয়পত্র)\s*[:#-]?\s*\d{10,17}\b/i;
const FENCE_CODE_REGEX = /```[\s\S]*?```|`[^`]*`/g;
const URL_REGEX = /https?:\/\/[^\s"'<>]+/g;
const UUID_REGEX = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const FILE_LINE_REF_REGEX = /\b[A-Za-z0-9._/-]+\.[A-Za-z]{1,6}(?::\d+)+\b/g;
const ISO_DATE_REGEX = /\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?\b/g;
const HMS_TIME_REGEX = /\b\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\b/g;
const JSON_ARRAY_LITERAL_REGEX = /\[\s*(?:\{[\s\S]*?\}|(?:-?\d+(?:\.\d+)?|\[\s*-?\d+(?:\s*,\s*-?\d+)*\s*\])(?:\s*,\s*(?:-?\d+(?:\.\d+)?|\[\s*-?\d+(?:\s*,\s*-?\d+)*\s*\]))+)\s*\]/g;

export interface R12Summary {
  format_version: 'r12.1-zip/1';
  case_count: number;
  tasks: Record<string, number>;
  languages: Record<string, number>;
  difficulties?: Record<string, number>;
  multiturn_10plus: number;
  tools_chain_count: number;
  tools_with_recovery: number;
  noise_cases: number;
  noise_late_correction: number;
  program_test_cases: number;
  long_doc_cases?: number;
  repo_agent_cases?: number;
  total_tool_turns?: number;
  reasoned_tool_turns?: number;
  tool_reasoning_cases?: number;
  repo_grounded_cases?: number;
  frontier_32k_cases?: number;
  multi_exhibit_cases?: number;
  multi_exhibit_2plus_cases?: number;
  grounding_cases?: number;
  receipt_verified_cases?: number;
  presentation_cases?: number;
  explanation_cases?: number;
  assistant_chars?: number;
  tool_chars?: number;
  family_count?: number;
  max_exhibit_chars?: number;
  multi_file_repo_cases?: number;
  max_repo_files?: number;
  open_license_cases?: number;
  unique_system_prompts?: number;
  rubric_cases?: number;
  /** Shape keys per case_id for the templated-work check; the database moves them out (r12.caseShape.ts). */
  shape_keys?: Record<string, number[]>;
  /** Whether corpus_check.py passed exactly these files (r12_checker_stamp.ts); set by the direct upload. */
  checker?: CheckerState;
  replay?: ReplaySummary;
}

export interface ScreenedR12Archive extends ScreenedArchive {
  format_version: 'r12.1-zip/1';
  content_sha256: string | null;
  case_raw_hashes: string[];
  summary: R12Summary;
}

function decodeStrictText(bytes: Uint8Array, label: string): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new IntakeError(`${label}: invalid UTF-8 encoding`);
  }
  if (text.startsWith('\uFEFF')) {
    throw new IntakeError(`${label}: UTF-8 BOM is not allowed`);
  }
  if (text.includes('\r')) {
    throw new IntakeError(`${label}: CRLF line endings found (use LF only)`);
  }
  if (typeof text.normalize === 'function' && text !== text.normalize('NFC')) {
    throw new IntakeError(`${label}: text is not Unicode NFC normalized (Bangla য় ড় ঢ় must be NFC)`);
  }
  return text;
}

function isLikelyTextPath(path: string): boolean {
  const lower = path.toLowerCase();
  return (
    lower.endsWith('.txt') ||
    lower.endsWith('.md') ||
    lower.endsWith('.json') ||
    lower.endsWith('.jsonl') ||
    lower.endsWith('.csv') ||
    lower.endsWith('.tsv') ||
    lower.endsWith('.html') ||
    lower.endsWith('.htm') ||
    lower.endsWith('.xml') ||
    lower.endsWith('.py') ||
    lower.endsWith('.js') ||
    lower.endsWith('.ts') ||
    lower.endsWith('.log') ||
    lower.endsWith('.yaml') ||
    lower.endsWith('.yml')
  );
}

function assertNoPii(text: string, label: string): void {
  for (const match of text.matchAll(EMAIL_REGEX)) {
    const domain = String(match[1] || '').toLowerCase();
    if (!SAFE_EMAIL_DOMAINS.has(domain) && !domain.endsWith('.example') && !domain.endsWith('.test') && !isRoleEmail(match[0])) {
      throw new IntakeError(`${label}: possible personal email (${match[0]}) — remove real personal data`);
    }
  }
  for (const match of text.matchAll(BD_MOBILE_REGEX)) {
    const digits = match[0].replace(/^\+?88/, '');
    if (!/^01[3-9]0{7,8}$/.test(digits) && digits !== '01700000000' && digits !== '01800000000') {
      throw new IntakeError(`${label}: possible personal phone number (${match[0]}) — use anonymized placeholders`);
    }
  }
  if (NID_LABELED_REGEX.test(text)) {
    throw new IntakeError(`${label}: possible personal ID / NID number — remove real personal data`);
  }
}

function assertNoPadding(text: string, label: string): void {
  if (PADDING_REGEX.test(text)) {
    throw new IntakeError(`${label}: contains forbidden "Administrative appendix" template padding`);
  }
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length >= 80 && /[A-Za-z\u0980-\u09FF]/.test(l) && !/^[=_\-*~#|+:\s]+$/.test(l));
  if (lines.length >= 6) {
    const freq = new Map<string, number>();
    for (const l of lines) {
      const n = (freq.get(l) ?? 0) + 1;
      if (n >= 6) {
        throw new IntakeError(`${label}: repeated templated boilerplate lines detected`);
      }
      freq.set(l, n);
    }
  }
}

function isExampleUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return (
      host.endsWith('.example') ||
      host === 'example.com' ||
      host === 'example.org' ||
      host === 'example.net' ||
      host.endsWith('.example.com') ||
      host.endsWith('.example.org') ||
      host.endsWith('.example.net')
    );
  } catch {
    return false;
  }
}

function extractDeclaredTools(manifest: Record<string, unknown>): Set<string> {
  const out = new Set<string>();
  for (const key of ['tools', 'declared_tools', 'custom_tools']) {
    const raw = manifest[key];
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const k of Object.keys(raw as Record<string, unknown>)) {
        if (k.trim()) out.add(k.trim());
      }
    } else if (Array.isArray(raw)) {
      for (const item of raw) {
        if (typeof item === 'string' && item.trim()) out.add(item.trim());
        else if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).name === 'string') {
          const n = String((item as Record<string, unknown>).name).trim();
          if (n) out.add(n);
        }
      }
    }
  }
  return out;
}

function extractNumericCandidates(val: unknown): number[] {
  if (typeof val === 'number') return Number.isFinite(val) ? [val] : [];
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    const rec = val as Record<string, unknown>;
    for (const k of ['value', 'answer', 'total', 'result', 'amount', 'expected']) {
      if (k in rec) {
        const inner = extractNumericCandidates(rec[k]);
        if (inner.length > 0) return inner;
      }
    }
    return [];
  }
  if (typeof val !== 'string') return [];
  const bnMap = '০১২৩৪৫৬৭৮৯';
  const cleaned = val
    .replace(EX_BRACKET_REGEX, ' ')
    .replace(/[\u09E6-\u09EF]/g, (ch) => String(bnMap.indexOf(ch)))
    .replace(/,/g, '')
    .trim();
  if (!cleaned) return [];
  if (/^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(cleaned)) {
    const direct = Number(cleaned);
    return Number.isFinite(direct) ? [direct] : [];
  }
  const matches = cleaned.match(/[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g);
  if (!matches) return [];
  return matches.map((m) => Number(m)).filter((n) => Number.isFinite(n));
}

function assertValidStandardToolCall(
  cid: string,
  name: string,
  args: unknown,
  declaredTools: Set<string>
): void {
  if (!R12_STANDARD_TOOLS.has(name) && !declaredTools.has(name)) {
    throw new IntakeError(
      `Case ${cid}: undeclared tool "${name}" (use standard web.search/web.fetch/doc.read/doc.write/python.run/calc or declare in manifest.json)`
    );
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new IntakeError(`Case ${cid}: tool "${name}" arguments must be a JSON object`);
  }
  const a = args as Record<string, unknown>;
  if ((name === 'web.search' || name === 'search') && (typeof a.query !== 'string' || !a.query.trim())) {
    throw new IntakeError(`Case ${cid}: ${name} requires string "query"`);
  }
  if (name === 'web.fetch' && (typeof a.url !== 'string' || !a.url.trim())) {
    throw new IntakeError(`Case ${cid}: web.fetch requires string "url"`);
  }
  if (name === 'doc.read' && (typeof a.exhibit_id !== 'string' || !a.exhibit_id.trim())) {
    throw new IntakeError(`Case ${cid}: doc.read requires string "exhibit_id"`);
  }
  if (
    name === 'read' &&
    (typeof a.doc_id !== 'string' || !a.doc_id.trim()) &&
    (typeof a.exhibit_id !== 'string' || !a.exhibit_id.trim())
  ) {
    throw new IntakeError(`Case ${cid}: read requires string "doc_id" or "exhibit_id"`);
  }
  if (name === 'python.run') {
    if (typeof a.code !== 'string' || !a.code.trim()) {
      throw new IntakeError(`Case ${cid}: python.run requires non-empty string "code"`);
    }
    if (/^\s*(?:python3?|pytest|pip3?)\s+/i.test(a.code)) {
      throw new IntakeError(
        `Case ${cid}: python.run expects Python source code, not a shell command — use shell.run or import unittest`
      );
    }
    if (/cwd\s*=\s*['"]programs\//.test(a.code)) {
      throw new IntakeError(`Case ${cid}: python.run must not hardcode cwd="programs/..." (runs inside the case directory directly)`);
    }
    if (/\{cid\}/.test(a.code) && !/\bcid\s*=/.test(a.code)) {
      throw new IntakeError(`Case ${cid}: python.run contains unexpanded "{cid}" placeholder without defining cid`);
    }
  }
  if (name === 'calc' && (typeof a.expression !== 'string' || !a.expression.trim())) {
    throw new IntakeError(`Case ${cid}: calc requires string "expression"`);
  }
}

const TOOL_FAIL_REGEX = /(error|failed|fail\b|exception|traceback|assertionerror|zerodivisionerror|exit[_\s=:]+[1-9]|"exit_code"\s*:\s*[1-9])/i;

function isToolResultFailure(content: string): boolean {
  try {
    const parsed = JSON.parse(content);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const rec = parsed as Record<string, unknown>;
      if (typeof rec.exit_code === 'number') return rec.exit_code !== 0;
      if ('error' in rec && rec.error) return true;
      if (rec.valid === false) return true;
    }
  } catch {
    // plain text fallback
  }
  const hasExplicitNonZero =
    /\bexit(?:_?code)?[_\s=:]+[1-9]/i.test(content) ||
    /\bFAILED\s*\(/i.test(content) ||
    /Traceback\s*\(most recent call last\)/i.test(content);
  if (!hasExplicitNonZero && (/\bexit(?:_?code)?[_\s=:]+0\b/i.test(content) || /(?:^|\r?\n)OK(?:\s*\(exit(?:_?code)?[_\s=:]+0\))?\s*$/m.test(content))) {
    return false;
  }
  return TOOL_FAIL_REGEX.test(content);
}

function assertRepoEditDebugLoop(
  cid: string,
  task: string,
  callEvents: Array<{ name: string; content: string }>
): void {
  if (task !== 'code.debug') return;
  const firstEditIdx = callEvents.findIndex((e) => e.name === 'file.edit');
  if (firstEditIdx === -1) return;
  const lastEditIdx = callEvents.map((e) => e.name).lastIndexOf('file.edit');
  const hadPreEditFailure = callEvents
    .slice(0, firstEditIdx)
    .some((e) => (e.name === 'shell.run' || e.name === 'python.run') && isToolResultFailure(e.content));
  if (!hadPreEditFailure) {
    throw new IntakeError(
      `Case ${cid}: code.debug with file.edit must first run shell.run/python.run showing the failing test/error before editing`
    );
  }
  const hadPostEditPass = callEvents
    .slice(lastEditIdx + 1)
    .some((e) => (e.name === 'shell.run' || e.name === 'python.run') && !isToolResultFailure(e.content) && e.content.trim().length > 0);
  if (!hadPostEditPass) {
    throw new IntakeError(
      `Case ${cid}: code.debug with file.edit must re-run shell.run/python.run after the final edit and confirm passing tests`
    );
  }
}

function stripJsonObjectsFromText(text: string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') return ' ';
    } catch {
      // Fall through
    }
  }
  if (!text.includes('{')) return text;
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] === '{') {
      let k = i + 1;
      while (k < text.length && /\s/.test(text[k])) k++;
      if (k < text.length && (text[k] === '"' || text[k] === '}')) {
        let depth = 0;
        let inStr = false;
        let escaped = false;
        let matchedEnd = -1;
        for (let j = i; j < text.length; j++) {
          const ch = text[j];
          if (inStr) {
            if (escaped) escaped = false;
            else if (ch === '\\') escaped = true;
            else if (ch === '"') inStr = false;
          } else {
            if (ch === '"') inStr = true;
            else if (ch === '{') depth++;
            else if (ch === '}') {
              depth--;
              if (depth === 0) {
                matchedEnd = j;
                break;
              }
            }
          }
        }
        if (matchedEnd !== -1) {
          try {
            const parsed = JSON.parse(text.slice(i, matchedEnd + 1));
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              out.push(' ');
              i = matchedEnd + 1;
              continue;
            }
          } catch {
            // Not valid JSON
          }
        }
      }
    }
    out.push(text[i]);
    i++;
  }
  return out.join('');
}

function assertConsistentDigits(proseSegments: string[], language: string, caseId: string): void {
  if (language === 'mixed') return;
  const prose = proseSegments
    .map((s) =>
      stripJsonObjectsFromText(s)
        .replace(FENCE_CODE_REGEX, ' ')
        .replace(JSON_ARRAY_LITERAL_REGEX, ' ')
        .replace(URL_REGEX, ' ')
        .replace(UUID_REGEX, ' ')
        .replace(FILE_LINE_REF_REGEX, ' ')
        .replace(ISO_DATE_REGEX, ' ')
        .replace(HMS_TIME_REGEX, ' ')
        .replace(EX_BRACKET_REGEX, ' ')
        .replace(TECH_ALNUM_REGEX, ' ')
        .replace(DOTTED_TRIPLE_REGEX, ' ')
    )
    .join(' ');
  const bnMatch = prose.match(/[\u09E6-\u09EF]+/);
  const asciiMatch = prose.match(/[0-9]+(?:\.[0-9]+)?/);
  if (bnMatch && asciiMatch) {
    throw new IntakeError(
      `Case ${caseId}: inconsistent numerals in prose (mixes Bangla "${bnMatch[0]}" and Western "${asciiMatch[0]}")`
    );
  }
}

function validateSimpleJsonSchema(value: unknown, schema: Record<string, unknown>, path = '$'): string | null {
  const expectedType = schema.type;
  if (typeof expectedType === 'string') {
    if (expectedType === 'object' && (typeof value !== 'object' || value === null || Array.isArray(value))) {
      return `${path} expected object`;
    }
    if (expectedType === 'array' && !Array.isArray(value)) return `${path} expected array`;
    if (expectedType === 'string' && typeof value !== 'string') return `${path} expected string`;
    if (expectedType === 'number' && typeof value !== 'number') return `${path} expected number`;
    if (expectedType === 'integer' && (typeof value !== 'number' || !Number.isInteger(value))) {
      return `${path} expected integer`;
    }
    if (expectedType === 'boolean' && typeof value !== 'boolean') return `${path} expected boolean`;
  }
  if (Array.isArray(schema.enum) && !schema.enum.some((e) => JSON.stringify(e) === JSON.stringify(value))) {
    return `${path} value not in enum`;
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const rec = value as Record<string, unknown>;
    if (Array.isArray(schema.required)) {
      for (const reqKey of schema.required) {
        if (typeof reqKey === 'string' && !(reqKey in rec)) {
          return `${path}.${reqKey} missing required field`;
        }
      }
    }
    if (schema.properties && typeof schema.properties === 'object' && !Array.isArray(schema.properties)) {
      const props = schema.properties as Record<string, Record<string, unknown>>;
      for (const [k, propSchema] of Object.entries(props)) {
        if (k in rec && propSchema && typeof propSchema === 'object') {
          const err = validateSimpleJsonSchema(rec[k], propSchema, `${path}.${k}`);
          if (err) return err;
        }
      }
    }
  }
  if (Array.isArray(value) && schema.items && typeof schema.items === 'object' && !Array.isArray(schema.items)) {
    const itemSchema = schema.items as Record<string, unknown>;
    for (let idx = 0; idx < value.length; idx++) {
      const err = validateSimpleJsonSchema(value[idx], itemSchema, `${path}[${idx}]`);
      if (err) return err;
    }
  }
  return null;
}

function unwrapR12Members(rawMembers: Map<string, Uint8Array>): {
  members: Map<string, Uint8Array>;
  wrapperPrefix: string | null;
} {
  if (rawMembers.has('manifest.json') || rawMembers.has('MANIFEST.json')) {
    return { members: rawMembers, wrapperPrefix: null };
  }
  const candidates = Array.from(rawMembers.keys()).filter((k) => k.endsWith('/manifest.json'));
  if (candidates.length === 1) {
    const prefix = candidates[0].slice(0, -'manifest.json'.length);
    if (Array.from(rawMembers.keys()).every((k) => k.startsWith(prefix))) {
      const unwrapped = new Map<string, Uint8Array>();
      for (const [k, v] of rawMembers.entries()) {
        unwrapped.set(k.slice(prefix.length), v);
      }
      return { members: unwrapped, wrapperPrefix: prefix.replace(/\/+$/, '') };
    }
  }
  return { members: rawMembers, wrapperPrefix: null };
}

export async function isR12ArchiveBytes(rawBytes: Uint8Array, maxBytes = MAX_CRAFTLY_UPLOAD_BYTES): Promise<boolean> {
  try {
    const { members } = await readZipMembers(rawBytes, maxBytes, { requireV21Roots: false });
    const unwrapped = unwrapR12Members(members);
    return unwrapped.members.has('manifest.json') || unwrapped.members.has('cases.jsonl');
  } catch {
    return false;
  }
}

/**
 * Cheap identity of an archive without running the gate: the manifest's batch_id
 * (r12 `manifest.json` or legacy `MANIFEST.json`) and the member-content hash.
 * Lets recovery tell a re-zipped or edited copy of an archive already in the corpus
 * from a genuinely new one, even when it no longer passes today's gate.
 */
export async function readArchiveIdentity(
  rawBytes: Uint8Array,
  maxBytes = MAX_CRAFTLY_UPLOAD_BYTES
): Promise<{ batch_id: string | null; content_sha256: string | null }> {
  let batchId: string | null = null;
  try {
    const { members: rawMembers } = await readZipMembers(rawBytes, maxBytes, { requireV21Roots: false });
    const { members } = unwrapR12Members(rawMembers);
    const manifestBytes = members.get('manifest.json') ?? members.get('MANIFEST.json');
    if (manifestBytes) {
      const parsed = JSON.parse(new TextDecoder().decode(manifestBytes).replace(/^\uFEFF/, ''));
      const raw = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>).batch_id : null;
      if (typeof raw === 'string' && raw.trim()) batchId = raw.trim().slice(0, 200);
    }
  } catch {
    batchId = null;
  }
  const contentSha = await computeZipContentSha256(rawBytes, maxBytes).catch(() => null);
  return { batch_id: batchId, content_sha256: contentSha };
}

export async function screenR12Archive(
  rawBytes: Uint8Array,
  maxUploadBytes: number = MAX_CRAFTLY_UPLOAD_BYTES,
  options?: {
    requireToolReasoning?: boolean;
    requireRepoGrounding?: boolean;
    requireCourseCorrection?: boolean;
    /** Apply the rules in force at this time (ms); the server re-screen passes the upload time. */
    rulesAt?: number;
  }
): Promise<ScreenedR12Archive> {
  const requireToolReasoning = options?.requireToolReasoning ?? true;
  const requireRepoGrounding = options?.requireRepoGrounding ?? true;
  const requireCourseCorrection = options?.requireCourseCorrection ?? true;
  const { members: rawMembers, events } = await readZipMembers(rawBytes, maxUploadBytes, {
    requireV21Roots: false,
  });
  const { members, wrapperPrefix } = unwrapR12Members(rawMembers);

  if (members.has('MANIFEST.json') && !members.has('manifest.json')) {
    throw new IntakeError('Legacy V21 format (MANIFEST.json) is no longer accepted — use r12.1-zip/1 (manifest.json + cases.jsonl)');
  }
  if (!members.has('manifest.json')) {
    throw new IntakeError('Missing required root file: manifest.json (r12.1-zip/1 format required)');
  }
  if (!members.has('cases.jsonl')) {
    throw new IntakeError('Missing required root file: cases.jsonl');
  }

  const rawManifestBytes = members.get('manifest.json')!;
  let manifestText: string;
  try {
    manifestText = new TextDecoder('utf-8', { fatal: true }).decode(rawManifestBytes);
  } catch {
    throw new IntakeError('manifest.json: invalid UTF-8 encoding');
  }
  if (manifestText.startsWith('\uFEFF')) {
    throw new IntakeError('manifest.json: UTF-8 BOM is not allowed');
  }
  let manifest: Record<string, unknown>;
  try {
    const parsed = JSON.parse(manifestText.replace(/\r\n/g, '\n').replace(/\r/g, '\n'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('not object');
    }
    manifest = parsed as Record<string, unknown>;
  } catch {
    throw new IntakeError('manifest.json is not valid JSON');
  }

  if (manifest.format_version !== R12_FORMAT_VERSION) {
    throw new IntakeError(`Unsupported format_version "${String(manifest.format_version ?? '')}" — expected "${R12_FORMAT_VERSION}"`);
  }
  const contractError = intakeManifestError(manifest);
  if (contractError) throw new IntakeError(contractError);
  const intakeContract = manifest.contract === INTAKE_CONTRACT;

  const batchId = typeof manifest.batch_id === 'string' ? manifest.batch_id.trim() : '';
  if (!SAFE_ID_REGEX.test(batchId)) {
    throw new IntakeError('manifest.json: invalid or missing batch_id');
  }
  if (wrapperPrefix && wrapperPrefix !== batchId) {
    throw new IntakeError(`ZIP outer folder "${wrapperPrefix}" must match manifest.batch_id "${batchId}"`);
  }

  const createdRaw =
    typeof manifest.created === 'string' && manifest.created.trim()
      ? manifest.created
      : typeof manifest.created_at === 'string'
        ? manifest.created_at
        : '';
  const created = createdRaw.trim();
  if (!CREATED_DATE_REGEX.test(created)) {
    throw new IntakeError('manifest.json: invalid or missing created date');
  }
  if (!Array.isArray(manifest.authors) || manifest.authors.length === 0 || manifest.authors.some((a) => typeof a !== 'string' || !a.trim())) {
    throw new IntakeError('manifest.json: authors must be a non-empty array of pseudonym strings');
  }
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
    throw new IntakeError('manifest.json: tools_used items must have {name, purpose} strings');
  }
  if (!manifestLicence(manifest as Record<string, unknown>)) {
    throw new IntakeError(MISSING_LICENCE_MESSAGE);
  }
  const targetMixTag = typeof manifest.target_mix_tag === 'string' ? manifest.target_mix_tag.trim() : '';
  if (requireCourseCorrection) {
    const rightsStatus = typeof manifest.rights_status === 'string' ? manifest.rights_status.trim() : '';
    if (!rightsStatus || PLACEHOLDER_RIGHTS_RE.test(rightsStatus)) {
      throw new IntakeError(
        'manifest.json: rights_status must be filled (not empty or "pending review"; use "cleared_original_work", or "cleared_original_and_open_seed" when a case uses a real page)'
      );
    }
    if (!targetMixTag) {
      throw new IntakeError('manifest.json: target_mix_tag is required (use "r12.5-intake")');
    }
    if (
      (manifest.tools_used as Record<string, unknown>[]).some((t) =>
        /^(?:developed\s+by\s+craftly|craftly'?s?\s+development\s+team)/i.test(String(t.name || '').trim())
      )
    ) {
      throw new IntakeError(
        'manifest.json: tools_used must name real drafting tool(s) (e.g. "gemini-2.5-pro", "claude-sonnet"), not "Developed by Craftly\'s Development Team"'
      );
    }
  }
  const caseCount = manifest.case_count;
  if (typeof caseCount !== 'number' || !Number.isInteger(caseCount) || caseCount < R12_MIN_CASES || caseCount > R12_MAX_CASES) {
    throw new IntakeError(`manifest.json: case_count must be ${R12_MIN_CASES}-${R12_MAX_CASES} cases per zip`);
  }
  if (BENCHMARK_MARKERS_REGEX.test(manifestLicence(manifest as Record<string, unknown>))) {
    throw new IntakeError('manifest.json: benchmark dataset licences are forbidden');
  }
  const declaredTools = extractDeclaredTools(manifest);

  const rawHashMap =
    manifest.sha256 && typeof manifest.sha256 === 'object' && !Array.isArray(manifest.sha256)
      ? (manifest.sha256 as Record<string, unknown>)
      : manifest.file_sha256 && typeof manifest.file_sha256 === 'object' && !Array.isArray(manifest.file_sha256)
        ? (manifest.file_sha256 as Record<string, unknown>)
        : null;
  if (!rawHashMap) {
    throw new IntakeError('manifest.json: missing sha256 object mapping archive files to digests');
  }

  for (const [entryPath, data] of members.entries()) {
    if (entryPath === 'manifest.json') continue;
    const expectedHash = rawHashMap[entryPath];
    if (typeof expectedHash !== 'string' || !SHA256_HEX_REGEX.test(expectedHash.toLowerCase())) {
      throw new IntakeError(`manifest.json: missing or invalid sha256 entry for ${entryPath}`);
    }
    const actualHash = await sha256Hex(data);
    if (actualHash !== expectedHash.toLowerCase()) {
      throw new IntakeError(`manifest.json: sha256 mismatch for ${entryPath}`);
    }
  }
  for (const listedPath of Object.keys(rawHashMap)) {
    if (listedPath !== 'manifest.json' && !members.has(listedPath)) {
      throw new IntakeError(`manifest.json: lists sha256 for missing file ${listedPath} (build the manifest last, from the files that are in the ZIP)`);
    }
  }

  // Deterministically normalize harmless CRLF (\r\n) -> LF (\n) in text/CSV entries (after verifying original SHA-256)
  let repairedRawBytes: Uint8Array = rawBytes;
  let repairedAnyCrlf = manifestText.includes('\r');
  const crlfEncoder = new TextEncoder();
  const crlfDecoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  for (const [entryPath, data] of Array.from(members.entries())) {
    if (entryPath === 'manifest.json') continue;
    if (isLikelyTextPath(entryPath) && data.includes(13)) {
      let decoded: string;
      try {
        decoded = crlfDecoder.decode(data);
      } catch {
        throw new IntakeError(`${entryPath}: invalid UTF-8 encoding`);
      }
      // Strip a BOM together with CRLF so offsets match the stored bytes.
      const lfText = (decoded.startsWith('\uFEFF') ? decoded.slice(1) : decoded).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      const lfBytes = crlfEncoder.encode(lfText);
      members.set(entryPath, lfBytes);
      rawHashMap[entryPath] = await sha256Hex(lfBytes);
      repairedAnyCrlf = true;
    }
  }
  const sanitizedAttribution = await sanitizeR12AttributionMembers(
    manifest,
    rawHashMap,
    members,
    isLikelyTextPath
  );
  if (repairedAnyCrlf || sanitizedAttribution) {
    const cleanManifestBytes = crlfEncoder.encode(JSON.stringify(manifest, null, 2) + '\n');
    members.set('manifest.json', cleanManifestBytes);
    repairedRawBytes = await buildCanonicalZip(members);
    if (repairedRawBytes.length > maxUploadBytes) {
      throw new IntakeError(`ZIP size ${repairedRawBytes.length} bytes exceeds ${maxUploadBytes}-byte limit`);
    }
  }

  const casesText = decodeStrictText(members.get('cases.jsonl')!, 'cases.jsonl');
  const caseLines = casesText.split('\n').filter((l) => l.trim().length > 0);
  if (caseLines.length !== caseCount) {
    throw new IntakeError(`manifest.json: case_count (${caseCount}) does not match cases.jsonl lines (${caseLines.length})`);
  }

  const parsedCases: Record<string, unknown>[] = [];
  const caseIdSet = new Set<string>();
  for (let i = 0; i < caseLines.length; i++) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(caseLines[i]);
    } catch {
      throw new IntakeError(`cases.jsonl line ${i + 1}: invalid JSON`);
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new IntakeError(`cases.jsonl line ${i + 1}: must be a JSON object`);
    }
    const c = parsed as Record<string, unknown>;
    const cid = typeof c.case_id === 'string' ? c.case_id.trim() : '';
    if (!SAFE_ID_REGEX.test(cid)) {
      throw new IntakeError(`cases.jsonl line ${i + 1}: invalid or missing case_id`);
    }
    if (caseIdSet.has(cid)) {
      throw new IntakeError(`cases.jsonl: duplicate case_id "${cid}"`);
    }
    caseIdSet.add(cid);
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
      throw new IntakeError(`Unexpected file outside r12.1-zip/1 layout: ${entryPath} (no case in cases.jsonl has that id: when you drop a case, delete its files and their lines in manifest.json too)`);
    }
    if (isLikelyTextPath(entryPath)) {
      const txt = decodeStrictText(members.get(entryPath)!, entryPath);
      if (parts[0] === 'exhibits') {
        assertNoPadding(txt, entryPath);
        assertNoPii(txt, entryPath);
      }
    }
  }
  const libCheck = await validateLibraryArchiveStore(members, {
    decodeStrictText,
    assertNoPadding,
    assertNoPii,
    isLikelyTextPath,
  });
  if (libCheck.error) throw new IntakeError(libCheck.error);

  const tasks: Record<string, number> = {};
  const languages: Record<string, number> = {};
  const difficulties: Record<string, number> = {};
  let multiturn10Plus = 0;
  let toolsChainCount = 0;
  let toolsWithRecovery = 0;
  let noiseCases = 0;
  let noiseLateCorrection = 0;
  let programTestCases = 0;
  let longDocCases = 0;
  let repoAgentCases = 0;
  let repoGroundedCases = 0;
  let frontier32kCases = 0;
  let multiExhibitCases = 0;
  let multiExhibit2PlusCases = 0;
  let groundingCases = 0;
  let receiptVerifiedCases = 0;
  let presentationCases = 0;
  let explanationCases = 0;
  let assistantChars = 0;
  let toolChars = 0;
  const replay = newReplayTracker();
  const uniqueFamilies = new Set<string>();
  const caseMetas: CaseMetaSummary[] = [];
  const semanticSignals: CaseSemanticSignals[] = [];
  let maxExhibitChars = 0;
  let multiFileRepoCases = 0;
  let maxRepoFiles = 0;
  let openLicenseCases = 0;
  let rubricCases = 0;
  const uniqueSystemPrompts = new Set<string>();
  let totalToolTurns = 0;
  let reasonedToolTurns = 0;
  let toolReasoningCases = 0;
  const caseRawHashes: string[] = [];
  const openWebUrls: string[] = [];
  const projections: ScreenedArchive['cases'] = [];

  for (const c of parsedCases) {
    const cid = String(c.case_id).trim();
    const task = typeof c.task === 'string' ? c.task.trim() : '';
    if (!R12_VALID_TASKS.has(task)) throw new IntakeError(`Case ${cid}: invalid task "${task}"`);
    tasks[task] = (tasks[task] ?? 0) + 1;

    const language = typeof c.language === 'string' ? c.language.trim() : '';
    if (!R12_VALID_LANGUAGES.has(language)) throw new IntakeError(`Case ${cid}: invalid language`);
    languages[language] = (languages[language] ?? 0) + 1;

    const difficulty = c.difficulty;
    if (typeof difficulty !== 'number' || !Number.isInteger(difficulty) || difficulty < 1 || difficulty > 5) {
      throw new IntakeError(`Case ${cid}: difficulty must be integer 1-5`);
    }
    const dKey = String(difficulty);
    difficulties[dKey] = (difficulties[dKey] ?? 0) + 1;
    if (c.variant_of !== null && c.variant_of !== undefined) {
      if (typeof c.variant_of !== 'string' || !SAFE_ID_REGEX.test(c.variant_of.trim()) || c.variant_of.trim() === cid) {
        throw new IntakeError(`Case ${cid}: variant_of must be null or another valid case_id`);
      }
    }

    if (!Array.isArray(c.messages) || c.messages.length === 0) {
      throw new IntakeError(`Case ${cid}: messages must be non-empty array`);
    }

    const proseSegments: string[] = [];
    let hasToolCall = false;
    let hasToolFailureMsg = false;
    let hasRepoAgentTool = false;
    const toolCallsById = new Map<string, { name: string; arguments: Record<string, unknown> }>();
    const toolResults: Array<{ id: string; content: string }> = [];
    const orderedCallEvents: Array<{ name: string; content: string }> = [];
    const orderedCallPairs: OrderedToolCallPair[] = [];
    let lastAssistantText = '';

    for (let mi = 0; mi < c.messages.length; mi++) {
      const m = c.messages[mi] as Record<string, unknown>;
      if (!m || typeof m !== 'object' || !R12_VALID_ROLES.has(String(m.role || ''))) {
        throw new IntakeError(`Case ${cid}: invalid message role at ${mi}`);
      }
      if (typeof m.content !== 'string' && !(m.role === 'assistant' && Array.isArray(m.tool_calls))) {
        throw new IntakeError(`Case ${cid}: message ${mi} missing content string`);
      }
      if (typeof m.content === 'string') {
        assertNoPii(m.content, `Case ${cid} message[${mi}]`);
        if (BENCHMARK_MARKERS_REGEX.test(m.content)) {
          throw new IntakeError(`Case ${cid}: benchmark source reference forbidden`);
        }
        if (m.role === 'user' || m.role === 'assistant') {
          proseSegments.push(m.content);
          if (m.role === 'assistant' && m.content.trim()) {
            lastAssistantText = m.content;
          }
        } else if (m.role === 'system' && m.content.trim()) {
          uniqueSystemPrompts.add(m.content.trim().slice(0, 80));
        }
        if (m.role === 'tool' && /(error|failed|exception|timeout|retry|not found|not_found|blocked|unavailable)/i.test(m.content)) {
          hasToolFailureMsg = true;
        }
      }
      if (m.reasoning_content !== undefined && m.reasoning_content !== null) {
        if (typeof m.reasoning_content !== 'string') {
          throw new IntakeError(`Case ${cid}: message ${mi} reasoning_content must be string`);
        }
        assertNoPii(m.reasoning_content, `Case ${cid} message[${mi}].reasoning_content`);
        if (BENCHMARK_MARKERS_REGEX.test(m.reasoning_content)) {
          throw new IntakeError(`Case ${cid}: benchmark source reference forbidden`);
        }
        if (m.role === 'assistant') proseSegments.push(m.reasoning_content);
      }
      if (m.tool_calls !== undefined) {
        if (!Array.isArray(m.tool_calls)) throw new IntakeError(`Case ${cid}: tool_calls must be array`);
        for (const tc of m.tool_calls as Record<string, unknown>[]) {
          if (!tc || typeof tc !== 'object' || typeof tc.id !== 'string' || typeof tc.name !== 'string') {
            throw new IntakeError(`Case ${cid}: invalid tool_call entry in message ${mi}`);
          }
          assertValidStandardToolCall(cid, tc.name, tc.arguments, declaredTools);
          toolCallsById.set(tc.id, { name: tc.name, arguments: tc.arguments as Record<string, unknown> });
          if (tc.name === 'repo.search' || tc.name === 'file.read' || tc.name === 'file.edit' || tc.name === 'shell.run') {
            hasRepoAgentTool = true;
          }
          hasToolCall = true;
        }
      }
      if (m.role === 'tool') {
        if (typeof m.tool_call_id !== 'string' || !m.tool_call_id.trim()) {
          throw new IntakeError(`Case ${cid}: tool message ${mi} missing tool_call_id`);
        }
        if (typeof m.content === 'string') {
          toolResults.push({ id: m.tool_call_id.trim(), content: m.content });
          const matchedTc = toolCallsById.get(m.tool_call_id.trim());
          if (matchedTc) {
            orderedCallEvents.push({ name: matchedTc.name, content: m.content });
            orderedCallPairs.push({ name: matchedTc.name, arguments: matchedTc.arguments, resultContent: m.content });
          }
        }
      }
    }

    if (hasRepoAgentTool) repoAgentCases += 1;
    assertRepoEditDebugLoop(cid, task, orderedCallEvents);

    const repoGround = validateRepoExecutionGrounding(cid, task, orderedCallPairs, members);
    if (repoGround.isGrounded) repoGroundedCases += 1;
    if (requireRepoGrounding && repoGround.error) throw new IntakeError(repoGround.error);

    const caseReasoning = inspectCaseToolReasoning(c.messages);
    totalToolTurns += caseReasoning.turnCount;
    reasonedToolTurns += caseReasoning.reasonedTurnCount;
    if (caseReasoning.reasonedTurnCount > 0) toolReasoningCases += 1;
    if (requireToolReasoning) {
      const reasoningErr = validateCaseToolReasoning(cid, task, caseReasoning);
      if (reasoningErr) throw new IntakeError(reasoningErr);
    }

    const convTurns = c.messages.filter(
      (m) => (m as Record<string, unknown>).role === 'user' || (m as Record<string, unknown>).role === 'assistant'
    ).length;
    if (task === 'conversation.multiturn' && convTurns >= 10) multiturn10Plus += 1;
    if (task === 'tools.chain') {
      if (!hasToolCall) throw new IntakeError(`Case ${cid}: tools.chain must include tool_calls`);
      toolsChainCount += 1;
      if (hasToolFailureMsg) toolsWithRecovery += 1;
    }

    if (!Array.isArray(c.exhibits)) throw new IntakeError(`Case ${cid}: exhibits must be an array`);
    if ((task === 'safety.injection' || (task === 'abstain' && refusalNeedsExhibit(c))) && c.exhibits.length === 0) {
      throw new IntakeError(`Case ${cid}: task "${task}" requires at least one exhibit`);
    }
    const exhibitTexts = new Map<string, string>();
    const exhibitUrls = new Map<string, string>();
    const exhibitHashes: string[] = [];
    let hasLongDocExhibit = false;
    const userTurnCount = Math.max(
      1,
      c.messages.filter((m) => (m as Record<string, unknown>)?.role === 'user').length
    );

    for (const exRaw of c.exhibits) {
      if (!exRaw || typeof exRaw !== 'object') throw new IntakeError(`Case ${cid}: invalid exhibit`);
      const ex = exRaw as Record<string, unknown>;
      const exId = typeof ex.exhibit_id === 'string' ? ex.exhibit_id.trim() : '';
      const kind = typeof ex.kind === 'string' ? ex.kind.trim() : '';
      const libDocId = typeof ex.doc_id === 'string' ? ex.doc_id.trim() : '';
      const libEntry = libDocId ? libCheck.store.docsById.get(libDocId) : undefined;
      if (libDocId && !libEntry) {
        throw new IntakeError(`Case ${cid}: exhibit "${exId}" references unknown library doc_id "${libDocId}"`);
      }
      const ownPath = typeof ex.path === 'string' ? ex.path.trim() : '';
      // A doc_id exhibit is read from the shared library when its own path is not shipped.
      const exPath = (libEntry && !members.has(ownPath) ? libEntry.path : ownPath || libEntry?.path) || '';
      if (!SAFE_ID_REGEX.test(exId)) throw new IntakeError(`Case ${cid}: invalid exhibit_id`);
      if (exhibitTexts.has(exId)) throw new IntakeError(`Case ${cid}: duplicate exhibit_id "${exId}"`);
      if (!R12_VALID_EXHIBIT_KINDS.has(kind)) throw new IntakeError(`Case ${cid}: invalid exhibit kind "${kind}"`);
      if (!libEntry && (!exPath.startsWith(`exhibits/${cid}/`) || !members.has(exPath))) {
        throw new IntakeError(`Case ${cid}: exhibit missing at ${exPath}`);
      }
      if (libEntry && (!members.has(exPath) || !(exPath.startsWith('library/') || exPath.startsWith(`exhibits/${cid}/`)))) {
        throw new IntakeError(`Case ${cid}: library exhibit "${exId}" missing file at ${exPath}`);
      }
      if (
        ex.first_visible_turn !== null &&
        (typeof ex.first_visible_turn !== 'number' ||
        !Number.isInteger(ex.first_visible_turn) ||
        ex.first_visible_turn < 1 ||
        ex.first_visible_turn > userTurnCount)
      ) {
        throw new IntakeError(`Case ${cid}: exhibit "${exId}" needs first_visible_turn null or an integer in 1..${userTurnCount}`);
      }
      const srcUrl = (typeof ex.source_url === 'string' && ex.source_url.trim() ? ex.source_url.trim() : libEntry?.source_url) || null;
      const effLicence = typeof ex.licence === 'string' && ex.licence.trim() ? ex.licence.trim() : libEntry?.licence || '';
      const effRetr = typeof ex.retrieved_at === 'string' && ex.retrieved_at.trim() ? ex.retrieved_at.trim() : libEntry?.first_public_at || '';
      if (srcUrl && !effLicence && ex.invented !== true) {
        throw new IntakeError(`Case ${cid}: exhibit "${exId}" has source_url without licence`);
      }
      if (srcUrl && BENCHMARK_MARKERS_REGEX.test(srcUrl)) {
        throw new IntakeError(`Case ${cid}: exhibit "${exId}" references forbidden benchmark URL`);
      }
      const isInvented = ex.invented === true;
      if (isInvented && srcUrl && !isExampleUrl(srcUrl)) {
        throw new IntakeError(`Case ${cid}: invented exhibit "${exId}" URL must use .example domain`);
      }
      if (!isInvented) {
        if (srcUrl && isExampleUrl(srcUrl)) {
          throw new IntakeError(`Case ${cid}: .example exhibit "${exId}" must set invented: true`);
        }
        if (!srcUrl || !effRetr || !effLicence) {
          throw new IntakeError(`Case ${cid}: non-invented exhibit "${exId}" requires source_url, retrieved_at, and licence`);
        }
      }

      const exBytes = members.get(exPath)!;
      exhibitHashes.push(await sha256Hex(exBytes));
      if (srcUrl) exhibitUrls.set(srcUrl, exId);

      const dotIdx = exPath.lastIndexOf('.');
      const ext = dotIdx >= 0 ? exPath.slice(dotIdx).toLowerCase() : '';
      const allowedPrefix = libEntry ? 'library/' : `exhibits/${cid}/`;
      if (DOC_NEEDS_TXT_EXTS.has(ext)) {
        const txtCand = typeof ex.text_path === 'string' ? ex.text_path.trim() : '';
        const stemTxt = exPath.replace(/\.[^.]+$/, '.txt');
        const appendTxt = `${exPath}.txt`;
        const chosenTxt = [txtCand, stemTxt, appendTxt].find(
          (p) => p && p.startsWith(allowedPrefix) && members.has(p)
        );
        if (!chosenTxt) {
          throw new IntakeError(`Case ${cid}: exhibit "${exId}" (${ext}) requires a companion UTF-8 .txt file`);
        }
        try {
          const decoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(members.get(chosenTxt)!);
          if (decoded.startsWith('\uFEFF')) throw new IntakeError(`${chosenTxt}: UTF-8 BOM is not allowed`);
          const repErr =
            checkAntiRepetitionExhibit(cid, exId, decoded, '.txt', !isInvented) ??
            (await checkExhibitCompressionRatio(cid, exId, new TextEncoder().encode(decoded)));
          if (repErr) throw new IntakeError(repErr);
          exhibitTexts.set(exId, decoded);
          if (decoded.length >= 15000 || (decoded.match(/\[Page\s+\d+\]|^===\s*Page\s+\d+/gim)?.length ?? 0) >= 40) {
            hasLongDocExhibit = true;
          }
        } catch (err) {
          if (err instanceof IntakeError) throw err;
          throw new IntakeError(`Case ${cid}: companion file "${chosenTxt}" is not valid UTF-8`);
        }
      } else {
        try {
          const txt = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(exBytes);
          if (txt.startsWith('\uFEFF')) throw new IntakeError(`${exPath}: UTF-8 BOM is not allowed`);
          const csvErr = ext === '.csv' ? csvCompanionError(cid, exId, exPath, ex.text_path, allowedPrefix, txt, members) : null;
          if (csvErr) throw new IntakeError(csvErr);
          const repErr =
            checkAntiRepetitionExhibit(cid, exId, txt, ext, !isInvented) ??
            (await checkExhibitCompressionRatio(cid, exId, exBytes));
          if (repErr) throw new IntakeError(repErr);
          exhibitTexts.set(exId, txt);
          if (txt.length >= 15000 || (txt.match(/\[Page\s+\d+\]|^===\s*Page\s+\d+/gim)?.length ?? 0) >= 40) {
            hasLongDocExhibit = true;
          }
        } catch (err) {
          if (err instanceof IntakeError) throw err;
          exhibitTexts.set(exId, '');
        }
      }
    }
    if (Array.isArray(c.library_refs)) {
      for (const ref of c.library_refs) {
        const docId =
          typeof ref === 'string'
            ? ref.trim()
            : ref && typeof ref === 'object' && typeof (ref as Record<string, unknown>).doc_id === 'string'
              ? String((ref as Record<string, unknown>).doc_id).trim()
              : '';
        if (docId && !exhibitTexts.has(docId) && libCheck.store.docTexts.has(docId)) {
          exhibitTexts.set(docId, libCheck.store.docTexts.get(docId)!);
        }
      }
    }
    if (hasLongDocExhibit) longDocCases += 1;
    let caseExhibitChars = 0;
    let caseMaxPages = 0;
    for (const exText of exhibitTexts.values()) {
      caseExhibitChars += exText.length;
      const pgCnt = exText.match(/\[Page\s+\d+\]|^===\s*Page\s+\d+/gim)?.length ?? 0;
      if (pgCnt > caseMaxPages) caseMaxPages = pgCnt;
    }
    if (caseExhibitChars > maxExhibitChars) maxExhibitChars = caseExhibitChars;
    if (caseExhibitChars >= 90_000 || caseMaxPages >= 100) frontier32kCases += 1;
    if (c.exhibits.length >= 3) multiExhibitCases += 1;
    if (c.exhibits.length >= 2) multiExhibit2PlusCases += 1;
    let caseProgFiles = 0;
    const progPrefixCount = `programs/${cid}/`;
    for (const k of members.keys()) {
      if (k.startsWith(progPrefixCount)) caseProgFiles += 1;
    }
    if (caseProgFiles > maxRepoFiles) maxRepoFiles = caseProgFiles;
    if (caseProgFiles >= 15) multiFileRepoCases += 1;
    const progRepErr = checkAntiRepetitionPrograms(cid, members);
    if (progRepErr) throw new IntakeError(progRepErr);
    for (const ex of c.exhibits as Record<string, unknown>[]) {
      if (ex && ex.invented === false && typeof ex.source_url === 'string' && ex.source_url.trim()) {
        openWebUrls.push(ex.source_url.trim());
      }
    }
    if (
      (c.exhibits as Record<string, unknown>[]).some(
        (ex) =>
          ex &&
          ex.invented === false &&
          typeof ex.licence === 'string' &&
          ex.licence.trim().length > 0 &&
          ex.licence.trim().toLowerCase() !== 'craftly-team'
      )
    ) {
      openLicenseCases += 1;
    }

    for (const { id: tcId, content: tContent } of toolResults) {
      const tc = toolCallsById.get(tcId);
      if (!tc) continue;
      let isErrJson = false;
      let parsedT: unknown = null;
      try {
        parsedT = JSON.parse(tContent);
        if (parsedT && typeof parsedT === 'object' && !Array.isArray(parsedT) && 'error' in (parsedT as Record<string, unknown>)) {
          isErrJson = true;
        }
      } catch {
        parsedT = null;
      }
      if (isErrJson) continue;
      // An empty return ("", [], {} or {"results": []}; intake status "none") found nothing to match.
      const trimmedT = tContent.trim();
      const parsedVals = parsedT && typeof parsedT === 'object' && !Array.isArray(parsedT) ? Object.values(parsedT as Record<string, unknown>) : [];
      if (trimmedT === '' || trimmedT === '[]' || trimmedT === '{}' || (parsedVals.length === 1 && Array.isArray(parsedVals[0]) && parsedVals[0].length === 0)) continue;
      if (tc.name === 'doc.read') {
        const targetEx = String(tc.arguments.exhibit_id ?? '').trim();
        const exTxt = exhibitTexts.get(targetEx);
        if (exTxt === undefined) throw new IntakeError(`Case ${cid}: doc.read references unknown exhibit_id "${targetEx}"`);
        if (exTxt && tContent.trim() && !exTxt.includes(tContent.trim())) {
          throw new IntakeError(`Case ${cid}: doc.read result does not match exhibit "${targetEx}"`);
        }
      } else if (tc.name === 'read') {
        const targetDoc = String(tc.arguments.doc_id ?? tc.arguments.exhibit_id ?? '').trim();
        const docTxt = libCheck.store.docTexts.get(targetDoc) ?? exhibitTexts.get(targetDoc);
        if (docTxt === undefined) throw new IntakeError(`Case ${cid}: read references unknown doc_id/exhibit_id "${targetDoc}"`);
        if (docTxt && tContent.trim() && !docTxt.includes(tContent.trim())) {
          throw new IntakeError(`Case ${cid}: read result does not match document "${targetDoc}"`);
        }
      } else if (tc.name === 'search') {
        const listVal = Array.isArray(parsedT)
          ? parsedT
          : parsedT && typeof parsedT === 'object' && Array.isArray((parsedT as Record<string, unknown>).results)
            ? ((parsedT as Record<string, unknown>).results as unknown[])
            : null;
        if (!listVal) {
          throw new IntakeError(`Case ${cid}: search tool result must be JSON array or {results: [...]}`);
        }
      } else if (tc.name === 'web.fetch') {
        const targetUrl = String(tc.arguments.url ?? '').trim();
        const mappedEx = exhibitUrls.get(targetUrl);
        if (!mappedEx) throw new IntakeError(`Case ${cid}: web.fetch URL "${targetUrl}" missing from exhibits`);
        const exTxt = exhibitTexts.get(mappedEx) ?? '';
        if (exTxt && tContent.trim() && !exTxt.includes(tContent.trim())) {
          throw new IntakeError(`Case ${cid}: web.fetch result does not match exhibit "${mappedEx}"`);
        }
      } else if (tc.name === 'web.search') {
        if (
          !Array.isArray(parsedT) ||
          parsedT.some(
            (item) =>
              !item ||
              typeof item !== 'object' ||
              !('title' in item) ||
              !('url' in item) ||
              !('snippet' in item)
          )
        ) {
          throw new IntakeError(`Case ${cid}: web.search tool result must be list of {title,url,snippet}`);
        }
      }
    }

    if (task === 'discovery.search') {
      const prob = c.problem as Record<string, unknown> | undefined;
      const scorerRec = libCheck.store.scorerByCaseId.get(cid);
      const bestKnown = prob?.best_known ?? scorerRec?.best_known;
      const srcBest = prob?.source_of_best_known ?? scorerRec?.source_of_best_known;
      if (
        !prob ||
        typeof prob !== 'object' ||
        typeof prob.statement !== 'string' ||
        !prob.statement.trim() ||
        (prob.score_direction !== 'min' && prob.score_direction !== 'max') ||
        bestKnown === undefined ||
        bestKnown === null ||
        typeof srcBest !== 'string'
      ) {
        throw new IntakeError(`Case ${cid}: discovery.search requires valid problem object`);
      }
      const checkerPath = typeof c.checker === 'string' ? c.checker.trim() : '';
      if (!checkerPath.startsWith(`programs/${cid}/`) || !members.has(checkerPath)) {
        throw new IntakeError(`Case ${cid}: discovery.search checker missing under programs/${cid}/`);
      }
      if (!Array.isArray(c.attempts) || c.attempts.length === 0) {
        throw new IntakeError(`Case ${cid}: discovery.search requires non-empty attempts array`);
      }
      for (let ai = 0; ai < c.attempts.length; ai++) {
        const att = c.attempts[ai] as Record<string, unknown>;
        const isInvalidAtt =
          att?.invalid === true || att?.feasible === false || att?.verdict === 'invalid' || att?.verdict === 'infeasible';
        if (
          !att ||
          typeof att !== 'object' ||
          (!('score' in att) && !isInvalidAtt) ||
          typeof att.verdict !== 'string' ||
          (typeof att.program !== 'string' && typeof att.proposal !== 'string')
        ) {
          throw new IntakeError(`Case ${cid}: discovery.search attempts[${ai}] must have {program, score, verdict}`);
        }
        if (typeof att.program === 'string' && att.program.startsWith('programs/') && !members.has(att.program)) {
          throw new IntakeError(`Case ${cid}: discovery.search attempts[${ai}] missing file ${att.program}`);
        }
      }
    }
    const astraErr = await validateCaseAstraAndLibrary({
      cid,
      task,
      caseRecord: c,
      members,
      exhibitTexts,
      libraryStore: libCheck.store,
    });
    if (astraErr) throw new IntakeError(astraErr);

    if (c.answer === undefined || c.answer === null) throw new IntakeError(`Case ${cid}: missing answer`);

    if (!c.check || typeof c.check !== 'object' || Array.isArray(c.check)) {
      throw new IntakeError(`Case ${cid}: missing check object`);
    }
    const chk = c.check as Record<string, unknown>;
    const chkType = typeof chk.type === 'string' ? chk.type.trim() : '';
    if (!R12_VALID_CHECK_TYPES.has(chkType)) throw new IntakeError(`Case ${cid}: invalid check.type "${chkType}"`);

    if (typeof c.answer === 'string' && task !== 'output.structured' && chkType !== 'json_schema') {
      proseSegments.push(c.answer);
    }
    const quotes = quotedWithDigits(c, exhibitTexts);
    assertConsistentDigits(proseSegments.map((s) => withoutQuotes(s, quotes)), language, cid);

    if (chkType === 'program_tests') {
      const hasProg = Array.from(members.keys()).some((p) => p.startsWith(`programs/${cid}/`));
      if (!hasProg) throw new IntakeError(`Case ${cid}: program_tests requires files under programs/${cid}/`);
      programTestCases += 1;
    } else if (chkType === 'json_schema') {
      let parsedAns: unknown = c.answer;
      if (typeof parsedAns === 'string') {
        try {
          parsedAns = JSON.parse(parsedAns);
        } catch {
          throw new IntakeError(`Case ${cid}: json_schema requires JSON-valid answer`);
        }
      }
      if (chk.schema && typeof chk.schema === 'object' && !Array.isArray(chk.schema)) {
        const schemaErr = validateSimpleJsonSchema(parsedAns, chk.schema as Record<string, unknown>);
        if (schemaErr) throw new IntakeError(`Case ${cid}: answer failed check.schema (${schemaErr})`);
      }
    } else if (chkType === 'number') {
      const candidates = extractNumericCandidates(c.answer);
      if (candidates.length === 0) throw new IntakeError(`Case ${cid}: check.type="number" requires numeric answer`);
      const rawExp = chk.value !== undefined ? chk.value : chk.expected;
      const expCandidates = rawExp !== undefined ? extractNumericCandidates(rawExp) : [];
      if (expCandidates.length > 0) {
        const expNum = expCandidates[0];
        const baseTol = typeof chk.tolerance === 'number' ? chk.tolerance : 1e-6;
        const tol =
          task === 'discovery.search' ? Math.min(baseTol, Math.max(1e-6, Math.abs(expNum) * 1e-6)) : baseTol;
        if (!candidates.some((cand) => Math.abs(cand - expNum) <= tol)) {
          throw new IntakeError(`Case ${cid}: numeric answer (${candidates[0]}) != expected (${expNum})`);
        }
      }
    } else if (chkType === 'exact') {
      const expVal = chk.expected !== undefined ? chk.expected : chk.value;
      if (expVal !== undefined && !sameExactAnswer(c.answer, expVal)) {
        throw new IntakeError(exactMismatchMessage(cid, c.answer, expVal));
      }
    }

    if (task === 'documents.create') {
      const slidesArr = Array.isArray(c.slides) ? (c.slides as Record<string, unknown>[]) : [];
      const slidesText = slidesArr
        .map((s, idx) => {
          const title = typeof s?.title === 'string' ? s.title : '';
          const bullets = Array.isArray(s?.bullets) ? s.bullets.map(String).join('\n') : '';
          return `Slide ${idx + 1}: ${title}\n${title}\n${bullets}`;
        })
        .join('\n');
      const allAsst = Array.isArray(c.messages)
        ? (c.messages as Record<string, unknown>[])
            .filter((m) => m.role === 'assistant' && typeof m.content === 'string')
            .map((m) => m.content as string)
            .join('\n')
        : lastAssistantText;
      const haystack = `${String(c.answer)}\n${allAsst}\n${slidesText}\n${Array.from(exhibitTexts.values()).join('\n')}`;
      const norm = (s: string) =>
        s
          .replace(/[*_`#]+/g, '')
          .replace(/[\u2013\u2014:-]+/g, ' ')
          .replace(/\s+/g, ' ')
          .toLowerCase();
      const normHaystack = norm(haystack);
      for (const reqKey of ['required_elements', 'contains', 'headings', 'values', 'cells']) {
        const reqList = chk[reqKey];
        if (Array.isArray(reqList)) {
          for (const item of reqList) {
            if (typeof item !== 'string') continue;
            const stripped = item.replace(/^(?:Slide|Step|স্লাইড|ধাপ)\s*[-#:]?\s*[\d০-৯]+\s*[:—–.-]\s*/i, '').trim();
            const found =
              haystack.includes(item) ||
              normHaystack.includes(norm(item)) ||
              (stripped.length >= 6 && normHaystack.includes(norm(stripped)));
            if (!found) {
              throw new IntakeError(`Case ${cid}: documents.create missing required element "${item}"`);
            }
          }
        }
      }
    }

    const rubricCheck = validateCaseRubricItems(
      cid,
      c,
      chk,
      `${String(c.answer)}\n${lastAssistantText}`,
      task === 'documents.create' ? Array.from(exhibitTexts.values()).join('\n') : ''
    );
    if (rubricCheck.error) throw new IntakeError(rubricCheck.error);
    if (rubricCheck.hasRubric) rubricCases += 1;

    if (!Array.isArray(c.citations)) throw new IntakeError(`Case ${cid}: citations must be an array`);
    if (CITATION_REQUIRED_TASKS.has(task) && c.citations.length === 0) {
      throw new IntakeError(`Case ${cid}: task "${task}" requires at least one verbatim citation`);
    }
    const deliverableExIds = new Set<string>();
    for (const rawEx of c.exhibits as Record<string, unknown>[]) {
      const exId = typeof rawEx?.exhibit_id === 'string' ? rawEx.exhibit_id.trim() : '';
      if (
        exId &&
        (rawEx?.role === 'deliverable' ||
          rawEx?.source_role === 'deliverable' ||
          rawEx?.kind === 'deliverable' ||
          rawEx?.is_deliverable === true)
      ) {
        deliverableExIds.add(exId);
      }
    }
    const selfCitationErr = findSelfCitationError(cid, c, deliverableExIds);
    if (selfCitationErr) throw new IntakeError(selfCitationErr);
    const citedExIds = new Set<string>();
    for (let ci = 0; ci < c.citations.length; ci++) {
      const cit = c.citations[ci] as Record<string, unknown>;
      if (!cit || typeof cit !== 'object') throw new IntakeError(`Case ${cid}: invalid citation ${ci}`);
      const exId = typeof cit.exhibit_id === 'string' ? cit.exhibit_id.trim() : '';
      const quote = typeof cit.quote === 'string' ? cit.quote : '';
      const claim = typeof cit.claim === 'string' ? cit.claim.trim() : '';
      if (!claim || !quote) throw new IntakeError(`Case ${cid}: citation ${ci} missing claim or quote`);
      if (task === 'documents.create' && deliverableExIds.has(exId)) {
        throw new IntakeError(`Case ${cid}: documents.create citation ${ci} must cite a source exhibit, not deliverable "${exId}"`);
      }
      const exTxt = exhibitTexts.get(exId);
      if (exTxt === undefined) throw new IntakeError(`Case ${cid}: citation ${ci} unknown exhibit_id "${exId}"`);
      if (!exTxt.includes(quote)) {
        throw new IntakeError(`Case ${cid}: citation ${ci} quote not found verbatim in exhibit "${exId}"`);
      }
      citedExIds.add(exId);
    }

    const strippedAssistant = lastAssistantText.replace(FENCE_CODE_REGEX, ' ');
    for (const m of strippedAssistant.matchAll(EX_BRACKET_REGEX)) {
      const tok = m[1];
      if (exhibitTexts.has(tok)) {
        if (!citedExIds.has(tok)) {
          throw new IntakeError(`Case ${cid}: inline bracket [${tok}] must also appear in citations`);
        }
      } else if (c.exhibits.length > 0 && KNOWN_EX_PREFIX_REGEX.test(tok)) {
        throw new IntakeError(`Case ${cid}: inline bracket [${tok}] references unknown exhibit_id`);
      }
    }

    if (chkType === 'citations') {
      if (Array.isArray(chk.required)) {
        for (const reqId of chk.required) {
          if (typeof reqId !== 'string' || !citedExIds.has(reqId)) {
            throw new IntakeError(`Case ${cid}: check.required exhibit "${String(reqId)}" missing from citations`);
          }
          if (!lastAssistantText.includes(`[${reqId}]`) && !String(c.answer).includes(`[${reqId}]`)) {
            throw new IntakeError(`Case ${cid}: check.required exhibit "[${reqId}]" missing in assistant answer`);
          }
        }
      }
      if (Array.isArray(chk.contains)) {
        const combined = `${String(c.answer)}\n${lastAssistantText}`;
        for (const needle of chk.contains) {
          if (typeof needle === 'string' && !combined.includes(needle)) {
            throw new IntakeError(`Case ${cid}: answer missing check.contains substring "${needle}"`);
          }
        }
      }
    }

    if (c.noise !== undefined) {
      if (!Array.isArray(c.noise)) throw new IntakeError(`Case ${cid}: noise must be an array`);
      if (c.noise.length > 0) {
        noiseCases += 1;
        let hasRel = false;
        for (let ni = 0; ni < c.noise.length; ni++) {
          const nItem = c.noise[ni] as Record<string, unknown>;
          if (!nItem || typeof nItem !== 'object' || typeof nItem.relevant !== 'boolean') {
            throw new IntakeError(`Case ${cid}: noise[${ni}] must include boolean relevant`);
          }
          const nExId = typeof nItem.exhibit_id === 'string' ? nItem.exhibit_id.trim() : '';
          const nQuote = typeof nItem.quote === 'string' ? nItem.quote : '';
          const exTxt = exhibitTexts.get(nExId);
          if (exTxt === undefined || !nQuote || !exTxt.includes(nQuote)) {
            throw new IntakeError(`Case ${cid}: noise[${ni}] quote not found in exhibit "${nExId}"`);
          }
          if (nItem.relevant) hasRel = true;
        }
        if (hasRel) noiseLateCorrection += 1;
      }
    }

    if (requireCourseCorrection) {
      const gmRes = validateCaseGroundingAndMeta(cid, c, exhibitTexts, lastAssistantText, intakeContract, options?.rulesAt ?? Date.now());
      if (gmRes.error || !gmRes.meta) {
        throw new IntakeError(gmRes.error || `Case ${cid}: invalid grounding metadata`);
      }
      const recRes = await validateCaseReceiptsDocReadAndNumbers(
        cid,
        task,
        c.messages as Record<string, unknown>[],
        exhibitTexts,
        c.answer,
        lastAssistantText,
        members
      );
      if (recRes.error) throw new IntakeError(recRes.error);
      const replayErr = trackCaseReplay(replay, cid, task, c, exhibitTexts, options?.rulesAt ?? Date.now());
      if (replayErr) throw new IntakeError(replayErr);
      const chainErr = validateDependentToolChain(cid, task, c.messages as Record<string, unknown>[]);
      if (chainErr) throw new IntakeError(chainErr);
      const appPresErr = validateApproachAndPresentation(cid, c, lastAssistantText, exhibitTexts);
      if (appPresErr) throw new IntakeError(appPresErr);
      semanticSignals.push(inspectCaseSemanticSignals(c, exhibitTexts, lastAssistantText));
      if (gmRes.meta.hasGrounding) groundingCases += 1;
      if (recRes.hasReceipt) receiptVerifiedCases += 1;
      if (gmRes.meta.skill === 'presentation') presentationCases += 1;
      else if (gmRes.meta.skill === 'explanation') explanationCases += 1;
      assistantChars += recRes.assistantChars;
      toolChars += recRes.toolChars;
      uniqueFamilies.add(gmRes.meta.familyId);
      caseMetas.push(gmRes.meta);
    }

    exhibitHashes.sort();
    const visiblePayload = (c.messages as Record<string, unknown>[]).map((m) =>
      typeof m.reasoning_content === 'string' && m.reasoning_content
        ? [m.role, m.content ?? '', m.tool_calls ?? null, m.reasoning_content]
        : [m.role, m.content ?? '', m.tool_calls ?? null]
    );
    const rawSha = await sha256Hex(JSON.stringify([task, visiblePayload, exhibitHashes, c.answer]));
    caseRawHashes.push(rawSha);

    const rootCid = typeof c.variant_of === 'string' && c.variant_of.trim() ? c.variant_of.trim() : cid;
    projections.push({
      cid,
      root_cid: rootCid,
      is_root: rootCid === cid,
      variant_relation: rootCid === cid ? 'primary' : 'equivalent_request',
      track: 'r12.1',
      language,
      difficulty: `d${difficulty}`,
      family: task,
      domain: task.split('.')[0] || 'general',
      keywords: [task],
      novelty_signals: {
        // Standard signals every receipt/diversity consumer expects.
        decision: null,
        sources_of_authority: [],
        evidence_conflicts: [],
        verification_methods: [],
        check_type: chkType,
        has_tools: hasToolCall,
        has_failure_recovery: hasToolFailureMsg,
        citation_count: c.citations.length,
      },
      raw_sha256: rawSha,
      norm_sha256: rawSha,
      view_json: {
        user: [],
        sources: [],
        work: [],
        history: [],
        mechanism: [],
        user_words: proseSegments.join(' ').length,
        source_words: exhibitHashes.length,
        work_words: convTurns,
        exhibit_count: exhibitHashes.length,
        source_bytes: exhibitHashes,
      },
      keys: [task, language],
    });
  }

  if (requireToolReasoning) {
    const batchReasoningErr = validateBatchToolReasoning(totalToolTurns, reasonedToolTurns);
    if (batchReasoningErr) throw new IntakeError(batchReasoningErr);
  }
  const openSeedErr = checkAntiRepetitionOpenSeedMonoculture(openWebUrls);
  if (openSeedErr) throw new IntakeError(openSeedErr);

  if (requireCourseCorrection) {
    const batchMixErr = validateBatchCourseMix(parsedCases, caseMetas, {
      noiseCases,
      multiExhibit2Plus: multiExhibit2PlusCases,
      assistantChars,
      // Exact page reads and fetches are what the replay asks for, so they do not count against the ratio.
      toolChars: Math.max(0, toolChars - replay.exactChars),
      targetMixTag,
      declaredTools,
      intakeContract,
    });
    if (batchMixErr) throw new IntakeError(batchMixErr);
    const batchSemErr = validateBatchSemanticQuality(parsedCases, caseMetas, semanticSignals, targetMixTag);
    if (batchSemErr) throw new IntakeError(batchSemErr);
  }

  const [sourceSha, contentSha] = await Promise.all([
    sha256Hex(repairedRawBytes),
    computeZipContentSha256(repairedRawBytes, maxUploadBytes).catch(() => null),
  ]);
  const projectionHash = await sha256Hex(
    JSON.stringify({ format: R12_FORMAT_VERSION, cases: projections.map((p) => [p.cid, p.raw_sha256]) })
  );

  return {
    format_version: R12_FORMAT_VERSION,
    batch_id: batchId,
    defects: [],
    source_sha256: sourceSha,
    candidate_sha256: sourceSha,
    repaired_bytes: repairedRawBytes,
    projection_hash: projectionHash,
    case_count: projections.length,
    role_row_count: 0,
    cases: projections,
    role_pairs: [],
    events,
    content_sha256: contentSha,
    case_raw_hashes: Array.from(new Set(caseRawHashes)),
    summary: {
      format_version: R12_FORMAT_VERSION,
      case_count: parsedCases.length,
      tasks,
      languages,
      difficulties,
      multiturn_10plus: multiturn10Plus,
      tools_chain_count: toolsChainCount,
      tools_with_recovery: toolsWithRecovery,
      noise_cases: noiseCases,
      noise_late_correction: noiseLateCorrection,
      program_test_cases: programTestCases,
      long_doc_cases: longDocCases,
      repo_agent_cases: repoAgentCases,
      repo_grounded_cases: repoGroundedCases,
      frontier_32k_cases: frontier32kCases,
      multi_exhibit_cases: multiExhibitCases,
      multi_exhibit_2plus_cases: multiExhibit2PlusCases,
      grounding_cases: groundingCases,
      receipt_verified_cases: receiptVerifiedCases,
      presentation_cases: presentationCases,
      explanation_cases: explanationCases,
      assistant_chars: assistantChars,
      tool_chars: toolChars,
      family_count: uniqueFamilies.size,
      max_exhibit_chars: maxExhibitChars,
      multi_file_repo_cases: multiFileRepoCases,
      max_repo_files: maxRepoFiles,
      open_license_cases: openLicenseCases,
      unique_system_prompts: uniqueSystemPrompts.size,
      rubric_cases: rubricCases,
      total_tool_turns: totalToolTurns,
      reasoned_tool_turns: reasonedToolTurns,
      tool_reasoning_cases: toolReasoningCases,
      replay: replaySummary(replay),
      shape_keys: Object.fromEntries(parsedCases.map((c) => [String(c.case_id).trim(), caseShapeKeys(c)])),
    },
  };
}
