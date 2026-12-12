import { extractNormalizedZipEntries } from './zipContentInspect';
import { buildDeflatedZipBytes } from './zipBundle';
import {
  inspectCaseToolReasoning,
  validateBatchToolReasoning,
  validateCaseToolReasoning,
} from './r12Reasoning';
import { validateRepoExecutionGrounding, type OrderedToolCallPair } from './r12RepoGrounding';
import { validateCaseRubricItems, validateUploadDiversityAndAbstain } from './r12Rubric';

export const R12_FORMAT_VERSION = 'r12.1-zip/1';
export const R12_MIN_CASES = 10;
export const R12_MAX_CASES = 100;
export const R12_STANDARD_TOOLS = new Set(['web.search', 'web.fetch', 'doc.read', 'python.run', 'calc']);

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
const DOC_NEEDS_TXT_EXTS = new Set(['.pdf', '.docx', '.xlsx', '.csv']);
const BENCHMARK_MARKERS_REGEX = /\b(gsm8k|humaneval|mmlu|mbpp|hellaswag)\b/i;
const EX_BRACKET_REGEX = /\[([A-Za-z0-9][A-Za-z0-9._-]{0,63})\]/g;
const TECH_ALNUM_REGEX =
  /\b(?:[A-Za-z][A-Za-z0-9._/-]*\d[A-Za-z0-9._/-]*|\d+(?:\.\d+)?[A-Za-z][A-Za-z0-9._/-]*|(?:HTTP|TLS|SSL|ISO|IEC|IEEE|IS|ASTM|BS|EN|RFC|API|SQL|HS\s*Code|HS|ICD|SKU|PFD|INC|SOP|QC|LOT|PN|SN|REV|CL|Python|Node|React|TypeScript|Postgres|PostgreSQL|MySQL|SQLite|Redis|Docker|exit\s*code|exit_code|exit|status|line|port|tier|phase|step|draft|version|ver|sha|utf|ascii|utc|gmt|v|Section|Part|Clause|Article|Table|Annex|Appendix|Figure|Fig\.?|Form|Rule|Batch|Unit|Zone|Bay|Gate|Slot|Channel|Type|Level|Grade|Stage|Round|Attempt|Retry|Shift|Page|Pages|Row|Col|Column|Sheet|Tab|Box|Rack|Ward|Plot|Sector|No\.?|Ref|Error|Code|pH)\s*[:=#+-]?\s*\d+(?:[.:-]\d+)*)\b/gi;
const DOTTED_TRIPLE_REGEX = /\b\d+(?:\.\d+){2,}\b/g;
const KNOWN_EX_PREFIX_REGEX = /^(?:e\d+|w\d+|doc\d+|ex[-_]?\d+)$/i;

const SAFE_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;
const CREATED_DATE_REGEX = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/;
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
  max_exhibit_chars?: number;
  multi_file_repo_cases?: number;
  max_repo_files?: number;
  open_license_cases?: number;
  unique_system_prompts?: number;
  rubric_cases?: number;
}

export interface R12ValidationResult {
  valid: boolean;
  defects: string[];
  batchId: string | null;
  caseIds: string[];
  caseRawHashes: string[];
  summary: R12Summary | null;
}

async function sha256HexBytes(data: Uint8Array | string): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('WebCrypto subtle SHA-256 unavailable');
  }
  const bytes =
    typeof data === 'string'
      ? new TextEncoder().encode(data)
      : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function decodeStrictText(bytes: Uint8Array, label: string): { text: string | null; defect: string | null } {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text: string;
  try {
    text = decoder.decode(bytes);
  } catch {
    return { text: null, defect: `${label}: invalid UTF-8 encoding` };
  }
  if (text.startsWith('\uFEFF')) {
    return { text: null, defect: `${label}: UTF-8 BOM is not allowed` };
  }
  if (text.includes('\r')) {
    return { text: null, defect: `${label}: CRLF line endings found (use LF only)` };
  }
  if (typeof text.normalize === 'function' && text !== text.normalize('NFC')) {
    return { text: null, defect: `${label}: text is not Unicode NFC normalized (Bangla য় ড় ঢ় must be NFC)` };
  }
  return { text, defect: null };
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

function checkPii(text: string, label: string): string | null {
  for (const match of text.matchAll(EMAIL_REGEX)) {
    const domain = String(match[1] || '').toLowerCase();
    if (!SAFE_EMAIL_DOMAINS.has(domain) && !domain.endsWith('.example') && !domain.endsWith('.test')) {
      return `${label}: possible personal email (${match[0]}) — remove real personal data`;
    }
  }
  for (const match of text.matchAll(BD_MOBILE_REGEX)) {
    const digits = match[0].replace(/^\+?88/, '');
    if (!/^01[3-9]0{7,8}$/.test(digits) && digits !== '01700000000' && digits !== '01800000000') {
      return `${label}: possible personal phone number (${match[0]}) — use anonymized placeholders`;
    }
  }
  if (NID_LABELED_REGEX.test(text)) {
    return `${label}: possible personal ID / NID number — remove real personal data`;
  }
  return null;
}

function checkNoPadding(text: string, label: string): string | null {
  if (PADDING_REGEX.test(text)) {
    return `${label}: contains forbidden "Administrative appendix" template padding`;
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
        return `${label}: repeated templated boilerplate lines detected`;
      }
      freq.set(l, n);
    }
  }
  return null;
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
  if (/^[+-]?\d+(?:\.\d+)?$/.test(cleaned)) {
    const direct = Number(cleaned);
    return Number.isFinite(direct) ? [direct] : [];
  }
  const matches = cleaned.match(/[+-]?\d+(?:\.\d+)?/g);
  if (!matches) return [];
  return matches.map((m) => Number(m)).filter((n) => Number.isFinite(n));
}

function validateStandardToolCall(
  cid: string,
  name: string,
  args: unknown,
  declaredTools: Set<string>
): string | null {
  if (!R12_STANDARD_TOOLS.has(name) && !declaredTools.has(name)) {
    return `Case ${cid}: undeclared tool "${name}" (use standard web.search/web.fetch/doc.read/python.run/calc or declare in manifest.json)`;
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return `Case ${cid}: tool "${name}" arguments must be a JSON object`;
  }
  const a = args as Record<string, unknown>;
  if (name === 'web.search' && (typeof a.query !== 'string' || !a.query.trim())) {
    return `Case ${cid}: web.search requires string "query"`;
  }
  if (name === 'web.fetch' && (typeof a.url !== 'string' || !a.url.trim())) {
    return `Case ${cid}: web.fetch requires string "url"`;
  }
  if (name === 'doc.read' && (typeof a.exhibit_id !== 'string' || !a.exhibit_id.trim())) {
    return `Case ${cid}: doc.read requires string "exhibit_id"`;
  }
  if (name === 'python.run') {
    if (typeof a.code !== 'string' || !a.code.trim()) {
      return `Case ${cid}: python.run requires non-empty string "code"`;
    }
    if (/^\s*(?:python3?|pytest|pip3?)\s+/i.test(a.code)) {
      return `Case ${cid}: python.run expects Python source code, not a shell command — use shell.run or import unittest`;
    }
    if (/cwd\s*=\s*['"]programs\//.test(a.code)) {
      return `Case ${cid}: python.run must not hardcode cwd="programs/..." (runs inside the case directory directly)`;
    }
    if (/\{cid\}/.test(a.code) && !/\bcid\s*=/.test(a.code)) {
      return `Case ${cid}: python.run contains unexpanded "{cid}" placeholder without defining cid`;
    }
  }
  if (name === 'calc' && (typeof a.expression !== 'string' || !a.expression.trim())) {
    return `Case ${cid}: calc requires string "expression"`;
  }
  return null;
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

function validateRepoEditDebugLoop(
  cid: string,
  task: string,
  callEvents: Array<{ name: string; content: string }>
): string | null {
  const execEvents = callEvents.filter((e) => e.name === 'shell.run' || e.name === 'python.run');
  if (task !== 'abstain' && execEvents.length > 0) {
    const lastExec = execEvents[execEvents.length - 1];
    if (lastExec.name === 'python.run' && isToolResultFailure(lastExec.content)) {
      return `Case ${cid}: unrecovered python.run failure — re-run passing code before final answer`;
    }
  }
  if (task !== 'code.debug') return null;
  let editIndices = callEvents.map((e, i) => (e.name === 'file.edit' ? i : -1)).filter((i) => i !== -1);
  if (editIndices.length === 0) {
    editIndices = callEvents.map((e, i) => (e.name === 'file.write' ? i : -1)).filter((i) => i !== -1);
  }
  if (editIndices.length === 0) return null;
  const firstEditIdx = editIndices[0];
  const lastEditIdx = editIndices[editIndices.length - 1];
  const hadPreEditFailure = callEvents
    .slice(0, firstEditIdx)
    .some((e) => (e.name === 'shell.run' || e.name === 'python.run') && isToolResultFailure(e.content));
  if (!hadPreEditFailure) {
    return `Case ${cid}: code.debug with file.edit must first run shell.run/python.run showing the failing test/error before editing`;
  }
  const hadPostEditPass = callEvents
    .slice(lastEditIdx + 1)
    .some((e) => (e.name === 'shell.run' || e.name === 'python.run') && !isToolResultFailure(e.content) && e.content.trim().length > 0);
  if (!hadPostEditPass) {
    return `Case ${cid}: code.debug with file.edit must re-run shell.run/python.run after the final edit and confirm passing tests`;
  }
  return null;
}

function stripJsonObjectsFromText(text: string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') return ' ';
    } catch {
      // Fall through to selective inline JSON object stripping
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
            // Not valid JSON; keep scanning normally
          }
        }
      }
    }
    out.push(text[i]);
    i++;
  }
  return out.join('');
}

function stripNonProseForDigits(text: string): string {
  return stripJsonObjectsFromText(text)
    .replace(FENCE_CODE_REGEX, ' ')
    .replace(JSON_ARRAY_LITERAL_REGEX, ' ')
    .replace(URL_REGEX, ' ')
    .replace(UUID_REGEX, ' ')
    .replace(FILE_LINE_REF_REGEX, ' ')
    .replace(ISO_DATE_REGEX, ' ')
    .replace(HMS_TIME_REGEX, ' ')
    .replace(EX_BRACKET_REGEX, ' ')
    .replace(TECH_ALNUM_REGEX, ' ')
    .replace(DOTTED_TRIPLE_REGEX, ' ');
}

function checkConsistentDigits(proseSegments: string[], language: string, caseId: string): string | null {
  if (language === 'mixed') return null;
  const prose = proseSegments.map((s) => stripNonProseForDigits(s)).join(' ');
  const bnMatch = prose.match(/[\u09E6-\u09EF]+/);
  const asciiMatch = prose.match(/[0-9]+(?:\.[0-9]+)?/);
  if (bnMatch && asciiMatch) {
    return `Case ${caseId}: inconsistent numerals in prose (mixes Bangla "${bnMatch[0]}" and Western "${asciiMatch[0]}")`;
  }
  return null;
}

function validateSimpleJsonSchema(value: unknown, schema: Record<string, unknown>, path = '$'): string | null {
  const expectedType = schema.type;
  if (typeof expectedType === 'string') {
    if (expectedType === 'object' && (typeof value !== 'object' || value === null || Array.isArray(value))) {
      return `${path} expected object`;
    }
    if (expectedType === 'array' && !Array.isArray(value)) {
      return `${path} expected array`;
    }
    if (expectedType === 'string' && typeof value !== 'string') {
      return `${path} expected string`;
    }
    if (expectedType === 'number' && typeof value !== 'number') {
      return `${path} expected number`;
    }
    if (expectedType === 'integer' && (typeof value !== 'number' || !Number.isInteger(value))) {
      return `${path} expected integer`;
    }
    if (expectedType === 'boolean' && typeof value !== 'boolean') {
      return `${path} expected boolean`;
    }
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

function unwrapR12ArchiveMembers(rawMembers: Map<string, Uint8Array>): {
  members: Map<string, Uint8Array>;
  wrapperPrefix: string | null;
} {
  if (rawMembers.has('manifest.json') || rawMembers.has('MANIFEST.json')) {
    return { members: rawMembers, wrapperPrefix: null };
  }
  const topCandidates = Array.from(rawMembers.keys()).filter((k) => k.endsWith('/manifest.json'));
  if (topCandidates.length === 1) {
    const prefix = topCandidates[0].slice(0, -'manifest.json'.length);
    const allMatch = Array.from(rawMembers.keys()).every((k) => k.startsWith(prefix));
    if (allMatch) {
      const unwrapped = new Map<string, Uint8Array>();
      for (const [k, v] of rawMembers.entries()) {
        unwrapped.set(k.slice(prefix.length), v);
      }
      return { members: unwrapped, wrapperPrefix: prefix.replace(/\/+$/, '') };
    }
  }
  return { members: rawMembers, wrapperPrefix: null };
}

export async function validateR12ArchiveBytes(
  raw: Uint8Array,
  options?: { requireToolReasoning?: boolean; requireRepoGrounding?: boolean }
): Promise<R12ValidationResult> {
  const requireToolReasoning = options?.requireToolReasoning ?? true;
  const requireRepoGrounding = options?.requireRepoGrounding ?? true;
  const fail = (defect: string): R12ValidationResult => ({
    valid: false,
    defects: [defect],
    batchId: null,
    caseIds: [],
    caseRawHashes: [],
    summary: null,
  });

  const extracted = await extractNormalizedZipEntries(raw, 64 << 20);
  if (!extracted || extracted.size === 0) {
    return fail('Invalid or corrupt .zip archive');
  }

  const { members, wrapperPrefix } = unwrapR12ArchiveMembers(extracted);

  if (members.has('MANIFEST.json') && !members.has('manifest.json')) {
    return fail('Legacy V21 format (MANIFEST.json) is no longer accepted — use r12.1-zip/1 (manifest.json + cases.jsonl)');
  }
  if (!members.has('manifest.json')) {
    return fail('Missing required root file: manifest.json (r12.1-zip/1 format required)');
  }
  if (!members.has('cases.jsonl')) {
    return fail('Missing required root file: cases.jsonl');
  }

  const manifestDecoded = decodeStrictText(members.get('manifest.json')!, 'manifest.json');
  if (manifestDecoded.defect || manifestDecoded.text === null) {
    return fail(manifestDecoded.defect || 'Invalid manifest.json encoding');
  }

  let manifest: Record<string, unknown>;
  try {
    const parsed = JSON.parse(manifestDecoded.text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return fail('manifest.json must be a JSON object');
    }
    manifest = parsed as Record<string, unknown>;
  } catch {
    return fail('manifest.json is not valid JSON');
  }

  if (manifest.format_version !== R12_FORMAT_VERSION) {
    return fail(`Unsupported format_version "${String(manifest.format_version ?? '')}" — expected "${R12_FORMAT_VERSION}"`);
  }

  const batchId = typeof manifest.batch_id === 'string' ? manifest.batch_id.trim() : '';
  if (!SAFE_ID_REGEX.test(batchId)) {
    return fail('manifest.json: invalid or missing batch_id');
  }
  if (wrapperPrefix && wrapperPrefix !== batchId) {
    return fail(`ZIP outer folder "${wrapperPrefix}" must match manifest.batch_id "${batchId}" (or omit wrapper folder)`);
  }

  const created = typeof manifest.created === 'string' ? manifest.created.trim() : '';
  if (!CREATED_DATE_REGEX.test(created)) {
    return fail('manifest.json: invalid or missing created date (use YYYY-MM-DD or ISO-8601)');
  }

  if (!Array.isArray(manifest.authors) || manifest.authors.length === 0 || manifest.authors.some((a) => typeof a !== 'string' || !a.trim())) {
    return fail('manifest.json: authors must be a non-empty array of pseudonym strings');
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
      return fail('manifest.json: tools_used items must have {name, purpose} strings');
    }
  } else {
    return fail('manifest.json: missing tools_used array (record consistent tool entries)');
  }

  if (typeof manifest.licence !== 'string' || !manifest.licence.trim()) {
    return fail('manifest.json: missing licence string');
  }

  const caseCount = manifest.case_count;
  if (typeof caseCount !== 'number' || !Number.isInteger(caseCount) || caseCount < R12_MIN_CASES || caseCount > R12_MAX_CASES) {
    return fail(`manifest.json: case_count must be ${R12_MIN_CASES}-${R12_MAX_CASES} cases per zip`);
  }
  if (BENCHMARK_MARKERS_REGEX.test(String(manifest.licence ?? ''))) {
    return fail('manifest.json: benchmark dataset licences are forbidden');
  }
  const declaredTools = extractDeclaredTools(manifest);

  const rawHashMap =
    manifest.sha256 && typeof manifest.sha256 === 'object' && !Array.isArray(manifest.sha256)
      ? (manifest.sha256 as Record<string, unknown>)
      : manifest.file_sha256 && typeof manifest.file_sha256 === 'object' && !Array.isArray(manifest.file_sha256)
        ? (manifest.file_sha256 as Record<string, unknown>)
        : null;

  if (!rawHashMap) {
    return fail('manifest.json: missing sha256 object mapping archive files to SHA-256 hex digests');
  }

  for (const [entryPath, data] of members.entries()) {
    if (entryPath === 'manifest.json') continue;
    const expectedHash = rawHashMap[entryPath];
    if (typeof expectedHash !== 'string' || !SHA256_HEX_REGEX.test(expectedHash.toLowerCase())) {
      return fail(`manifest.json: missing or invalid sha256 entry for ${entryPath}`);
    }
    const actualHash = await sha256HexBytes(data);
    if (actualHash !== expectedHash.toLowerCase()) {
      return fail(`manifest.json: sha256 mismatch for ${entryPath}`);
    }
  }
  for (const listedPath of Object.keys(rawHashMap)) {
    if (listedPath !== 'manifest.json' && !members.has(listedPath)) {
      return fail(`manifest.json: lists sha256 for missing file ${listedPath}`);
    }
  }

  // Parse and validate cases.jsonl
  const casesDecoded = decodeStrictText(members.get('cases.jsonl')!, 'cases.jsonl');
  if (casesDecoded.defect || casesDecoded.text === null) {
    return fail(casesDecoded.defect || 'Invalid cases.jsonl encoding');
  }
  const caseLines = casesDecoded.text.split('\n').filter((l) => l.trim().length > 0);
  if (caseLines.length !== caseCount) {
    return fail(`manifest.json: case_count (${caseCount}) does not match cases.jsonl lines (${caseLines.length})`);
  }

  const caseIds: string[] = [];
  const caseIdSet = new Set<string>();
  const parsedCases: Record<string, unknown>[] = [];

  for (let i = 0; i < caseLines.length; i++) {
    let row: unknown;
    try {
      row = JSON.parse(caseLines[i]);
    } catch {
      return fail(`cases.jsonl line ${i + 1}: invalid JSON`);
    }
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      return fail(`cases.jsonl line ${i + 1}: must be a JSON object`);
    }
    const c = row as Record<string, unknown>;
    const cid = typeof c.case_id === 'string' ? c.case_id.trim() : '';
    if (!SAFE_ID_REGEX.test(cid)) {
      return fail(`cases.jsonl line ${i + 1}: invalid or missing case_id`);
    }
    if (caseIdSet.has(cid)) {
      return fail(`cases.jsonl: duplicate case_id "${cid}"`);
    }
    caseIdSet.add(cid);
    caseIds.push(cid);
    parsedCases.push(c);
  }

  // Enforce strict ZIP layout: zero stray files outside manifest.json, cases.jsonl, exhibits/<case_id>/, programs/<case_id>/
  for (const entryPath of members.keys()) {
    if (entryPath === 'manifest.json' || entryPath === 'cases.jsonl') continue;
    const parts = entryPath.split('/');
    if (parts.length < 3 || (parts[0] !== 'exhibits' && parts[0] !== 'programs') || !caseIdSet.has(parts[1])) {
      return fail(`Unexpected file outside r12.1-zip/1 layout: ${entryPath}`);
    }
    if (isLikelyTextPath(entryPath)) {
      const dec = decodeStrictText(members.get(entryPath)!, entryPath);
      if (dec.defect) {
        return fail(dec.defect);
      }
      if (parts[0] === 'exhibits') {
        const padErr = checkNoPadding(dec.text!, entryPath);
        if (padErr) return fail(padErr);
        const piiErr = checkPii(dec.text!, entryPath);
        if (piiErr) return fail(piiErr);
      }
    }
  }

  // Track metrics & compute case dedupe hashes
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

  for (const c of parsedCases) {
    const cid = String(c.case_id).trim();
    const task = typeof c.task === 'string' ? c.task.trim() : '';
    if (!R12_VALID_TASKS.has(task)) {
      return fail(`Case ${cid}: invalid task "${task}"`);
    }
    tasks[task] = (tasks[task] ?? 0) + 1;

    const language = typeof c.language === 'string' ? c.language.trim() : '';
    if (!R12_VALID_LANGUAGES.has(language)) {
      return fail(`Case ${cid}: language must be "en", "bn", or "mixed"`);
    }
    languages[language] = (languages[language] ?? 0) + 1;

    const difficulty = c.difficulty;
    if (typeof difficulty !== 'number' || !Number.isInteger(difficulty) || difficulty < 1 || difficulty > 5) {
      return fail(`Case ${cid}: difficulty must be an integer between 1 and 5`);
    }
    const dKey = String(difficulty);
    difficulties[dKey] = (difficulties[dKey] ?? 0) + 1;

    if (c.variant_of !== null && c.variant_of !== undefined) {
      if (typeof c.variant_of !== 'string' || !SAFE_ID_REGEX.test(c.variant_of.trim()) || c.variant_of.trim() === cid) {
        return fail(`Case ${cid}: variant_of must be null or another valid case_id`);
      }
    }

    if (!Array.isArray(c.messages) || c.messages.length === 0) {
      return fail(`Case ${cid}: messages must be a non-empty array`);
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
        return fail(`Case ${cid}: invalid message role at index ${mi}`);
      }
      if (typeof m.content !== 'string' && !(m.role === 'assistant' && Array.isArray(m.tool_calls))) {
        return fail(`Case ${cid}: message ${mi} missing content string`);
      }
      if (typeof m.content === 'string') {
        const piiErr = checkPii(m.content, `Case ${cid} message[${mi}]`);
        if (piiErr) return fail(piiErr);
        if (BENCHMARK_MARKERS_REGEX.test(m.content)) {
          return fail(`Case ${cid}: benchmark source reference forbidden`);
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
          return fail(`Case ${cid}: message ${mi} reasoning_content must be a string`);
        }
        const rcPiiErr = checkPii(m.reasoning_content, `Case ${cid} message[${mi}].reasoning_content`);
        if (rcPiiErr) return fail(rcPiiErr);
        if (BENCHMARK_MARKERS_REGEX.test(m.reasoning_content)) {
          return fail(`Case ${cid}: benchmark source reference forbidden`);
        }
        if (m.role === 'assistant') {
          proseSegments.push(m.reasoning_content);
        }
      }
      if (m.tool_calls !== undefined) {
        if (!Array.isArray(m.tool_calls)) {
          return fail(`Case ${cid}: message ${mi} tool_calls must be an array`);
        }
        for (const tc of m.tool_calls as Record<string, unknown>[]) {
          if (!tc || typeof tc !== 'object' || typeof tc.id !== 'string' || typeof tc.name !== 'string') {
            return fail(`Case ${cid}: invalid tool_call entry in message ${mi}`);
          }
          const toolErr = validateStandardToolCall(cid, tc.name, tc.arguments, declaredTools);
          if (toolErr) return fail(toolErr);
          toolCallsById.set(tc.id, { name: tc.name, arguments: tc.arguments as Record<string, unknown> });
          if (
            tc.name === 'repo.search' ||
            tc.name === 'file.read' ||
            tc.name === 'file.edit' ||
            tc.name === 'file.write' ||
            tc.name === 'shell.run'
          ) {
            hasRepoAgentTool = true;
          }
          hasToolCall = true;
        }
      }
      if (m.role === 'tool') {
        if (typeof m.tool_call_id !== 'string' || !m.tool_call_id.trim()) {
          return fail(`Case ${cid}: tool message ${mi} missing tool_call_id`);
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
    const repoLoopErr = validateRepoEditDebugLoop(cid, task, orderedCallEvents);
    if (repoLoopErr) return fail(repoLoopErr);

    const repoGround = validateRepoExecutionGrounding(cid, task, orderedCallPairs, members);
    if (repoGround.isGrounded) repoGroundedCases += 1;
    if (requireRepoGrounding && repoGround.error) return fail(repoGround.error);

    const caseReasoning = inspectCaseToolReasoning(c.messages);
    totalToolTurns += caseReasoning.turnCount;
    reasonedToolTurns += caseReasoning.reasonedTurnCount;
    if (caseReasoning.reasonedTurnCount > 0) toolReasoningCases += 1;
    if (requireToolReasoning) {
      const reasoningErr = validateCaseToolReasoning(cid, task, caseReasoning);
      if (reasoningErr) return fail(reasoningErr);
    }

    const convTurns = c.messages.filter(
      (m) => (m as Record<string, unknown>).role === 'user' || (m as Record<string, unknown>).role === 'assistant'
    ).length;
    if (task === 'conversation.multiturn' && convTurns >= 10) {
      multiturn10Plus += 1;
    }
    if (task === 'tools.chain') {
      if (!hasToolCall) {
        return fail(`Case ${cid}: task "tools.chain" must include tool_calls`);
      }
      toolsChainCount += 1;
      if (hasToolFailureMsg) {
        toolsWithRecovery += 1;
      }
    }

    // Exhibits validation
    if (!Array.isArray(c.exhibits)) {
      return fail(`Case ${cid}: exhibits must be an array`);
    }
    if ((task === 'safety.injection' || task === 'abstain') && c.exhibits.length === 0) {
      return fail(`Case ${cid}: task "${task}" requires at least one exhibit`);
    }
    const exhibitTexts = new Map<string, string>();
    const exhibitUrls = new Map<string, string>();
    const exhibitHashes: string[] = [];
    let hasLongDocExhibit = false;

    for (const exRaw of c.exhibits) {
      if (!exRaw || typeof exRaw !== 'object') {
        return fail(`Case ${cid}: invalid exhibit entry`);
      }
      const ex = exRaw as Record<string, unknown>;
      const exId = typeof ex.exhibit_id === 'string' ? ex.exhibit_id.trim() : '';
      const kind = typeof ex.kind === 'string' ? ex.kind.trim() : '';
      const exPath = typeof ex.path === 'string' ? ex.path.trim() : '';
      if (!SAFE_ID_REGEX.test(exId)) {
        return fail(`Case ${cid}: invalid exhibit_id`);
      }
      if (exhibitTexts.has(exId)) {
        return fail(`Case ${cid}: duplicate exhibit_id "${exId}"`);
      }
      if (!R12_VALID_EXHIBIT_KINDS.has(kind)) {
        return fail(`Case ${cid}: exhibit "${exId}" has invalid kind "${kind}"`);
      }
      if (!exPath.startsWith(`exhibits/${cid}/`) || !members.has(exPath)) {
        return fail(`Case ${cid}: exhibit "${exId}" file missing at ${exPath}`);
      }
      if (
        typeof ex.first_visible_turn !== 'number' ||
        !Number.isInteger(ex.first_visible_turn) ||
        ex.first_visible_turn < 1
      ) {
        return fail(`Case ${cid}: exhibit "${exId}" needs integer first_visible_turn >= 1`);
      }
      const srcUrl = typeof ex.source_url === 'string' && ex.source_url.trim() ? ex.source_url.trim() : null;
      if (srcUrl && (typeof ex.licence !== 'string' || !ex.licence.trim())) {
        return fail(`Case ${cid}: exhibit "${exId}" has source_url without licence`);
      }
      if (srcUrl && BENCHMARK_MARKERS_REGEX.test(srcUrl)) {
        return fail(`Case ${cid}: exhibit "${exId}" references forbidden benchmark URL`);
      }
      const isInvented = ex.invented === true;
      if (isInvented && srcUrl && !isExampleUrl(srcUrl)) {
        return fail(`Case ${cid}: invented exhibit "${exId}" URL must use .example domain`);
      }
      if (!isInvented) {
        if (srcUrl && isExampleUrl(srcUrl)) {
          return fail(`Case ${cid}: .example exhibit "${exId}" must set invented: true`);
        }
        if (
          kind === 'web_page' &&
          (!srcUrl ||
            typeof ex.retrieved_at !== 'string' ||
            !ex.retrieved_at.trim() ||
            typeof ex.licence !== 'string' ||
            !ex.licence.trim())
        ) {
          return fail(`Case ${cid}: non-invented web_page exhibit "${exId}" requires source_url, retrieved_at, and licence`);
        }
      }

      const exBytes = members.get(exPath)!;
      exhibitHashes.push(await sha256HexBytes(exBytes));
      if (srcUrl) exhibitUrls.set(srcUrl, exId);

      const dotIdx = exPath.lastIndexOf('.');
      const ext = dotIdx >= 0 ? exPath.slice(dotIdx).toLowerCase() : '';
      if (DOC_NEEDS_TXT_EXTS.has(ext)) {
        const txtCand = typeof ex.text_path === 'string' ? ex.text_path.trim() : '';
        const stemTxt = exPath.replace(/\.[^.]+$/, '.txt');
        const appendTxt = `${exPath}.txt`;
        const chosenTxt = [txtCand, stemTxt, appendTxt].find(
          (p) => p && p.startsWith(`exhibits/${cid}/`) && members.has(p)
        );
        if (!chosenTxt) {
          return fail(`Case ${cid}: exhibit "${exId}" (${ext}) requires a companion UTF-8 .txt file`);
        }
        try {
          const decoded = new TextDecoder('utf-8', { fatal: true }).decode(members.get(chosenTxt)!);
          exhibitTexts.set(exId, decoded);
          if (decoded.length >= 15000 || (decoded.match(/\[Page\s+\d+\]|^===\s*Page\s+\d+/gim)?.length ?? 0) >= 40) {
            hasLongDocExhibit = true;
          }
        } catch {
          return fail(`Case ${cid}: companion file "${chosenTxt}" is not valid UTF-8`);
        }
      } else {
        try {
          const txt = new TextDecoder('utf-8', { fatal: true }).decode(exBytes);
          exhibitTexts.set(exId, txt);
          if (txt.length >= 15000 || (txt.match(/\[Page\s+\d+\]|^===\s*Page\s+\d+/gim)?.length ?? 0) >= 40) {
            hasLongDocExhibit = true;
          }
        } catch {
          exhibitTexts.set(exId, '');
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
    let caseProgFiles = 0;
    const progPrefixCount = `programs/${cid}/`;
    for (const k of members.keys()) {
      if (k.startsWith(progPrefixCount)) caseProgFiles += 1;
    }
    if (caseProgFiles > maxRepoFiles) maxRepoFiles = caseProgFiles;
    if (caseProgFiles >= 15) multiFileRepoCases += 1;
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

    // Verify non-error tool outputs match declared exhibits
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
      if (tc.name === 'doc.read') {
        const targetEx = String(tc.arguments.exhibit_id ?? '').trim();
        const exTxt = exhibitTexts.get(targetEx);
        if (exTxt === undefined) {
          return fail(`Case ${cid}: doc.read references unknown exhibit_id "${targetEx}"`);
        }
        if (exTxt && tContent.trim() && !exTxt.includes(tContent.trim())) {
          return fail(`Case ${cid}: doc.read result does not match exhibit "${targetEx}"`);
        }
      } else if (tc.name === 'web.fetch') {
        const targetUrl = String(tc.arguments.url ?? '').trim();
        const mappedEx = exhibitUrls.get(targetUrl);
        if (!mappedEx) {
          return fail(`Case ${cid}: web.fetch URL "${targetUrl}" missing from exhibits`);
        }
        const exTxt = exhibitTexts.get(mappedEx) ?? '';
        if (exTxt && tContent.trim() && !exTxt.includes(tContent.trim())) {
          return fail(`Case ${cid}: web.fetch result does not match exhibit "${mappedEx}"`);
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
          return fail(`Case ${cid}: web.search tool result must be list of {title,url,snippet}`);
        }
      }
    }

    if (task === 'discovery.search') {
      const prob = c.problem as Record<string, unknown> | undefined;
      if (
        !prob ||
        typeof prob !== 'object' ||
        typeof prob.statement !== 'string' ||
        !prob.statement.trim() ||
        (prob.score_direction !== 'min' && prob.score_direction !== 'max') ||
        prob.best_known === undefined ||
        prob.best_known === null ||
        typeof prob.source_of_best_known !== 'string'
      ) {
        return fail(`Case ${cid}: discovery.search requires valid problem object`);
      }
      const checkerPath = typeof c.checker === 'string' ? c.checker.trim() : '';
      if (!checkerPath.startsWith(`programs/${cid}/`) || !members.has(checkerPath)) {
        return fail(`Case ${cid}: discovery.search checker missing under programs/${cid}/`);
      }
      if (!Array.isArray(c.attempts) || c.attempts.length === 0) {
        return fail(`Case ${cid}: discovery.search requires non-empty attempts array`);
      }
      for (let ai = 0; ai < c.attempts.length; ai++) {
        const att = c.attempts[ai] as Record<string, unknown>;
        if (!att || typeof att !== 'object' || !('score' in att) || typeof att.verdict !== 'string' || typeof att.program !== 'string') {
          return fail(`Case ${cid}: discovery.search attempts[${ai}] must have {program, score, verdict}`);
        }
        if (att.program.startsWith('programs/') && !members.has(att.program)) {
          return fail(`Case ${cid}: discovery.search attempts[${ai}] missing file ${att.program}`);
        }
      }
    }

    if (c.answer === undefined || c.answer === null) {
      return fail(`Case ${cid}: missing answer`);
    }

    // Check verification rule
    if (!c.check || typeof c.check !== 'object' || Array.isArray(c.check)) {
      return fail(`Case ${cid}: missing check object`);
    }
    const chk = c.check as Record<string, unknown>;
    const chkType = typeof chk.type === 'string' ? chk.type.trim() : '';
    if (!R12_VALID_CHECK_TYPES.has(chkType)) {
      return fail(`Case ${cid}: invalid check.type "${chkType}"`);
    }

    if (typeof c.answer === 'string' && task !== 'output.structured' && chkType !== 'json_schema') {
      proseSegments.push(c.answer);
    }

    const digitErr = checkConsistentDigits(proseSegments, language, cid);
    if (digitErr) return fail(digitErr);

    if (chkType === 'program_tests') {
      const hasProg = Array.from(members.keys()).some((p) => p.startsWith(`programs/${cid}/`));
      if (!hasProg) {
        return fail(`Case ${cid}: check.type="program_tests" requires files under programs/${cid}/`);
      }
      programTestCases += 1;
    } else if (chkType === 'json_schema') {
      let parsedAns: unknown = c.answer;
      if (typeof parsedAns === 'string') {
        try {
          parsedAns = JSON.parse(parsedAns);
        } catch {
          return fail(`Case ${cid}: check.type="json_schema" requires JSON-valid answer`);
        }
      }
      if (chk.schema && typeof chk.schema === 'object' && !Array.isArray(chk.schema)) {
        const schemaErr = validateSimpleJsonSchema(parsedAns, chk.schema as Record<string, unknown>);
        if (schemaErr) {
          return fail(`Case ${cid}: answer failed check.schema (${schemaErr})`);
        }
      }
    } else if (chkType === 'number') {
      const candidates = extractNumericCandidates(c.answer);
      if (candidates.length === 0) {
        return fail(`Case ${cid}: check.type="number" requires numeric answer`);
      }
      const rawExp = chk.value !== undefined ? chk.value : chk.expected;
      const expCandidates = rawExp !== undefined ? extractNumericCandidates(rawExp) : [];
      if (expCandidates.length > 0) {
        const expNum = expCandidates[0];
        const tol = typeof chk.tolerance === 'number' ? chk.tolerance : 1e-6;
        if (!candidates.some((cand) => Math.abs(cand - expNum) <= tol)) {
          return fail(`Case ${cid}: numeric answer (${candidates[0]}) does not match expected (${expNum})`);
        }
      }
    } else if (chkType === 'exact') {
      const expVal = chk.expected !== undefined ? chk.expected : chk.value;
      if (expVal !== undefined && JSON.stringify(c.answer) !== JSON.stringify(expVal)) {
        return fail(`Case ${cid}: exact answer mismatch`);
      }
    }

    if (task === 'documents.create') {
      const haystack = `${String(c.answer)}\n${lastAssistantText}\n${Array.from(exhibitTexts.values()).join('\n')}`;
      for (const reqKey of ['required_elements', 'contains', 'headings', 'values', 'cells']) {
        const reqList = chk[reqKey];
        if (Array.isArray(reqList)) {
          for (const item of reqList) {
            if (typeof item === 'string' && !haystack.includes(item)) {
              return fail(`Case ${cid}: documents.create missing required element "${item}"`);
            }
          }
        }
      }
    }

    const divAbsErr = validateUploadDiversityAndAbstain(
      cid,
      task,
      `${String(c.answer)}\n${lastAssistantText}`,
      exhibitTexts.values()
    );
    if (divAbsErr) return fail(divAbsErr);

    const rubricCheck = validateCaseRubricItems(
      cid,
      c,
      chk,
      `${String(c.answer)}\n${lastAssistantText}`,
      task === 'documents.create' ? Array.from(exhibitTexts.values()).join('\n') : ''
    );
    if (rubricCheck.error) return fail(rubricCheck.error);
    if (rubricCheck.hasRubric) rubricCases += 1;

    // Citations validation (word-for-word quote in exhibit + inline [ex_id] check)
    if (!Array.isArray(c.citations)) {
      return fail(`Case ${cid}: citations must be an array`);
    }
    if (CITATION_REQUIRED_TASKS.has(task) && c.citations.length === 0) {
      return fail(`Case ${cid}: task "${task}" requires at least one verbatim citation in citations[]`);
    }
    const citedExIds = new Set<string>();
    for (let ci = 0; ci < c.citations.length; ci++) {
      const cit = c.citations[ci] as Record<string, unknown>;
      if (!cit || typeof cit !== 'object') {
        return fail(`Case ${cid}: invalid citation at index ${ci}`);
      }
      const exId = typeof cit.exhibit_id === 'string' ? cit.exhibit_id.trim() : '';
      const quote = typeof cit.quote === 'string' ? cit.quote : '';
      const claim = typeof cit.claim === 'string' ? cit.claim.trim() : '';
      if (!claim || !quote) {
        return fail(`Case ${cid}: citation ${ci} must have non-empty claim and quote`);
      }
      const exTxt = exhibitTexts.get(exId);
      if (exTxt === undefined) {
        return fail(`Case ${cid}: citation ${ci} references unknown exhibit_id "${exId}"`);
      }
      if (!exTxt.includes(quote)) {
        return fail(`Case ${cid}: citation ${ci} quote not found verbatim in exhibit "${exId}"`);
      }
      citedExIds.add(exId);
    }

    const strippedAssistant = lastAssistantText.replace(FENCE_CODE_REGEX, ' ');
    for (const m of strippedAssistant.matchAll(EX_BRACKET_REGEX)) {
      const tok = m[1];
      if (exhibitTexts.has(tok)) {
        if (!citedExIds.has(tok)) {
          return fail(`Case ${cid}: inline bracket [${tok}] must also appear in citations`);
        }
      } else if (c.exhibits.length > 0 && KNOWN_EX_PREFIX_REGEX.test(tok)) {
        return fail(`Case ${cid}: inline bracket [${tok}] references unknown exhibit_id`);
      }
    }

    if (chkType === 'citations') {
      if (Array.isArray(chk.required)) {
        for (const reqId of chk.required) {
          if (typeof reqId !== 'string' || !citedExIds.has(reqId)) {
            return fail(`Case ${cid}: check.required exhibit "${String(reqId)}" missing from citations`);
          }
          if (!lastAssistantText.includes(`[${reqId}]`) && !String(c.answer).includes(`[${reqId}]`)) {
            return fail(`Case ${cid}: check.required exhibit "[${reqId}]" missing in assistant answer`);
          }
        }
      }
      if (Array.isArray(chk.contains)) {
        const combined = `${String(c.answer)}\n${lastAssistantText}`;
        for (const needle of chk.contains) {
          if (typeof needle === 'string' && !combined.includes(needle)) {
            return fail(`Case ${cid}: answer missing check.contains substring "${needle}"`);
          }
        }
      }
    }

    // Noise validation
    if (c.noise !== undefined) {
      if (!Array.isArray(c.noise)) {
        return fail(`Case ${cid}: noise must be an array`);
      }
      if (c.noise.length > 0) {
        noiseCases += 1;
        let hasRelevantCorrection = false;
        for (let ni = 0; ni < c.noise.length; ni++) {
          const nItem = c.noise[ni] as Record<string, unknown>;
          if (!nItem || typeof nItem !== 'object' || typeof nItem.relevant !== 'boolean') {
            return fail(`Case ${cid}: noise[${ni}] must include boolean relevant`);
          }
          const nExId = typeof nItem.exhibit_id === 'string' ? nItem.exhibit_id.trim() : '';
          const nQuote = typeof nItem.quote === 'string' ? nItem.quote : '';
          const exTxt = exhibitTexts.get(nExId);
          if (exTxt === undefined) {
            return fail(`Case ${cid}: noise[${ni}] references unknown exhibit_id "${nExId}"`);
          }
          if (!nQuote || !exTxt.includes(nQuote)) {
            return fail(`Case ${cid}: noise[${ni}] quote not found in exhibit "${nExId}"`);
          }
          if (nItem.relevant === true) {
            hasRelevantCorrection = true;
          }
        }
        if (hasRelevantCorrection) {
          noiseLateCorrection += 1;
        }
      }
    }

    // Exact normalized per-case dedupe fingerprint
    exhibitHashes.sort();
    const visiblePayload = (c.messages as Record<string, unknown>[]).map((m) =>
      typeof m.reasoning_content === 'string' && m.reasoning_content
        ? [m.role, m.content ?? '', m.tool_calls ?? null, m.reasoning_content]
        : [m.role, m.content ?? '', m.tool_calls ?? null]
    );
    caseRawHashes.push(
      await sha256HexBytes(JSON.stringify([task, visiblePayload, exhibitHashes, c.answer]))
    );
  }

  if (requireToolReasoning) {
    const batchReasoningErr = validateBatchToolReasoning(totalToolTurns, reasonedToolTurns);
    if (batchReasoningErr) return fail(batchReasoningErr);
  }

  return {
    valid: true,
    defects: [],
    batchId,
    caseIds: Array.from(new Set(caseIds)),
    caseRawHashes: Array.from(new Set(caseRawHashes)),
    summary: {
      format_version: R12_FORMAT_VERSION,
      case_count: caseLines.length,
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
      max_exhibit_chars: maxExhibitChars,
      multi_file_repo_cases: multiFileRepoCases,
      max_repo_files: maxRepoFiles,
      open_license_cases: openLicenseCases,
      unique_system_prompts: uniqueSystemPrompts.size,
      rubric_cases: rubricCases,
      total_tool_turns: totalToolTurns,
      reasoned_tool_turns: reasonedToolTurns,
      tool_reasoning_cases: toolReasoningCases,
    },
  };
}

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
  const decoder = new TextDecoder('utf-8', { fatal: true });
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
