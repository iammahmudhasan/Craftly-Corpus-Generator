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

export const CITATION_REQUIRED_TASKS = new Set(['research.web', 'documents.read']);
// Binary formats need a UTF-8 transcript. A .csv is already text: it is quoted as itself
// (CORPUS-NOTE-20DEC: companions written as separate prose let quotes miss the data).
export const DOC_NEEDS_TXT_EXTS = new Set(['.pdf', '.docx', '.xlsx']);
export const BENCHMARK_MARKERS_REGEX = /\b(gsm8k|humaneval|mmlu|mbpp|hellaswag)\b/i;
export const EX_BRACKET_REGEX = /\[([A-Za-z0-9][A-Za-z0-9._-]{0,63})\]/g;
export const TECH_ALNUM_REGEX =
  /\b(?:[A-Za-z][A-Za-z0-9._/-]*\d[A-Za-z0-9._/-]*|\d+(?:\.\d+)?[A-Za-z][A-Za-z0-9._/-]*|(?:HTTP|TLS|SSL|ISO|IEC|IEEE|IS|ASTM|BS|EN|RFC|API|SQL|HS\s*Code|HS|ICD|SKU|PFD|INC|SOP|QC|LOT|PN|SN|REV|CL|Python|Node|React|TypeScript|Postgres|PostgreSQL|MySQL|SQLite|Redis|Docker|exit\s*code|exit_code|exit|status|line|port|tier|phase|step|draft|version|ver|sha|utf|ascii|utc|gmt|v|Section|Part|Clause|Article|Table|Annex|Appendix|Figure|Fig\.?|Form|Rule|Batch|Unit|Zone|Bay|Gate|Slot|Channel|Type|Level|Grade|Stage|Round|Attempt|Retry|Shift|Page|Pages|Row|Col|Column|Sheet|Tab|Box|Rack|Ward|Plot|Sector|No\.?|Ref|Error|Code|pH)\s*[:=#+-]?\s*\d+(?:[.:-]\d+)*)\b/gi;
export const DOTTED_TRIPLE_REGEX = /\b\d+(?:\.\d+){2,}\b/g;
export const KNOWN_EX_PREFIX_REGEX = /^(?:e\d+|w\d+|doc\d+|ex[-_]?\d+)$/i;

export const SAFE_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
export const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;
export const CREATED_DATE_REGEX =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
export const PADDING_REGEX = /\badministrative\s+appendix\b/i;
export const SAFE_EMAIL_DOMAINS = new Set(['example.com', 'example.org', 'example.net', 'test.local', 'localhost']);
export const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;
export const BD_MOBILE_REGEX = /(?:\+?88)?01[3-9]\d{8}\b/g;
export const NID_LABELED_REGEX = /\b(?:nid|national\s+id|জাতীয়\s*পরিচয়পত্র)\s*[:#-]?\s*\d{10,17}\b/i;
export const FENCE_CODE_REGEX = /```[\s\S]*?```|`[^`]*`/g;
export const URL_REGEX = /https?:\/\/[^\s"'<>]+/g;
export const UUID_REGEX = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
export const FILE_LINE_REF_REGEX = /\b[A-Za-z0-9._/-]+\.[A-Za-z]{1,6}(?::\d+)+\b/g;
export const ISO_DATE_REGEX = /\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?\b/g;
export const HMS_TIME_REGEX = /\b\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\b/g;
export const JSON_ARRAY_LITERAL_REGEX =
  /\[\s*(?:\{[\s\S]*?\}|(?:-?\d+(?:\.\d+)?|\[\s*-?\d+(?:\s*,\s*-?\d+)*\s*\])(?:\s*,\s*(?:-?\d+(?:\.\d+)?|\[\s*-?\d+(?:\s*,\s*-?\d+)*\s*\]))+)\s*\]/g;
export const TOOL_FAIL_REGEX =
  /(error|failed|fail\b|exception|traceback|assertionerror|zerodivisionerror|exit[_\s=:]+[1-9]|"exit_code"\s*:\s*[1-9])/i;
