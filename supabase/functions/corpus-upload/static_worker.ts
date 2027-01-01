/**
 * Deterministic V21 archive intake, conservative repairs, structural validation,
 * bilingual EN/BN case diversity screening, and coverage calculation.
 *
 * Designed with zero external dependencies using Web Standards (SubtleCrypto +
 * CompressionStream/DecompressionStream) so it runs identically in Supabase Deno
 * Edge Functions and Node 20+ test harnesses.
 */

export const MAX_CRAFTLY_UPLOAD_BYTES = 5_242_880; // 5 MB Craftly r12.1-zip/1 default
export const MAX_V21_TOTAL_BYTES = 32 << 20; // 32 MiB V21 hard ceiling
export const MAX_V21_MEMBER_BYTES = 8 << 20; // 8 MiB per member
export const MAX_V21_MEMBERS = 4096;
export const SKETCH_SIZE = 80;
export const SKETCH_BINS = 16;
export const WITNESSES_PER_CASE = 3;

export const GENERATION_TIP =
  'Keep the V21 format. Choose a different decision or problem and evidence that changes the ' +
  'solution method. For example, replace a fee calculation with reconciling two conflicting ' +
  'authorizations at a cutoff. Renaming people, translating the prompt, or changing only ' +
  'dates and amounts does not introduce a new independent workflow.';

export const REPEAT_AUTHOR_MESSAGE =
  'This ZIP repeats a workflow already present in the corpus. The response lists the ' +
  'affected cases and the reason for the match. Keep the useful parts, choose one of ' +
  'the under-covered groups, and design a different decision or evidence pattern. ' +
  'Changing only names or amounts will give the same result. If the new case really ' +
  'requires a different method, describe that difference for review.';

export const KEYWORDS: Record<string, string[]> = {
  reconciliation: ['reconcile', 'reconciliation', 'reconciling', 'পুনর্মিলন', 'মিলিয়ে', 'মিলিয়ে', 'সমন্বয়'],
  authorization: ['authority', 'authorize', 'authorisation', 'approval', 'authorization', 'অনুমোদন', 'কর্তৃপক্ষ'],
  deadline: ['deadline', 'cutoff', 'cut off', 'সময়সীমা', 'সময়সীমা'],
  cash_flow: ['cash flow', 'liquidity', 'নগদ প্রবাহ', 'তারল্য'],
  procurement: ['procurement', 'tender', 'দরপত্র', 'ক্রয়', 'ক্রয়'],
  statistical_uncertainty: ['confidence interval', 'uncertainty', 'variance', 'অনিশ্চয়তা', 'অনিশ্চয়তা'],
  counterexample: ['counterexample', 'falsify', 'falsification', 'প্রতিউদাহরণ', 'বিপরীত উদাহরণ'],
  optimization: ['optimization', 'optimisation', 'optimize', 'minimize', 'maximize', 'সর্বনিম্ন', 'সর্বাধিক'],
  spreadsheet: ['spreadsheet', 'worksheet', 'workbook', 'xlsx', 'স্প্রেডশিট'],
  source_comparison: ['conflicting', 'contradiction', 'compare', 'divergence', 'তুলনা', 'পরস্পরবিরোধী'],
  document_drafting: ['draft', 'memorandum', 'minutes', 'খসড়া', 'কার্যবিবরণী'],
  explanation: ['explain', 'analogy', 'teach', 'ব্যাখ্যা', 'বুঝিয়ে', 'বুঝিয়ে'],
};

const ROOT_FILES = ['MANIFEST.json', 'CASES.jsonl', 'ROLE-CANDIDATES.jsonl', 'coverage.json'] as const;
const VALID_LINKS = new Set([
  'equivalent_request',
  'decisive_change',
  'placebo',
  'missing_evidence',
  'mechanism_transfer',
  'translation',
]);
const VALID_OPS = new Set(['DEMAND', 'EXTRACT', 'TRACE', 'SYNTH', 'CHAT']);
const ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
const COPY_CUE_REGEX =
  /\b(verbatim|case[- ]sensitive|exact[- ]copy|copy exactly|exactly as|literal|return exactly|reply exactly|write exactly|output exactly|repeat exactly)\b|হুবহু|অবিকল|অক্ষরে অক্ষরে|যেমন আছে/i;
const QUOTED_REGEX = /```[\s\S]*?```|`[^`]*`|"[^"\n]*"|“[^”]*”|‘[^’]*’|(?<!\w)'[^'\n]+'(?!\w)/g;
const IDENTIFIER_REGEX = /\b\w*[A-Z]\w*\b/g;
const LETTER_NUM_COMBINED = /[\p{L}\p{M}\p{N}]/u;
const MATH_OP = /[\p{Sm}%+\-*/]/u;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32Bytes(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function runTransformStream(
  stream: { readable: ReadableStream<Uint8Array>; writable: WritableStream<BufferSource> },
  bytes: Uint8Array
): Promise<Uint8Array> {
  const readPromise = new Response(stream.readable).arrayBuffer();
  const writer = stream.writable.getWriter();
  const writePromise = (async () => {
    try {
      await writer.write(new Uint8Array(bytes));
      await writer.close();
    } catch (err) {
      await writer.abort(err).catch(() => {});
      throw err;
    }
  })();
  const [, ab] = await Promise.all([writePromise, readPromise]);
  return new Uint8Array(ab);
}

async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  return runTransformStream(new CompressionStream('deflate-raw'), bytes);
}

/**
 * Inflate with a hard output cap: a member that expands past its declared size is
 * rejected as soon as it crosses the cap, so a zip bomb never fills memory.
 */
async function inflateRawBounded(bytes: Uint8Array, maxOut: number): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(new Uint8Array(bytes)).then(() => writer.close()).catch(() => {});
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxOut) {
        await reader.cancel().catch(() => {});
        throw new IntakeError('ZIP member expands past its declared size');
      }
      chunks.push(value);
    }
  } catch (err) {
    if (err instanceof IntakeError) throw err;
    throw new IntakeError('Corrupt ZIP member deflate stream');
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

export class IntakeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IntakeError';
  }
}

function readUInt16LE(b: Uint8Array, off: number): number {
  return b[off] | (b[off + 1] << 8);
}

function readUInt32LE(b: Uint8Array, off: number): number {
  return (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0;
}

function writeUInt16LE(b: Uint8Array, off: number, v: number) {
  b[off] = v & 0xff;
  b[off + 1] = (v >>> 8) & 0xff;
}

function writeUInt32LE(b: Uint8Array, off: number, v: number) {
  b[off] = v & 0xff;
  b[off + 1] = (v >>> 8) & 0xff;
  b[off + 2] = (v >>> 16) & 0xff;
  b[off + 3] = (v >>> 24) & 0xff;
}

export interface ScreeningEvent {
  level: 'repair' | 'advisory' | 'review';
  rule?: string;
  code?: string;
  message?: string;
  member?: string;
  case_id?: string;
  row_id?: string;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Bounded ZIP reader rejecting traversal, encryption, symlinks, and collisions,
 * while safely unwrapping a harmless outer directory and collapsing identical twins.
 */
export async function readZipMembers(
  raw: Uint8Array,
  maxZipBytes: number = MAX_V21_TOTAL_BYTES,
  options: { requireV21Roots?: boolean } = {}
): Promise<{ members: Map<string, Uint8Array>; events: ScreeningEvent[] }> {
  if (raw.length === 0 || raw.length > maxZipBytes || raw.length < 22) {
    throw new IntakeError(`Compressed ZIP size outside allowed bounds (1..${maxZipBytes} bytes)`);
  }

  const minOffset = Math.max(0, raw.length - 65557);
  let eocdOffset = -1;
  for (let pos = raw.length - 22; pos >= minOffset; pos--) {
    if (readUInt32LE(raw, pos) === 0x06054b50) {
      const commentLen = readUInt16LE(raw, pos + 20);
      if (pos + 22 + commentLen === raw.length) {
        eocdOffset = pos;
        break;
      }
    }
  }
  if (eocdOffset === -1) {
    throw new IntakeError('File is not a valid zip file (EOCD not found)');
  }

  const totalEntries = readUInt16LE(raw, eocdOffset + 10);
  const cdSize = readUInt32LE(raw, eocdOffset + 12);
  const cdOffset = readUInt32LE(raw, eocdOffset + 16);

  if (totalEntries === 0 || totalEntries > MAX_V21_MEMBERS || cdOffset + cdSize > eocdOffset) {
    throw new IntakeError('ZIP member count or Central Directory outside V21 bounds');
  }

  const decoder = new TextDecoder('utf-8', { fatal: true });
  let files = new Map<string, Uint8Array>();
  const events: ScreeningEvent[] = [];
  const foldedMap = new Map<string, string>();
  const directories = new Set<string>();
  let totalExpanded = 0;
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > cdOffset + cdSize || readUInt32LE(raw, cursor) !== 0x02014b50) {
      throw new IntakeError('Corrupt ZIP Central Directory entry');
    }

    const flags = readUInt16LE(raw, cursor + 8);
    const method = readUInt16LE(raw, cursor + 10);
    const expectedCrc = readUInt32LE(raw, cursor + 16);
    const compSize = readUInt32LE(raw, cursor + 20);
    const uncompSize = readUInt32LE(raw, cursor + 24);
    const nameLen = readUInt16LE(raw, cursor + 28);
    const extraLen = readUInt16LE(raw, cursor + 30);
    const commentLen = readUInt16LE(raw, cursor + 32);
    const extAttr = readUInt32LE(raw, cursor + 38);
    const localHeaderOff = readUInt32LE(raw, cursor + 42);

    if ((flags & 1) !== 0 || (method !== 0 && method !== 8)) {
      throw new IntakeError('Unsupported or encrypted ZIP entry encoding');
    }
    if (uncompSize > MAX_V21_MEMBER_BYTES) {
      throw new IntakeError('Expanded ZIP member exceeds 8 MiB limit');
    }
    totalExpanded += uncompSize;
    if (totalExpanded > MAX_V21_TOTAL_BYTES) {
      throw new IntakeError('Expanded ZIP total exceeds 32 MiB V21 bound');
    }

    const filename = decoder.decode(raw.subarray(cursor + 46, cursor + 46 + nameLen));
    const isDir = filename.endsWith('/');
    const cleanPath = isDir ? filename.slice(0, -1) : filename;
    const parts = cleanPath.split('/');

    if (
      parts.length > 64 ||
      filename.length > 4096 ||
      parts.some((p) => p === '' || p === '.' || p === '..' || p.includes(':') || p.includes('\\'))
    ) {
      throw new IntakeError(`Invalid ZIP member path: ${filename}`);
    }

    for (let prefixIdx = 1; prefixIdx <= parts.length; prefixIdx++) {
      const sub = parts.slice(0, prefixIdx).join('/');
      const folded = sub.normalize('NFC').toLowerCase();
      const prev = foldedMap.get(folded);
      if (prev && prev !== sub) {
        throw new IntakeError(`Ambiguous path spelling in ZIP: ${sub}`);
      }
      foldedMap.set(folded, sub);
      if (prefixIdx < parts.length) {
        directories.add(sub);
      }
    }

    const unixMode = (extAttr >>> 16) & 0xf000;
    if (isDir) {
      if ((unixMode !== 0 && unixMode !== 0x4000) || uncompSize !== 0) {
        throw new IntakeError('Invalid ZIP directory entry');
      }
      directories.add(cleanPath);
      events.push({ level: 'repair', rule: 'omit_empty_directory_entry', member: cleanPath });
      cursor += 46 + nameLen + extraLen + commentLen;
      continue;
    }

    if (unixMode !== 0 && unixMode !== 0x8000) {
      throw new IntakeError('ZIP member must be a regular file');
    }

    if (localHeaderOff + 30 > cdOffset || readUInt32LE(raw, localHeaderOff) !== 0x04034b50) {
      throw new IntakeError('Corrupt ZIP Local File Header');
    }

    const lfhNameLen = readUInt16LE(raw, localHeaderOff + 26);
    const lfhExtraLen = readUInt16LE(raw, localHeaderOff + 28);
    const dataStart = localHeaderOff + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > cdOffset) {
      throw new IntakeError('ZIP member compressed payload out of bounds');
    }

    const compSlice = raw.subarray(dataStart, dataEnd);
    const data = method === 0 ? new Uint8Array(compSlice) : await inflateRawBounded(compSlice, uncompSize);
    if (data.length !== uncompSize || crc32Bytes(data) !== expectedCrc) {
      throw new IntakeError(`Corrupt ZIP member checksum or length: ${cleanPath}`);
    }

    const existing = files.get(cleanPath);
    if (existing) {
      if (!bytesEqual(existing, data)) {
        throw new IntakeError(`Conflicting duplicate ZIP member: ${cleanPath}`);
      }
      events.push({ level: 'repair', rule: 'collapse_identical_member', member: cleanPath });
    } else {
      files.set(cleanPath, data);
    }

    cursor += 46 + nameLen + extraLen + commentLen;
  }

  for (const dir of directories) {
    if (files.has(dir)) {
      throw new IntakeError(`File/directory collision: ${dir}`);
    }
  }

  // Unwrap harmless shared outer folder when MANIFEST.json resides inside one top folder
  if (!files.has('MANIFEST.json')) {
    const candidates = Array.from(files.keys())
      .filter((k) => k.endsWith('/MANIFEST.json'))
      .map((k) => k.slice(0, -'MANIFEST.json'.length));
    if (candidates.length === 1) {
      const prefix = candidates[0];
      const keys = Array.from(files.keys());
      if (keys.every((k) => k.startsWith(prefix))) {
        const unwrapped = new Map<string, Uint8Array>();
        for (const [k, v] of files.entries()) {
          unwrapped.set(k.slice(prefix.length), v);
        }
        files = unwrapped;
        events.push({ level: 'repair', rule: 'remove_shared_folder', member: prefix });
      }
    }
  }

  if (options.requireV21Roots !== false) {
    for (const root of ROOT_FILES) {
      if (!files.has(root)) {
        throw new IntakeError(`Missing V21 root member: ${root}`);
      }
    }
  }

  return { members: files, events };
}

/**
 * Computes a deterministic canonical inner-content SHA-256 across all sorted non-directory
 * entries of any valid ZIP archive (stored or deflated).
 */
export async function computeZipContentSha256(
  raw: Uint8Array,
  maxZipBytes: number = MAX_V21_TOTAL_BYTES
): Promise<string | null> {
  try {
    const { members } = await readZipMembers(raw, maxZipBytes, { requireV21Roots: false });
    if (members.size === 0) return null;
    const encoder = new TextEncoder();
    const sortedPaths = Array.from(members.keys()).sort();
    const chunks: Uint8Array[] = [];
    let totalLen = 0;
    for (const entryPath of sortedPaths) {
      const data = members.get(entryPath)!;
      const header = encoder.encode(`${entryPath}\0${data.byteLength}\0`);
      chunks.push(header, data);
      totalLen += header.byteLength + data.byteLength;
    }
    const combined = new Uint8Array(totalLen);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return await sha256Hex(combined);
  } catch {
    return null;
  }
}

/**
 * Seals sorted members into a canonical deterministic deflated ZIP archive.
 */
export async function buildCanonicalZip(members: Map<string, Uint8Array>): Promise<Uint8Array<ArrayBuffer>> {
  const names = Array.from(members.keys()).sort();
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const name of names) {
    const content = members.get(name)!;
    const nameBytes = encoder.encode(name);
    const compressed = await deflateRaw(content);
    const crc = crc32Bytes(content);

    const lfh = new Uint8Array(30 + nameBytes.length);
    writeUInt32LE(lfh, 0, 0x04034b50);
    writeUInt16LE(lfh, 4, 20);
    writeUInt16LE(lfh, 8, 8);
    writeUInt32LE(lfh, 14, crc);
    writeUInt32LE(lfh, 18, compressed.length);
    writeUInt32LE(lfh, 22, content.length);
    writeUInt16LE(lfh, 26, nameBytes.length);
    lfh.set(nameBytes, 30);

    const cd = new Uint8Array(46 + nameBytes.length);
    writeUInt32LE(cd, 0, 0x02014b50);
    writeUInt16LE(cd, 4, (3 << 8) | 20);
    writeUInt16LE(cd, 6, 20);
    writeUInt16LE(cd, 10, 8);
    writeUInt32LE(cd, 16, crc);
    writeUInt32LE(cd, 20, compressed.length);
    writeUInt32LE(cd, 24, content.length);
    writeUInt16LE(cd, 28, nameBytes.length);
    writeUInt32LE(cd, 38, (0o100600 << 16) >>> 0);
    writeUInt32LE(cd, 42, offset);
    cd.set(nameBytes, 46);

    localParts.push(lfh, compressed);
    cdParts.push(cd);
    offset += lfh.length + compressed.length;
  }

  const cdSize = cdParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  writeUInt32LE(eocd, 0, 0x06054b50);
  writeUInt16LE(eocd, 8, names.length);
  writeUInt16LE(eocd, 10, names.length);
  writeUInt32LE(eocd, 12, cdSize);
  writeUInt32LE(eocd, 16, offset);

  const totalLen = offset + cdSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const part of localParts) {
    out.set(part, pos);
    pos += part.length;
  }
  for (const part of cdParts) {
    out.set(part, pos);
    pos += part.length;
  }
  out.set(eocd, pos);
  return out;
}

export function normalizeLabel(raw: unknown): string {
  const s = String(raw || 'unspecified').normalize('NFC').toLowerCase();
  let words = '';
  let inSpace = true;
  for (const ch of s) {
    if (LETTER_NUM_COMBINED.test(ch)) {
      words += ch;
      inSpace = false;
    } else if (!inSpace) {
      words += '_';
      inSpace = true;
    }
  }
  const trimmed = words.replace(/^_+|_+$/g, '').slice(0, 96);
  return trimmed || 'unspecified';
}

function tokenizeBigrams(texts: string[]): { sketch: number[]; tokenCount: number } {
  const sampleSet = new Set<number>();
  let tokenCount = 0;

  for (const text of texts) {
    let previous: string | null = null;
    let foundPair = false;
    let current = '';

    const emit = (tok: string) => {
      const normalizedTok = tok.replace(/\d+/g, '#');
      tokenCount += 1;
      if (previous !== null) {
        sampleSet.add(shortHash32(`${previous}\0${normalizedTok}`));
        foundPair = true;
      }
      previous = normalizedTok;
    };

    for (const ch of text.normalize('NFC').toLowerCase()) {
      if (LETTER_NUM_COMBINED.test(ch)) {
        current += ch;
      } else {
        if (current) {
          emit(current);
          current = '';
        }
        if (MATH_OP.test(ch)) {
          emit(ch);
        }
      }
    }
    if (current) {
      emit(current);
    }
    if (previous !== null && !foundPair) {
      sampleSet.add(shortHash32(`\0${previous}`));
    }
  }

  const sorted = Array.from(sampleSet).sort((a, b) => a - b).slice(0, SKETCH_SIZE);
  return { sketch: sorted, tokenCount };
}

function shortHash32(input: string): number {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (code + i), 0x85ebca6b) >>> 0;
  }
  // Keep within 53-bit exact JS safe integer range (0 .. 2^53 - 1)
  return (h1 & 0x1fffff) * 0x100000000 + h2;
}

export function sketchSimilarity(left: number[], right: number[]): number {
  if (!left.length || !right.length) return 0;
  const maxVal = Math.min(
    left.length === SKETCH_SIZE ? left[left.length - 1] : Number.POSITIVE_INFINITY,
    right.length === SKETCH_SIZE ? right[right.length - 1] : Number.POSITIVE_INFINITY
  );
  const a = new Set(left.filter((v) => v <= maxVal));
  const b = new Set(right.filter((v) => v <= maxVal));
  let inter = 0;
  for (const v of a) {
    if (b.has(v)) inter += 1;
  }
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
}

export function extractKeys(view: CaseProjection['view_json']): string[] {
  const keys: string[] = [];
  const fields = ['user', 'sources', 'work', 'mechanism'] as const;
  for (const field of fields) {
    const sketch = view[field];
    if (!sketch || sketch.length === 0) continue;
    const minima = new Map<number, number>();
    for (const h of sketch) {
      const slot = h % SKETCH_BINS;
      if (!minima.has(slot)) minima.set(slot, h);
    }
    const ordered = Array.from(minima.entries()).sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < ordered.length; i++) {
      const [s1, h1] = ordered[i];
      const [s2, h2] = ordered[(i + 1) % ordered.length];
      keys.push(`${field}:${s1}:${h1.toString(16)}:${s2}:${h2.toString(16)}`);
    }
  }
  return keys;
}

export function detectKeywords(caseObj: Record<string, unknown>): string[] {
  const msgs = Array.isArray(caseObj.messages) ? caseObj.messages : [];
  const fields: string[] = [
    String(caseObj.domain || ''),
    String(caseObj.family || ''),
    ...msgs
      .filter((m): m is { role?: string; content?: string } => Boolean(m && typeof m === 'object' && (m as { role?: string }).role === 'user'))
      .map((m) => String(m.content || '')),
  ];
  const joined = ` ${normalizeLabel(fields.join(' ')).replace(/_/g, ' ')} `;
  const out: string[] = [];
  for (const [tag, phrases] of Object.entries(KEYWORDS)) {
    if (phrases.some((p) => joined.includes(` ${normalizeLabel(p).replace(/_/g, ' ')} `))) {
      out.push(tag);
    }
  }
  return out;
}

function normalizeTurnSegments(text: string, literals: Set<string>): [string, string][] {
  if (COPY_CUE_REGEX.test(text)) {
    return [['verbatim-turn', text]];
  }
  const spans: [number, number][] = [];
  for (const rx of [QUOTED_REGEX, IDENTIFIER_REGEX]) {
    rx.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rx.exec(text)) !== null) {
      spans.push([m.index, m.index + m[0].length]);
    }
  }
  for (const lit of literals) {
    let idx = text.indexOf(lit);
    while (idx >= 0) {
      spans.push([idx, idx + lit.length]);
      idx = text.indexOf(lit, idx + lit.length);
    }
  }
  spans.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [lo, hi] of spans) {
    if (merged.length && lo < merged[merged.length - 1][1]) {
      merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], hi);
    } else {
      merged.push([lo, hi]);
    }
  }
  const out: [string, string][] = [];
  let end = 0;
  for (const [lo, hi] of merged) {
    if (end < lo) {
      const piece = text.slice(end, lo).normalize('NFC').toLowerCase().replace(/\s+/g, ' ');
      if (piece) out.push(['prose', piece]);
    }
    const lit = text.slice(lo, hi);
    if (lit) out.push(['verbatim', lit]);
    end = hi;
  }
  if (end < text.length) {
    const tail = text.slice(end).normalize('NFC').toLowerCase().replace(/\s+/g, ' ');
    if (tail) out.push(['prose', tail]);
  }
  if (out.length && out[0][0] === 'prose') out[0][1] = out[0][1].trimStart();
  if (out.length && out[out.length - 1][0] === 'prose') {
    out[out.length - 1][1] = out[out.length - 1][1].trimEnd();
  }
  return out.filter((pair) => pair[1].length > 0);
}

export interface CaseProjection {
  cid: string;
  root_cid: string;
  is_root: boolean;
  variant_relation: string;
  track: string;
  language: string;
  difficulty: string;
  family: string;
  domain: string;
  keywords: string[];
  novelty_signals: {
    decision: string | null;
    sources_of_authority: string[];
    evidence_conflicts: string[];
    verification_methods: string[];
    /** Format-specific extras (e.g. r12 check_type / has_tools). */
    [extra: string]: unknown;
  };
  raw_sha256: string;
  norm_sha256: string;
  view_json: {
    user: number[];
    sources: number[];
    work: number[];
    history: number[];
    mechanism: number[];
    user_words: number;
    source_words: number;
    work_words: number;
    exhibit_count: number;
    source_bytes: string[];
  };
  keys: string[];
}

export interface ScreenedArchive {
  batch_id: string;
  source_sha256: string;
  candidate_sha256: string;
  repaired_bytes: Uint8Array<ArrayBuffer>;
  projection_hash: string;
  case_count: number;
  role_row_count: number;
  events: ScreeningEvent[];
  cases: CaseProjection[];
  role_pairs: {
    input_sha256: string;
    target_sha256: string;
    case_id: string;
    row_id: string;
    operation: string;
  }[];
  defects: string[];
}

export interface ExistingCaseIndexRecord {
  cid: string;
  batch_id: string;
  root_cid: string;
  is_root: boolean;
  uploaded_by?: string | null;
  raw_sha256: string;
  norm_sha256: string;
  view_json: CaseProjection['view_json'];
}

export function evaluateNearMatch(
  a: CaseProjection['view_json'],
  b: CaseProjection['view_json']
): Record<string, unknown> | null {
  const q = sketchSimilarity(a.user, b.user);
  const s = sketchSimilarity(a.sources, b.sources);
  const w = sketchSimilarity(a.work, b.work);
  const h = sketchSimilarity(a.history, b.history);
  const m = sketchSimilarity(a.mechanism, b.mechanism);
  const sameDocs =
    a.source_bytes.length > 0 &&
    a.source_bytes.length === b.source_bytes.length &&
    a.source_bytes.every((v, i) => v === b.source_bytes[i]);
  const sourcesPresent = a.exhibit_count > 0 || b.exhibit_count > 0;
  const longQuestion = Math.min(a.user_words, b.user_words) >= 8;
  const workSpecific = Math.min(a.work_words, b.work_words) >= 7 && w >= 0.6;
  const substantialSource = Math.min(a.source_words, b.source_words) >= 8;

  let reason: string | null = null;
  if (sourcesPresent) {
    if ((sameDocs || (substantialSource && s >= 0.68)) && (q >= 0.39 || workSpecific)) {
      reason = 'similar request or workflow and overlapping source content';
    } else if (q >= 0.69 && longQuestion && (s >= 0.28 || workSpecific || h >= 0.64)) {
      reason = 'substantial request overlap corroborated by workflow, history or exhibits';
    }
  } else if (
    q >= 0.68 &&
    (longQuestion ||
      workSpecific ||
      (a.history.length === 0 && b.history.length === 0 && q >= 0.95 && Math.min(a.user_words, b.user_words) >= 2))
  ) {
    reason = 'matching self-contained request wording or numeric template';
  } else if (q >= 0.4 && workSpecific) {
    reason = 'similar self-contained request and corroborating workflow';
  }

  if (
    !reason &&
    m >= 0.72 &&
    Math.min(a.mechanism.length, b.mechanism.length) >= 7 &&
    (q >= 0.17 || (substantialSource && s >= 0.24) || workSpecific)
  ) {
    reason = 'repeated obligation slots, observables or estimators corroborated by request, workflow or sources';
  }

  if (!reason) return null;
  return {
    reason,
    user_bigram_jaccard: Number(q.toFixed(4)),
    source_bigram_jaccard: Number(s.toFixed(4)),
    workflow_bigram_jaccard: Number(w.toFixed(4)),
    history_bigram_jaccard: Number(h.toFixed(4)),
    mechanism_bigram_jaccard: Number(m.toFixed(4)),
    same_exhibit_bytes: sameDocs,
  };
}

export async function screenV21Archive(
  raw: Uint8Array,
  maxZipBytes: number = MAX_V21_TOTAL_BYTES,
  options: { buildRepairedZip?: boolean } = {}
): Promise<ScreenedArchive> {
  const sourceSha = await sha256Hex(raw);
  const { members, events } = await readZipMembers(raw, maxZipBytes);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const encoder = new TextEncoder();

  // Deterministic repairs on root control text (CRLF -> LF, strip BOM cleanly if pin matches)
  const repaired = new Map<string, Uint8Array>(members);
  const manifestRawBytes = repaired.get('MANIFEST.json')!;
  const manifestText = decoder.decode(manifestRawBytes).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (manifestText.includes('\r') || manifestText.includes('\0')) {
    throw new IntakeError('MANIFEST.json contains invalid bare CR or NUL byte');
  }
  const manifest = JSON.parse(manifestText) as Record<string, unknown>;
  if (!Array.isArray(manifest.files)) {
    throw new IntakeError('MANIFEST.json needs its original file inventory');
  }

  for (const ctrl of ['CASES.jsonl', 'ROLE-CANDIDATES.jsonl', 'coverage.json']) {
    const rawBytes = repaired.get(ctrl)!;
    const origSha = await sha256Hex(rawBytes);
    const pin = (manifest.files as { path?: string; bytes?: number; sha256?: string }[]).find(
      (f) => f.path === ctrl
    );
    let normalized = decoder.decode(rawBytes).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
    if (ctrl.endsWith('.jsonl')) {
      const lines = normalized.split('\n').filter((l) => l.trim().length > 0);
      normalized = lines.join('\n') + (lines.length && normalized.endsWith('\n') ? '\n' : '');
    }
    const normalizedBytes = encoder.encode(normalized);
    if (pin && pin.sha256 === origSha && pin.sha256 !== (await sha256Hex(normalizedBytes))) {
      // Pin already covers original bytes cleanly; preserve pin integrity
    } else if (!bytesEqual(rawBytes, normalizedBytes)) {
      repaired.set(ctrl, normalizedBytes);
      events.push({ level: 'repair', rule: 'normalize_control_text', member: ctrl });
    }
  }

  const batchId = typeof manifest.batch_id === 'string' && ID_REGEX.test(manifest.batch_id)
    ? manifest.batch_id
    : '';
  if (!batchId) {
    throw new IntakeError('MANIFEST.json missing valid batch_id');
  }

  // Strictly enforce partition === 'train' to keep evaluation data private
  if (manifest.partition !== 'train') {
    throw new IntakeError('Only author-supplied train-partition candidates can enter this index');
  }

  const casesText = decoder.decode(repaired.get('CASES.jsonl')!);
  const rowsText = decoder.decode(repaired.get('ROLE-CANDIDATES.jsonl')!);
  const coverageObj = JSON.parse(decoder.decode(repaired.get('coverage.json')!)) as Record<string, unknown>;

  const cases = casesText
    .split('\n')
    .filter((l) => l.trim().length > 0)
    .map((l) => JSON.parse(l) as Record<string, unknown>);
  const rows = rowsText
    .split('\n')
    .filter((l) => l.trim().length > 0)
    .map((l) => JSON.parse(l) as Record<string, unknown>);

  if (cases.length === 0 || rows.length === 0) {
    throw new IntakeError('V21 archive needs non-empty CASES.jsonl and ROLE-CANDIDATES.jsonl');
  }

  const brief = coverageObj.authoring_brief as Record<string, unknown> | undefined;
  if (!brief || brief.batch_id !== batchId || brief.track !== manifest.track) {
    throw new IntakeError('coverage.json authoring_brief batch_id or track mismatch');
  }

  const caseById = new Map<string, Record<string, unknown>>();
  for (const c of cases) {
    const cid = String(c.id || '');
    if (!ID_REGEX.test(cid) || !cid.startsWith(batchId) || cid === batchId) {
      throw new IntakeError(`Invalid or un-prefixed case id: ${cid}`);
    }
    if (c.partition !== 'train') {
      throw new IntakeError(`Case ${cid} partition is not 'train'; evaluation data rejected`);
    }
    if (caseById.has(cid)) {
      throw new IntakeError(`Duplicate case id in archive: ${cid}`);
    }
    const work = c.workplace as Record<string, unknown> | undefined;
    if (
      !work ||
      ['requester_role', 'trigger', 'needed_deliverable', 'next_use'].some(
        (k) => typeof work[k] !== 'string' || !(work[k] as string).trim()
      )
    ) {
      throw new IntakeError(`Case ${cid} missing required workplace metadata`);
    }
    caseById.set(cid, c);
  }

  // Validate variant links cleanly
  for (const c of cases) {
    const parent = c.parent_case_id;
    const rel = String(c.variant_relation || '');
    if (parent === null) {
      if (rel !== 'primary') {
        throw new IntakeError(`Root case ${c.id} must declare variant_relation='primary'`);
      }
    } else if (
      typeof parent !== 'string' ||
      !caseById.has(parent) ||
      caseById.get(parent)!.parent_case_id !== null ||
      !VALID_LINKS.has(rel)
    ) {
      throw new IntakeError(`Invalid variant relation in case ${c.id}`);
    }
  }

  const rolePairs: ScreenedArchive['role_pairs'] = [];
  for (const r of rows) {
    const rid = String(r.id || '');
    const cid = String(r.case_id || '');
    const op = String(r.operation || '');
    if (!ID_REGEX.test(rid) || !rid.startsWith(batchId) || caseById.has(rid)) {
      throw new IntakeError(`Invalid or colliding role row id: ${rid}`);
    }
    if (!caseById.has(cid) || !VALID_OPS.has(op) || r.partition !== 'train') {
      throw new IntakeError(`Invalid role row case/operation/partition on ${rid}`);
    }
    if (typeof r.target !== 'string' || r.target.includes('\ufeff')) {
      throw new IntakeError(`Invalid target on role row ${rid}`);
    }
    if (op === 'EXTRACT' || op === 'TRACE') {
      const inpHash = await sha256Hex(JSON.stringify([op, r.input]));
      const tgtHash = await sha256Hex(r.target);
      rolePairs.push({ input_sha256: inpHash, target_sha256: tgtHash, case_id: cid, row_id: rid, operation: op });
    }
  }

  // Project each case into persistent normalized hashes, sketches, keywords, and novelty signals
  const projections: CaseProjection[] = [];
  for (const c of cases) {
    const cid = String(c.id);
    const msgs = Array.isArray(c.messages) ? (c.messages as { role: string; content: string }[]) : [];
    if (msgs.length === 0) {
      throw new IntakeError(`Missing conversation turns in ${cid}`);
    }
    for (let i = 0; i < msgs.length; i++) {
      const expectedRole = i % 2 === 0 ? 'user' : 'assistant';
      if (msgs[i]?.role !== expectedRole || typeof msgs[i]?.content !== 'string' || !msgs[i].content.trim()) {
        throw new IntakeError(`Invalid conversation turn order/content in ${cid}`);
      }
    }
    const visible = msgs[msgs.length - 1].role === 'assistant' ? msgs.slice(0, -1) : msgs;
    const userTurns = visible.filter((m) => m.role === 'user').map((m) => m.content);
    const assistantTurns = visible.filter((m) => m.role === 'assistant').map((m) => m.content);

    const literals = new Set<string>();
    const mechanismTexts: string[] = [];
    const conflictTypes = new Set<string>();
    const methods = new Set<string>();

    const ledgerPath = typeof c.ledger_path === 'string' ? c.ledger_path : null;
    if (!ledgerPath || !repaired.has(ledgerPath)) {
      throw new IntakeError(`Case ${cid} missing case-local ledger`);
    }
    const ledger = JSON.parse(decoder.decode(repaired.get(ledgerPath)!)) as Record<string, unknown>;
    if (ledger.gate !== c.status) {
      throw new IntakeError(`Case ${cid} status disagrees with ledger gate`);
    }
    if (Array.isArray(ledger.obligations)) {
      for (const obl of ledger.obligations as { kind?: string; clause?: string; slot?: string }[]) {
        if (obl.kind === 'exact_content' && obl.clause) literals.add(obl.clause);
        if (obl.slot) mechanismTexts.push(obl.slot);
      }
    }
    if (Array.isArray(ledger.tensions)) {
      for (const t of ledger.tensions as { type?: string }[]) {
        if (t.type) conflictTypes.add(String(t.type));
      }
    }
    if (Array.isArray(ledger.claims)) {
      for (const cl of ledger.claims as { source?: string }[]) {
        if (cl.source) methods.add(String(cl.source));
      }
    }

    const checksPath = typeof c.checks_path === 'string' ? c.checks_path : null;
    if (!checksPath || !repaired.has(checksPath)) {
      throw new IntakeError(`Case ${cid} missing checks metadata`);
    }
    const checks = JSON.parse(decoder.decode(repaired.get(checksPath)!)) as Record<string, unknown>;
    if (Array.isArray(checks.claim_contracts)) {
      for (const contract of checks.claim_contracts as Record<string, unknown>[]) {
        if (typeof contract?.observable === 'string') mechanismTexts.push(contract.observable);
      }
    }

    const exhibits = Array.isArray(c.exhibits) ? (c.exhibits as Record<string, unknown>[]) : [];
    const docs: unknown[][] = [];
    const sourceTexts: string[] = [];
    const sourceDigests: string[] = [];
    const authorities = new Set<string>();

    for (const ex of exhibits) {
      const exPath = String(ex.path || '');
      const exBytes = repaired.get(exPath);
      if (!exBytes) {
        throw new IntakeError(`Case ${cid} missing exhibit file ${exPath}`);
      }
      const exSha = await sha256Hex(exBytes);
      if (exSha !== ex.sha256) {
        throw new IntakeError(`Exhibit digest mismatch in ${cid}: ${ex.id}`);
      }
      sourceDigests.push(exSha);
      if (ex.authority !== undefined && ex.authority !== null) {
        authorities.add(String(ex.authority));
      }
      docs.push([ex.id, exSha, ex.authority ?? null, ex.first_visible_turn ?? null, ex.title ?? null, ex.kind ?? null]);
      try {
        sourceTexts.push(new TextDecoder('utf-8', { fatal: true }).decode(exBytes));
      } catch {
        // Binary exhibits participate in digest identity
      }
    }
    docs.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    sourceDigests.sort();

    const rawSha = await sha256Hex(
      JSON.stringify([visible.map((m) => [m.role, m.content]), docs])
    );
    const normSha = await sha256Hex(
      JSON.stringify([visible.map((m) => [m.role, normalizeTurnSegments(m.content, literals)]), docs])
    );

    const wp = c.workplace as Record<string, unknown>;
    const reqSketch = tokenizeBigrams(userTurns);
    const srcSketch = tokenizeBigrams(sourceTexts);
    const workSketch = tokenizeBigrams([String(wp.trigger || ''), String(wp.needed_deliverable || ''), String(wp.next_use || '')]);
    const histSketch = tokenizeBigrams(assistantTurns);
    const mechSketch = tokenizeBigrams(mechanismTexts);

    const view_json: CaseProjection['view_json'] = {
      user: reqSketch.sketch,
      sources: srcSketch.sketch,
      work: workSketch.sketch,
      history: histSketch.sketch,
      mechanism: mechSketch.sketch,
      user_words: reqSketch.tokenCount,
      source_words: srcSketch.tokenCount,
      work_words: workSketch.tokenCount,
      exhibit_count: docs.length,
      source_bytes: sourceDigests,
    };

    projections.push({
      cid,
      root_cid: typeof c.parent_case_id === 'string' ? c.parent_case_id : cid,
      is_root: c.parent_case_id === null,
      variant_relation: String(c.variant_relation || 'primary'),
      track: normalizeLabel(c.track),
      language: normalizeLabel(c.language),
      difficulty: normalizeLabel(c.difficulty),
      family: normalizeLabel(c.family),
      domain: normalizeLabel(c.domain),
      keywords: detectKeywords(c),
      novelty_signals: {
        decision: c.status ? String(c.status) : null,
        sources_of_authority: Array.from(authorities).sort(),
        evidence_conflicts: Array.from(conflictTypes).sort(),
        verification_methods: Array.from(methods).sort(),
      },
      raw_sha256: rawSha,
      norm_sha256: normSha,
      view_json,
      keys: extractKeys(view_json),
    });
  }

  const shouldBuildZip = options.buildRepairedZip !== false;
  const sealed = shouldBuildZip ? await buildCanonicalZip(repaired) : new Uint8Array(0);
  const candidateSha = shouldBuildZip ? await sha256Hex(sealed) : sourceSha;
  const projectionHash = await sha256Hex(
    JSON.stringify({
      cases: projections.map((p) => [p.cid, p.root_cid, p.raw_sha256, p.norm_sha256]),
      roles: rolePairs.map((rp) => [rp.input_sha256, rp.target_sha256]),
    })
  );

  return {
    batch_id: batchId,
    source_sha256: sourceSha,
    candidate_sha256: candidateSha,
    repaired_bytes: sealed,
    projection_hash: projectionHash,
    case_count: projections.length,
    role_row_count: rows.length,
    events,
    cases: projections,
    role_pairs: rolePairs,
    defects: [],
  };
}

export function assessDiversityAgainstIndex(
  incoming: ScreenedArchive,
  existingCases: ExistingCaseIndexRecord[],
  existingRoles: { input_sha256: string; target_sha256: string; batch_id: string }[],
  callerUserId: string | null,
  isAdmin: boolean
) {
  const exactMatches: {
    submitted_case_id: string;
    matches: Record<string, unknown>[];
  }[] = [];
  const nearMatches: {
    submitted_case_id: string;
    candidate_match_count: number;
    matches: Record<string, unknown>[];
  }[] = [];
  const roleConflicts: {
    input_sha256: string;
    candidate_targets: string[];
    stored_batches: string[];
  }[] = [];

  const localCases: ExistingCaseIndexRecord[] = [];

  const sanitizeWitness = (
    ownerBatchId: string,
    ownerCaseId: string,
    ownerUserId: string | null | undefined,
    extra: Record<string, unknown>
  ) => {
    const isLocal = ownerBatchId === incoming.batch_id;
    const authorizedToSeeIds = isAdmin || (callerUserId && ownerUserId === callerUserId);
    const entry: Record<string, unknown> = {
      scope: isLocal ? 'this_upload' : 'indexed_corpus',
      ...extra,
    };
    if (isLocal) {
      entry.submitted_peer_case_id = ownerCaseId;
    } else if (authorizedToSeeIds) {
      entry.prior_batch_id = ownerBatchId;
      entry.prior_case_id = ownerCaseId;
    }
    return entry;
  };

  for (const row of incoming.cases) {
    const pool = [...existingCases, ...localCases];
    const exactHits = pool.filter(
      (ex) => ex.raw_sha256 === row.raw_sha256 || ex.norm_sha256 === row.norm_sha256
    );
    if (exactHits.length > 0) {
      exactMatches.push({
        submitted_case_id: row.cid,
        matches: exactHits.slice(0, WITNESSES_PER_CASE).map((hit) =>
          sanitizeWitness(hit.batch_id, hit.cid, hit.uploaded_by, {
            reason:
              hit.raw_sha256 === row.raw_sha256
                ? 'identical visible history and exhibits'
                : 'normalized visible history and identical exhibits',
          })
        ),
      });
    } else {
      const hits: { hit: ExistingCaseIndexRecord; scores: Record<string, unknown> }[] = [];
      for (const candidate of pool) {
        if (candidate.batch_id === incoming.batch_id && candidate.root_cid === row.root_cid) {
          continue; // Legitimate linked sibling under the same root
        }
        const scores = evaluateNearMatch(row.view_json, candidate.view_json);
        if (scores) hits.push({ hit: candidate, scores });
      }
      if (hits.length > 0) {
        hits.sort(
          (a, b) =>
            Number(b.scores.user_bigram_jaccard || 0) - Number(a.scores.user_bigram_jaccard || 0) ||
            a.hit.cid.localeCompare(b.hit.cid)
        );
        nearMatches.push({
          submitted_case_id: row.cid,
          candidate_match_count: hits.length,
          matches: hits.slice(0, WITNESSES_PER_CASE).map(({ hit, scores }) =>
            sanitizeWitness(hit.batch_id, hit.cid, hit.uploaded_by, {
              reason: scores.reason,
              similarity: {
                request: scores.user_bigram_jaccard,
                source: scores.source_bigram_jaccard,
                workflow: scores.workflow_bigram_jaccard,
                history: scores.history_bigram_jaccard,
                mechanism: scores.mechanism_bigram_jaccard,
              },
              same_exhibit_bytes: scores.same_exhibit_bytes,
            })
          ),
        });
      }
    }

    localCases.push({
      cid: row.cid,
      batch_id: incoming.batch_id,
      root_cid: row.root_cid,
      is_root: row.is_root,
      uploaded_by: callerUserId,
      raw_sha256: row.raw_sha256,
      norm_sha256: row.norm_sha256,
      view_json: row.view_json,
    });
  }

  const byInput = new Map<string, Set<string>>();
  for (const rp of incoming.role_pairs) {
    if (!byInput.has(rp.input_sha256)) byInput.set(rp.input_sha256, new Set());
    byInput.get(rp.input_sha256)!.add(rp.target_sha256);
  }
  for (const [inp, incTargets] of byInput.entries()) {
    const stored = existingRoles.filter((er) => er.input_sha256 === inp);
    const allTargets = new Set([...incTargets, ...stored.map((s) => s.target_sha256)]);
    if (allTargets.size > 1) {
      roleConflicts.push({
        input_sha256: inp,
        candidate_targets: Array.from(incTargets).sort(),
        stored_batches: isAdmin ? Array.from(new Set(stored.map((s) => s.batch_id))).sort() : [],
      });
    }
  }

  let decision: 'PASS' | 'REJECT' | 'REVIEW' = 'PASS';
  if (exactMatches.length > 0) decision = 'REJECT';
  else if (nearMatches.length > 0 || roleConflicts.length > 0) decision = 'REVIEW';

  return { decision, exactMatches, nearMatches, roleConflicts };
}

export interface CoverageTargetRow {
  id: string;
  where_clause: Record<string, string>;
  min_roots: number;
}

export function buildCoverageSnapshot(
  indexedCases: {
    cid: string;
    is_root: boolean;
    norm_sha256: string;
    track: string;
    language: string;
    difficulty: string;
    family: string;
    domain: string;
    keywords: string[];
  }[],
  targets: CoverageTargetRow[],
  archivesCount: number,
  options: { limit?: number; afterFamily?: string; afterDomain?: string } = {}
) {
  const limit = Math.min(Math.max(options.limit ?? 12, 1), 200);
  const afterFamily = options.afterFamily ?? '';
  const afterDomain = options.afterDomain ?? '';

  const totalCases = indexedCases.length;
  const rootCases = indexedCases.filter((c) => c.is_root);
  const uniqueRootByNorm = new Map<string, (typeof rootCases)[number]>();
  for (const rc of rootCases) {
    if (!uniqueRootByNorm.has(rc.norm_sha256)) {
      uniqueRootByNorm.set(rc.norm_sha256, rc);
    }
  }

  const byTrack: Record<string, number> = {};
  const byLanguage: Record<string, number> = {};
  const byDifficulty: Record<string, number> = {};
  const byFamily: Record<string, number> = {};
  const byDomain: Record<string, number> = {};
  const byKeyword: Record<string, number> = {};

  const goalStates = targets.map((t) => ({
    id: t.id,
    where: t.where_clause,
    minimum: t.min_roots,
    observed: 0,
  }));

  for (const rc of uniqueRootByNorm.values()) {
    byTrack[rc.track] = (byTrack[rc.track] || 0) + 1;
    byLanguage[rc.language] = (byLanguage[rc.language] || 0) + 1;
    byDifficulty[rc.difficulty] = (byDifficulty[rc.difficulty] || 0) + 1;
    byFamily[rc.family] = (byFamily[rc.family] || 0) + 1;
    byDomain[rc.domain] = (byDomain[rc.domain] || 0) + 1;
    const kwSet = new Set(Array.isArray(rc.keywords) ? rc.keywords : []);
    for (const kw of kwSet) {
      byKeyword[kw] = (byKeyword[kw] || 0) + 1;
    }

    for (const g of goalStates) {
      const matched = Object.entries(g.where).every(([k, v]) => {
        if (k === 'keyword') return kwSet.has(v);
        if (k === 'track') return rc.track === v;
        if (k === 'language') return rc.language === v;
        if (k === 'difficulty') return rc.difficulty === v;
        if (k === 'family') return rc.family === v;
        if (k === 'domain') return rc.domain === v;
        return false;
      });
      if (matched) g.observed += 1;
    }
  }

  const pageAxis = (counts: Record<string, number>, cursor: string) => {
    const keys = Object.keys(counts)
      .filter((k) => k > cursor)
      .sort();
    return {
      items: keys.slice(0, limit).map((name) => ({ name, roots: counts[name] })),
      distinct_labels: Object.keys(counts).length,
      next_after: keys.length > limit ? keys[limit - 1] : null,
    };
  };

  const gaps = goalStates
    .filter((g) => g.observed < g.minimum)
    .map((g) => ({ ...g, additional_roots: g.minimum - g.observed }))
    .sort(
      (a, b) =>
        a.observed / a.minimum - b.observed / b.minimum ||
        b.additional_roots - a.additional_roots ||
        a.id.localeCompare(b.id)
    );

  return {
    basis: 'indexed TRAIN archive inventory; unique normalized primary cases',
    archives: archivesCount,
    case_records: totalCases,
    independent_records: rootCases.length,
    distinct_primary_cases: uniqueRootByNorm.size,
    linked_variants: totalCases - rootCases.length,
    by_track: byTrack,
    by_language: byLanguage,
    by_difficulty: byDifficulty,
    families: pageAxis(byFamily, afterFamily),
    domains: pageAxis(byDomain, afterDomain),
    keyword_root_counts: byKeyword,
    under_target_groups: gaps.length,
    suggested_gaps: gaps.slice(0, limit),
    policy: 'operator_targets',
    guidance:
      'Select an under-target group and design a new decision, evidence pattern or solution method. Submit the ZIP for a fresh check.',
  };
}
