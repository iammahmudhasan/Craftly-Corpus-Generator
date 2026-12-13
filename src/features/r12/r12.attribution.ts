import { buildDeflatedZipBytes } from '../../lib/zipBundle';
import { extractNormalizedZipEntries } from '../../lib/zipContentInspect';
import { R12_FORMAT_VERSION, SHA256_HEX_REGEX } from './r12.constants';
import { isLikelyTextPath, sha256HexBytes } from './r12.textModel';
import { unwrapR12ArchiveMembers } from './r12.toolModel';

export const CRAFTLY_ATTRIBUTION_REPLACEMENT = "Developed by Craftly's Development Team";

const AI_MODEL_TOKENS =
  '(?:(?:google|anthropic|openai|meta|mistral|xai|deepseek)\\s+)?' +
  '(?:gemini(?:\\s+(?:2\\.5\\s+pro|2\\.5\\s+flash|2\\.0|1\\.5|pro|flash|ultra|neon|nano))?' +
  '|claude(?:\\s+(?:opus|sonnet|haiku|3\\.5|3\\.7|4(?:\\.\\d+)?))?' +
  '|opus(?:\\s+[\\d.]+)?' +
  '|sonnet(?:\\s+[\\d.]+)?' +
  '|haiku(?:\\s+[\\d.]+)?' +
  '|chatgpt' +
  '|gpt-[\\w.-]+' +
  '|openai' +
  '|anthropic' +
  '|astra' +
  '|grok' +
  '|llama[-\\s]*[\\d.]*' +
  '|deepseek(?:[-\\s]*[vr]\\d+)?' +
  '|(?:an?\\s+)?ai(?:\\s+(?:assistant|model|language\\s+model))?)';

const AI_ATTRIBUTION_PHRASE_RE = new RegExp(
  `\\b(?:written|developed|generated|created|authored|built|produced|prepared|crafted|reviewed|compiled|edited|powered)\\s+(?:by|with|using)\\s+(?:the\\s+)?${AI_MODEL_TOKENS}\\b`,
  'gi'
);

const AI_META_LINE_RE = new RegExp(
  `(^\\s*(?:#|\\/\\/|\\*|[-•]|<!--)?\\s*(?:author|authors|by|written[_\\s-]?by|generated[_\\s-]?by|developed[_\\s-]?by|attribution|model|ai_model)\\s*[:=]\\s*)(?:${AI_MODEL_TOKENS})\\b[^\\n]*`,
  'gim'
);

const AI_SELF_REFERENCE_RE =
  /\b(?:as\s+an\s+ai(?:\s+language)?\s+model|i\s+am\s+(?:gemini|claude|chatgpt|astra|an\s+ai(?:\s+language)?\s+model))\b[^.\n।!?]*[.।]?/gi;

const BANGLA_AI_ATTRIBUTION_RE =
  /(?:লিখেছে|লিখেছেন|তৈরি করেছে|জেনারেট করেছে|প্রস্তুত করেছে|বিকশিত করেছে)\s*(?:জেমিনি|ক্লড|চ্যাটজিপিটি|অ্যাস্ট্রা|ওপাস|Gemini|Claude|Opus|Sonnet|Astra|ChatGPT|GPT-[\w.-]+)[^\n।?!"]*/gi;

const STANDALONE_AI_AUTHOR_RE =
  /^\s*(?:gemini(?:\s+[\w.-]+)*|claude(?:\s+[\w.-]+)*|opus(?:\s+[\w.-]+)*|sonnet(?:\s+[\w.-]+)*|chatgpt|gpt-[\w.-]+|openai|anthropic|astra|grok|deepseek[\w.-]*|llama[\w.-]*)\s*$/i;

/**
 * Replaces AI model attributions and self-references with "Developed by Craftly's Development Team".
 */
export function sanitizeAttributionText(input: string): { text: string; changed: boolean } {
  let out = input.replace(AI_ATTRIBUTION_PHRASE_RE, CRAFTLY_ATTRIBUTION_REPLACEMENT);
  out = out.replace(AI_META_LINE_RE, `$1${CRAFTLY_ATTRIBUTION_REPLACEMENT}`);
  out = out.replace(AI_SELF_REFERENCE_RE, `${CRAFTLY_ATTRIBUTION_REPLACEMENT}.`);
  out = out.replace(BANGLA_AI_ATTRIBUTION_RE, CRAFTLY_ATTRIBUTION_REPLACEMENT);
  if (out === input) {
    return { text: input, changed: false };
  }
  return { text: out.normalize('NFC'), changed: true };
}

/**
 * Recursively sanitizes string fields inside parsed JSON records.
 */
export function sanitizeAttributionJsonValue(value: unknown): { value: unknown; changed: boolean } {
  if (typeof value === 'string') {
    const res = sanitizeAttributionText(value);
    return { value: res.text, changed: res.changed };
  }
  if (Array.isArray(value)) {
    let anyChanged = false;
    const next = value.map((item) => {
      const res = sanitizeAttributionJsonValue(item);
      if (res.changed) anyChanged = true;
      return res.value;
    });
    return { value: anyChanged ? next : value, changed: anyChanged };
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    let anyChanged = false;
    const next: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      const res = sanitizeAttributionJsonValue(v);
      if (res.changed) anyChanged = true;
      next[k] = res.value;
    }
    return { value: anyChanged ? next : value, changed: anyChanged };
  }
  return { value, changed: false };
}

function sanitizeJsonlEntry(rawText: string): { text: string; changed: boolean } {
  let anyChanged = false;
  const outLines = rawText.split('\n').map((line) => {
    if (!line.trim()) return line;
    try {
      const parsed = JSON.parse(line);
      const res = sanitizeAttributionJsonValue(parsed);
      if (!res.changed) return line;
      anyChanged = true;
      return JSON.stringify(res.value);
    } catch {
      const txtRes = sanitizeAttributionText(line);
      if (txtRes.changed) anyChanged = true;
      return txtRes.text;
    }
  });
  return { text: anyChanged ? outLines.join('\n').normalize('NFC') : rawText, changed: anyChanged };
}

/**
 * Verifies member SHA-256 checksums, strips AI attribution across authors/cases/exhibits/programs,
 * updates affected SHA-256 digests in manifest.json, and rebuilds the ZIP archive (or returns null if unchanged).
 */
export async function sanitizeR12AttributionArchiveBytes(
  raw: Uint8Array
): Promise<Uint8Array<ArrayBuffer> | null> {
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

  let changed = false;
  if (Array.isArray(manifest.authors)) {
    const nextAuthors = manifest.authors.map((a) => {
      if (typeof a !== 'string') return a;
      if (STANDALONE_AI_AUTHOR_RE.test(a)) {
        changed = true;
        return CRAFTLY_ATTRIBUTION_REPLACEMENT;
      }
      const res = sanitizeAttributionText(a);
      if (res.changed) changed = true;
      return res.text;
    });
    if (changed) manifest.authors = nextAuthors;
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const updatedMembers = new Map<string, Uint8Array>();

  for (const [entryPath, data] of members.entries()) {
    if (entryPath === 'manifest.json') continue;
    if (entryPath === 'cases.jsonl' || isLikelyTextPath(entryPath)) {
      let decoded: string;
      try {
        decoded = decoder.decode(data);
      } catch {
        updatedMembers.set(entryPath, data);
        continue;
      }
      const res =
        entryPath === 'cases.jsonl' ? sanitizeJsonlEntry(decoded) : sanitizeAttributionText(decoded);
      if (res.changed) {
        const nextBytes = encoder.encode(res.text);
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

  if (!changed) return null;

  manifest[hashField] = hashMap;
  updatedMembers.set('manifest.json', encoder.encode(JSON.stringify(manifest, null, 2) + '\n'));
  const entries = Array.from(updatedMembers.keys())
    .sort()
    .map((name) => ({ name, bytes: updatedMembers.get(name)! }));
  return await buildDeflatedZipBytes(entries);
}
