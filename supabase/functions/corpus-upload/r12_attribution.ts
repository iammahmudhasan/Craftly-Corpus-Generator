import { sha256Hex } from './static_worker.ts';
import {
  collectCaseExhibitTexts,
  normalizeCaseSchemaInPlace,
  normalizeTextEncoding,
} from './r12_normalize.ts';

export const CRAFTLY_ATTRIBUTION_REPLACEMENT = "Developed by Craftly's Development Team";
export const CRAFTLY_TEAM_NAME = "Craftly's Development Team";

const URL_SPAN_RE = /https?:\/\/[^\s"'<>()]+/gi;

const AI_MODEL_TOKENS =
  '(?:(?:google|anthropic|openai|meta|mistral|xai|deepseek)[\\s-]+)?' +
  '(?:gemini(?:[\\s-]+(?:2\\.5[\\s-]+pro|2\\.5[\\s-]+flash|2\\.0|1\\.5|pro|flash|ultra|neon|nano|[\\w.-]+))?' +
  '|gmni(?:[\\s-]+(?:2\\.5[\\s-]+pro|2\\.5[\\s-]+flash|2\\.0|1\\.5|pro|flash|ultra|neon|nano|[\\w.-]+))?' +
  '|claude(?:[\\s-]+(?:opus|sonnet|haiku|code|3\\.5|3\\.7|4(?:\\.\\d+)?|[\\w.-]+))*' +
  '|opus(?:[\\s-]+[\\w.-]+)?' +
  '|sonnet(?:[\\s-]+[\\w.-]+)?' +
  '|haiku(?:[\\s-]+[\\w.-]+)?' +
  '|chat\\s*gpt(?:[\\s-]*[\\w.-]+)?' +
  '|gpt-[\\w.-]+' +
  '|openai' +
  '|anthropic' +
  '|astra(?:[\\s-]+(?:ai|model|[\\d.]+))?' +
  '|grok(?:[\\s-]*\\d[\\w.-]*)?' +
  '|llama[-\\s]*[\\d.]*' +
  '|deepseek(?:[-\\s]*[vr]\\d+[\\w.-]*)?' +
  '|qwen[-\\s]*[\\d.]+[\\w.-]*' +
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
    `|claude(?:[\\s-]+(?:opus|sonnet|haiku|code|3\\.5|3\\.7|4(?:\\.\\d+)?|[\\d.]+))*` +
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
  /^\s*(?:(?:google|anthropic|openai|meta|mistral|xai|deepseek)[-\s]+)?(?:(?:gemini|gmni)(?:[-\s]+[\w.-]+)*|claude(?:[-\s]+[\w.-]+)*|opus(?:[-\s]+[\w.-]+)*|sonnet(?:[-\s]+[\w.-]+)*|haiku(?:[-\s]+[\w.-]+)*|chat\s*gpt(?:[-\s]*[\w.-]+)*|gpt-[\w.-]+|openai|anthropic|astra|grok|deepseek[\w.-]*|llama[\w.-]*|qwen[\w.-]*|mistral[\w.-]*|perplexity|জেমিনি.*|ক্লড.*|চ্যাট\s*জিপিটি.*|ওপাস.*|অ্যাস্ট্রা.*)\s*$/i;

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
      const res =
        k === 'tools_used' && Array.isArray(v)
          ? (() => {
              const tRes = sanitizeToolsUsedList(v);
              return { value: tRes.tools, changed: tRes.changed };
            })()
          : sanitizeJsonValue(v);
      if (res.changed) anyChanged = true;
      next[k] = res.value;
    }
    return { value: anyChanged ? next : value, changed: anyChanged };
  }
  return { value, changed: false };
}

function sanitizeJsonlText(
  rawText: string,
  members: Map<string, Uint8Array>,
  decoder: TextDecoder
): { text: string; changed: boolean } {
  const encRes = normalizeTextEncoding(rawText);
  let anyChanged = encRes.changed;
  const outLines = encRes.text.split('\n').map((line) => {
    if (!line.trim()) return line;
    try {
      const res = sanitizeJsonValue(JSON.parse(line));
      let nextVal = res.value;
      let lineChanged = res.changed;
      if (nextVal && typeof nextVal === 'object' && !Array.isArray(nextVal)) {
        const obj = nextVal as Record<string, unknown>;
        const exTexts = collectCaseExhibitTexts(obj, members, decoder);
        if (normalizeCaseSchemaInPlace(obj, exTexts)) lineChanged = true;
      }
      if (!lineChanged) return line;
      anyChanged = true;
      return JSON.stringify(nextVal);
    } catch {
      const txtRes = sanitizeAttributionText(line);
      if (txtRes.changed) anyChanged = true;
      return txtRes.text;
    }
  });
  return { text: anyChanged ? outLines.join('\n') : rawText, changed: anyChanged };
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
    const res = sanitizeJsonValue(val);
    if (res.changed) {
      manifest[key] = res.value;
      changed = true;
    }
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { fatal: true });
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
    const attrRes = sanitizeAttributionText(normRes.text);
    if (normRes.changed || attrRes.changed) {
      const nextBytes = encoder.encode(attrRes.text);
      members.set(entryPath, nextBytes);
      rawHashMap[entryPath] = await sha256Hex(nextBytes);
      changed = true;
    }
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
