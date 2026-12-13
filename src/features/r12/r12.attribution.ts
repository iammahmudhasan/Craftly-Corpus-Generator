import { buildDeflatedZipBytes } from '../../lib/zipBundle';
import { extractNormalizedZipEntries } from '../../lib/zipContentInspect';
import { R12_FORMAT_VERSION, SHA256_HEX_REGEX } from './r12.constants';
import { isLikelyTextPath, sha256HexBytes } from './r12.textModel';
import { unwrapR12ArchiveMembers } from './r12.toolModel';

export const CRAFTLY_ATTRIBUTION_REPLACEMENT = "Developed by Craftly's Development Team";
export const CRAFTLY_TEAM_NAME = "Craftly's Development Team";

const URL_SPAN_RE = /https?:\/\/[^\s"'<>()]+/gi;

const AI_MODEL_TOKENS =
  '(?:(?:google|anthropic|openai|meta|mistral|xai|deepseek)[\\s-]+)?' +
  '(?:gemini(?:[\\s-]+(?:2\\.5[\\s-]+pro|2\\.5[\\s-]+flash|2\\.0|1\\.5|pro|flash|ultra|neon|nano|[\\w.]+))?' +
  '|gmni(?:[\\s-]+(?:2\\.5[\\s-]+pro|2\\.5[\\s-]+flash|2\\.0|1\\.5|pro|flash|ultra|neon|nano|[\\w.]+))?' +
  '|claude(?:[\\s-]+(?:opus|sonnet|haiku|code|3\\.5|3\\.7|4(?:\\.\\d+)?|[\\w.]+)){0,4}' +
  '|opus(?:[\\s-]+[\\w.]+)?' +
  '|sonnet(?:[\\s-]+[\\w.]+)?' +
  '|haiku(?:[\\s-]+[\\w.]+)?' +
  '|chat\\s*gpt(?:[\\s-]*[\\w.]+)?' +
  '|gpt-[\\w.-]+' +
  '|openai' +
  '|anthropic' +
  '|astra(?:[\\s-]+(?:ai|model|[\\d.]+))?' +
  '|grok(?:[\\s-]*\\d[\\w.]*)?' +
  '|llama[-\\s]*[\\d.]*' +
  '|deepseek(?:[-\\s]*[vr]\\d+[\\w.]*)?' +
  '|qwen[-\\s]*[\\d.]+[\\w.]*' +
  '|perplexity(?:\\s+ai)?' +
  '|(?:an?\\s+)?ai(?:\\s+(?:assistant|model|language\\s+model))?)';

const AI_ATTRIBUTION_PHRASE_RE = new RegExp(
  `\\b(?:written|developed|generated|created|authored|built|produced|prepared|crafted|reviewed|compiled|edited|powered)\\s+(?:by|with|using)\\s+(?:the\\s+)?${AI_MODEL_TOKENS}\\b`,
  'gi'
);

const AI_META_LINE_RE = new RegExp(
  `(^\\s*(?:#|\\/\\/|\\*|[-•]|<!--)?\\s*(?:author|authors|by|written[_\\s-]?by|generated[_\\s-]?by|developed[_\\s-]?by|attribution|model|ai_model|generator|tool)\\s*[:=]\\s*)(?:${AI_MODEL_TOKENS})\\b[^\\n]*`,
  'gim'
);

const AI_SELF_REFERENCE_RE =
  /\b(?:as\s+an\s+ai(?:\s+language)?\s+model|i\s+am\s+(?:gemini|gmni|claude|chat\s*gpt|astra|opus|sonnet|an\s+ai(?:\s+language)?\s+model))\b[^.\n।!?]*[.।]?/gi;

const BANGLA_AI_ATTRIBUTION_RE =
  /(?:লিখেছে|লিখেছেন|তৈরি করেছে|জেনারেট করেছে|প্রস্তুত করেছে|বিকশিত করেছে)\s*(?:জেমিনি|ক্লড|চ্যাট\s*জিপিটি|অ্যাস্ট্রা|ওপাস|ওপেন\s*এআই|অ্যানথ্রপিক|Gemini|GMNI|Claude|Opus|Sonnet|Astra|Chat\s*GPT|GPT-[\w.-]+)[^\n।?!"]*/gi;

const AI_STANDALONE_MENTION_RE = new RegExp(
  `\\b(?:google\\s+(?:gemini|gmni)(?:[\\s-]+(?:2\\.5[\\s-]+pro|2\\.5[\\s-]+flash|2\\.0|1\\.5|pro|flash|ultra|neon|nano|[\\d.]+))?` +
    `|(?:gemini|gmni)(?:[\\s-]+(?:2\\.5(?:[\\s-]+(?:pro|flash))?|2\\.0|1\\.5|pro|flash|ultra|neon|nano|[\\d.]+))?` +
    `|anthropic(?:\\s+claude(?:[\\s-]+(?:opus|sonnet|haiku|[\\d.]+))*)?` +
    `|claude(?:[\\s-]+(?:opus|sonnet|haiku|code|3\\.5|3\\.7|4(?:\\.\\d+)?|[\\d.]+)){0,4}` +
    `|opus(?:[\\s-]+\\d[\\d.]*|\\b)` +
    `|sonnet(?:[\\s-]+\\d[\\d.]*|\\b)` +
    `|haiku(?:[\\s-]+\\d[\\d.]*|\\b)` +
    `|chat\\s*gpt(?:[\\s-]*[\\w.-]+)?` +
    `|gpt-(?:\\d[\\w.-]*|4o[\\w.-]*|5[\\w.-]*|o[134][\\w.-]*)` +
    `|openai|astra(?:\\s+(?:ai|model|[\\d.]+))?` +
    `|grok(?:[\\s-]*\\d[\\w.-]*)?` +
    `|deepseek(?:[-\\s]*[vr]\\d+[\\w.-]*)?` +
    `|llama[-\\s]*[234][\\w.-]*` +
    `|qwen[-\\s]*\\d[\\w.-]*` +
    `|perplexity(?:\\s+ai)?` +
    `)\\b|জেমিনি(?:\\s+(?:প্রো|ফ্ল্যাশ|নিওন|[\\d.]+))?|ক্লড(?:\\s+(?:ওপাস|সনেট|হাইকু|[\\d.]+))?|চ্যাট\\s*জিপিটি|ওপেন\\s*এআই|অ্যানথ্রপিক|ওপাস|অ্যাস্ট্রা`,
  'gi'
);

const STANDALONE_AI_AUTHOR_RE =
  /^\s*(?:(?:google|anthropic|openai|meta|mistral|xai|deepseek)[-\s]+)?(?:(?:gemini|gmni)(?:[-\s]+[\w.]+)*|claude(?:[-\s]+[\w.]+)*|opus(?:[-\s]+[\w.]+)*|sonnet(?:[-\s]+[\w.]+)*|haiku(?:[-\s]+[\w.]+)*|chat\s*gpt(?:[-\s]*[\w.]+)*|gpt-[\w.-]+|openai|anthropic|astra|grok|deepseek[\w.-]*|llama[\w.-]*|qwen[\w.-]*|mistral[\w.-]*|perplexity|জেমিনি.*|ক্লড.*|চ্যাট\s*জিপিটি.*|ওপাস.*|অ্যাস্ট্রা.*)\s*$/i;

function replaceOutsideUrls(
  text: string,
  replacer: (segment: string) => string
): string {
  let out = '';
  let lastIndex = 0;
  URL_SPAN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = URL_SPAN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      out += replacer(text.slice(lastIndex, match.index));
    }
    out += match[0];
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    out += replacer(text.slice(lastIndex));
  }
  return out;
}

/**
 * Replaces AI model attributions, vendor/model names, and self-references with Craftly attribution.
 */
export function sanitizeAttributionText(
  input: string,
  standaloneReplacement: string = CRAFTLY_TEAM_NAME
): { text: string; changed: boolean } {
  const cleaned = replaceOutsideUrls(input, (segment) => {
    let out = segment.replace(AI_ATTRIBUTION_PHRASE_RE, CRAFTLY_ATTRIBUTION_REPLACEMENT);
    out = out.replace(AI_META_LINE_RE, `$1${CRAFTLY_ATTRIBUTION_REPLACEMENT}`);
    out = out.replace(AI_SELF_REFERENCE_RE, `${CRAFTLY_ATTRIBUTION_REPLACEMENT}.`);
    out = out.replace(BANGLA_AI_ATTRIBUTION_RE, CRAFTLY_ATTRIBUTION_REPLACEMENT);
    out = out.replace(AI_STANDALONE_MENTION_RE, standaloneReplacement);
    return out;
  });
  if (cleaned === input) {
    return { text: input, changed: false };
  }
  return { text: cleaned.normalize('NFC'), changed: true };
}

function sanitizeToolsUsedList(rawTools: unknown[]): { tools: unknown[]; changed: boolean } {
  let anyChanged = false;
  const nextTools: unknown[] = [];
  const seenTools = new Set<string>();
  for (const entry of rawTools) {
    if (typeof entry === 'string') {
      const nextName = STANDALONE_AI_AUTHOR_RE.test(entry)
        ? CRAFTLY_ATTRIBUTION_REPLACEMENT
        : sanitizeAttributionText(entry, CRAFTLY_ATTRIBUTION_REPLACEMENT).text;
      if (nextName !== entry) anyChanged = true;
      if (!seenTools.has(nextName)) {
        seenTools.add(nextName);
        nextTools.push(nextName);
      } else {
        anyChanged = true;
      }
      continue;
    }
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const obj = { ...(entry as Record<string, unknown>) };
      if (typeof obj.name === 'string') {
        const nextName = STANDALONE_AI_AUTHOR_RE.test(obj.name)
          ? CRAFTLY_ATTRIBUTION_REPLACEMENT
          : sanitizeAttributionText(obj.name, CRAFTLY_ATTRIBUTION_REPLACEMENT).text;
        if (nextName !== obj.name) {
          obj.name = nextName;
          anyChanged = true;
        }
      }
      if (typeof obj.purpose === 'string') {
        const pRes = sanitizeAttributionText(obj.purpose);
        if (pRes.changed) {
          obj.purpose = pRes.text;
          anyChanged = true;
        }
      }
      const sig = JSON.stringify(obj);
      if (!seenTools.has(sig)) {
        seenTools.add(sig);
        nextTools.push(obj);
      } else {
        anyChanged = true;
      }
      continue;
    }
    nextTools.push(entry);
  }
  return { tools: anyChanged ? nextTools : rawTools, changed: anyChanged };
}

const PROTECTED_MANIFEST_KEYS = new Set([
  'format_version',
  'batch_id',
  'created',
  'case_count',
  'sha256',
  'file_sha256',
  'custom_tools',
  'declared_tools',
  'tools',
]);

/**
 * Scrubs AI model/vendor names from manifest authors, tools_used, and free-text manifest metadata.
 */
export function sanitizeManifestAttribution(manifest: Record<string, unknown>): boolean {
  let changed = false;

  if (
    (typeof manifest.created !== 'string' || !manifest.created.trim()) &&
    typeof manifest.created_at === 'string' &&
    manifest.created_at.trim()
  ) {
    manifest.created = manifest.created_at.trim();
    delete manifest.created_at;
    changed = true;
  } else if ('created_at' in manifest && typeof manifest.created === 'string' && manifest.created.trim()) {
    delete manifest.created_at;
    changed = true;
  }

  if (Array.isArray(manifest.authors)) {
    const nextAuthors: unknown[] = [];
    const seen = new Set<string>();
    for (const a of manifest.authors) {
      if (typeof a !== 'string') {
        nextAuthors.push(a);
        continue;
      }
      let nextVal = a;
      if (STANDALONE_AI_AUTHOR_RE.test(a)) {
        nextVal = CRAFTLY_ATTRIBUTION_REPLACEMENT;
        changed = true;
      } else {
        const res = sanitizeAttributionText(a);
        if (res.changed) changed = true;
        nextVal = res.text;
      }
      if (!seen.has(nextVal)) {
        seen.add(nextVal);
        nextAuthors.push(nextVal);
      } else {
        changed = true;
      }
    }
    if (changed) manifest.authors = nextAuthors;
  }

  if (Array.isArray(manifest.tools_used)) {
    const toolsRes = sanitizeToolsUsedList(manifest.tools_used);
    if (toolsRes.changed) {
      manifest.tools_used = toolsRes.tools;
      changed = true;
    }
  }

  for (const [key, val] of Object.entries(manifest)) {
    if (PROTECTED_MANIFEST_KEYS.has(key) || key === 'authors' || key === 'tools_used') continue;
    const res = sanitizeAttributionJsonValue(val);
    if (res.changed) {
      manifest[key] = res.value;
      changed = true;
    }
  }

  return changed;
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
      const res =
        k === 'tools_used' && Array.isArray(v)
          ? (() => {
              const tRes = sanitizeToolsUsedList(v);
              return { value: tRes.tools, changed: tRes.changed };
            })()
          : sanitizeAttributionJsonValue(v);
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
