import { sha256Hex } from './static_worker.ts';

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

function sanitizeJsonValue(value: unknown): { value: unknown; changed: boolean } {
  if (typeof value === 'string') {
    const res = sanitizeAttributionText(value);
    return { value: res.text, changed: res.changed };
  }
  if (Array.isArray(value)) {
    let anyChanged = false;
    const next = value.map((item) => {
      const res = sanitizeJsonValue(item);
      if (res.changed) anyChanged = true;
      return res.value;
    });
    return { value: anyChanged ? next : value, changed: anyChanged };
  }
  if (value && typeof value === 'object') {
    let anyChanged = false;
    const next: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const res = sanitizeJsonValue(v);
      if (res.changed) anyChanged = true;
      next[k] = res.value;
    }
    return { value: anyChanged ? next : value, changed: anyChanged };
  }
  return { value, changed: false };
}

function sanitizeJsonlText(rawText: string): { text: string; changed: boolean } {
  let anyChanged = false;
  const outLines = rawText.split('\n').map((line) => {
    if (!line.trim()) return line;
    try {
      const res = sanitizeJsonValue(JSON.parse(line));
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
 * Strips AI model attributions from verified r12.1-zip/1 archive members in-place and updates sha256 entries.
 */
export async function sanitizeR12AttributionMembers(
  manifest: Record<string, unknown>,
  rawHashMap: Record<string, unknown>,
  members: Map<string, Uint8Array>,
  isLikelyTextPath: (path: string) => boolean
): Promise<boolean> {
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
  for (const [entryPath, data] of Array.from(members.entries())) {
    if (entryPath === 'manifest.json') continue;
    if (entryPath !== 'cases.jsonl' && !isLikelyTextPath(entryPath)) continue;
    let decoded: string;
    try {
      decoded = decoder.decode(data);
    } catch {
      continue;
    }
    const res =
      entryPath === 'cases.jsonl' ? sanitizeJsonlText(decoded) : sanitizeAttributionText(decoded);
    if (res.changed) {
      const nextBytes = encoder.encode(res.text);
      members.set(entryPath, nextBytes);
      rawHashMap[entryPath] = await sha256Hex(nextBytes);
      changed = true;
    }
  }

  return changed;
}
