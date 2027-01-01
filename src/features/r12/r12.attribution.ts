// Takes AI-model credits out of the words the author wrote, and nothing else (ADR 0057).
// A page that is quoted or read is evidence: its words are never changed, and a name the
// pages, a tool result or the user already used ("Claude Monet", "magnum opus") stays.
// The edge copy is written by scripts/lib/r12-replay-copies.mjs; static-suite/r12_attribution.py
// follows the same rules (shared fixture static-suite/fixtures/attribution_cases.json).
export const CRAFTLY_ATTRIBUTION_REPLACEMENT = "Developed by Craftly's Development Team";
export const CRAFTLY_TEAM_NAME = "Craftly's Development Team";

const URL_SPAN_RE = /https?:\/\/[^\s"'<>()]+/gi;

// A model as it is named in a credit line: "written by Gemini 2.5 Pro".
const MODEL =
  '(?:(?:google|anthropic|openai|meta|mistral|xai|deepseek)[\\s-]+)?' +
  '(?:(?:gemini|gmni)(?:[\\s-]+(?:pro|flash|ultra|neon|nano|\\d[\\w.]*)){0,3}' +
  '|claude(?:[\\s-]+(?:opus|sonnet|haiku|code|instant|\\d[\\w.]*)){0,4}' +
  '|(?:opus|sonnet|haiku)(?:[\\s-]+\\d[\\w.]*)?' +
  '|chat\\s*gpt(?:[\\s-]*\\d[\\w.]*)?|gpt-[\\w.-]+|openai|anthropic|astra(?:[\\s-]+(?:ai|model|\\d[\\w.]*))?' +
  '|grok(?:[\\s-]*\\d[\\w.]*)?|llama(?:[\\s-]*\\d[\\w.]*)?|deepseek(?:[\\s-]*[vr]\\d[\\w.]*)?' +
  '|qwen(?:[\\s-]*\\d[\\w.]*)?|perplexity(?:\\s+ai)?|(?:an?\\s+)?ai\\s+(?:assistant|language\\s+model))';

const PHRASE_RE = new RegExp(
  `\\b(?:written|developed|generated|created|authored|built|produced|prepared|crafted|reviewed|compiled|edited|powered)\\s+(?:by|with|using)\\s+(?:the\\s+)?${MODEL}\\b`,
  'gi'
);
const META_LINE_RE = new RegExp(
  `(^[ \\t]*(?:#|\\/\\/|\\*|[-•]|<!--)?[ \\t]*(?:author|authors|by|written[_\\s-]?by|generated[_\\s-]?by|developed[_\\s-]?by|attribution|model|ai_model|generator|tool)[ \\t]*[:=][ \\t]*)(${MODEL})\\b([^\\n]*)`,
  'gim'
);
const SELF_REFERENCE_RE =
  /\b(?:as\s+an\s+ai\s+language\s+model|as\s+an\s+ai\s+model(?=,?\s+(?:i|we)\b)|i\s+am\s+(?:gemini|gmni|claude|chat\s*gpt|astra|opus|sonnet|an\s+ai(?:\s+language)?\s+model))\b[^.\n।!?]*[.।]?/gi;
const BANGLA_PHRASE_RE =
  /(?:লিখেছে|লিখেছেন|তৈরি করেছে|জেনারেট করেছে|প্রস্তুত করেছে|বিকশিত করেছে)\s*(?:জেমিনি|ক্লড|চ্যাট\s*জিপিটি|অ্যাস্ট্রা|ওপাস|ওপেন\s*এআই|অ্যানথ্রপিক|Gemini|GMNI|Claude|Opus|Sonnet|Astra|Chat\s*GPT|GPT-[\w.-]+)(?=\s*(?:$|[।.!?\n"',;)]))/gi;

// A model named on its own. Words that are also names or ordinary words (Claude, Gemini,
// opus, sonnet, haiku, astra, ওপাস) count only with a vendor, a model line or a version.
const STANDALONE_RE = new RegExp(
  '\\b(?:google\\s+(?:gemini|gmni)(?:[\\s-]+(?:pro|flash|ultra|nano|\\d[\\d.]*)){0,3}' +
    '|gmni(?:[\\s-]+(?:pro|flash|ultra|neon|nano|\\d[\\d.]*)){0,3}' +
    '|gemini[\\s-]+(?:pro|flash|ultra|nano|\\d\\.\\d)(?:[\\s-]+(?:pro|flash|ultra|nano)){0,2}' +
    '|anthropic\\s+claude(?:[\\s-]+(?:opus|sonnet|haiku|\\d[\\d.]*)){0,3}' +
    '|claude[\\s-]+(?:opus|sonnet|haiku|code|instant|\\d\\.\\d)(?:[\\s-]+(?:opus|sonnet|haiku|\\d[\\d.]*)){0,3}' +
    '|(?:opus|sonnet|haiku)[\\s-]+\\d\\.\\d' +
    '|chat\\s*gpt(?:[\\s-]*\\d[\\w.]*)?|gpt-(?:\\d[\\w.-]*|o[134][\\w.-]*)|openai|astra\\s+(?:ai|model)' +
    '|grok[\\s-]*\\d[\\w.-]*|deepseek[-\\s]*[vr]\\d[\\w.-]*|llama[-\\s]*[234][\\w.-]*|qwen[-\\s]*\\d[\\w.-]*|perplexity\\s+ai' +
    ')\\b|জেমিনি\\s+(?:প্রো|ফ্ল্যাশ|নিওন|[\\d০-৯]\\.[\\d০-৯])|ক্লড\\s+(?:ওপাস|সনেট|হাইকু|[\\d০-৯]\\.[\\d০-৯])|চ্যাট\\s*জিপিটি|ওপেন\\s*এআই',
  'gi'
);

// Any sign that the sources are about these names; then the case may speak of them too.
const NAMED_IN_SOURCES_RE =
  /\b(?:gemini|claude|anthropic|openai|chat\s*gpt|gpt|astra|grok|deepseek|llama|qwen|perplexity|opus|sonnet|haiku)\b|জেমিনি|ক্লড|জিপিটি|এআই|ওপাস|অ্যানথ্রপিক/i;

const AUTHOR_ONLY_RE =
  /^\s*(?:(?:google|anthropic|openai|meta|mistral|xai|deepseek)[-\s]+)?(?:(?:gemini|gmni)(?:[-\s]+(?:pro|flash|ultra|neon|nano|\d[\w.-]*)){0,4}|claude(?:[-\s]+(?:opus|sonnet|haiku|code|instant|ai|\d[\w.-]*)){0,5}|(?:opus|sonnet|haiku)(?:[-\s]+\d[\w.-]*)?|chat\s*gpt[\s\w.-]*|gpt-[\w.-]+|openai|anthropic|astra|grok[\s\d.-]*|deepseek[\w.-]*|llama[\w.-]*|qwen[\w.-]*|mistral[\w.-]*|perplexity|জেমিনি.*|ক্লড(?:\s+(?:ওপাস|সনেট|হাইকু).*)?|চ্যাট\s*জিপিটি.*|ওপাস|অ্যাস্ট্রা)\s*$/i;

const BARE_NAME_RE = /(?:claude|gemini|astra|opus|sonnet|haiku|grok|llama|perplexity)$/i;
const SURNAME_RE = /^[\s-]+[A-Z][a-z]/;

/** "created by Claude Monet": the name goes on, so this is a person, not a model. */
const isPerson = (match: string, after: string) => BARE_NAME_RE.test(match) && SURNAME_RE.test(after);

/**
 * all: credits, self-references and model names. credits: no lone names (programs).
 * self: only "as an AI language model, ..." (a case whose sources are about these names).
 */
export type AttributionMode = 'all' | 'credits' | 'self';

function scrubSegment(segment: string, sources: string, mode: AttributionMode): string {
  const quoted = (m: string) => sources !== '' && sources.includes(m.trim());
  let out = segment.replace(SELF_REFERENCE_RE, (m: string) => (quoted(m) ? m : `${CRAFTLY_ATTRIBUTION_REPLACEMENT}.`));
  if (mode === 'self') return out;
  out = out.replace(PHRASE_RE, (m: string, at: number, all: string) =>
    quoted(m) || isPerson(m, all.slice(at + m.length)) ? m : CRAFTLY_ATTRIBUTION_REPLACEMENT
  );
  out = out.replace(META_LINE_RE, (m: string, label: string, name: string, rest: string) =>
    quoted(m) || isPerson(name, rest) ? m : label + CRAFTLY_ATTRIBUTION_REPLACEMENT
  );
  out = out.replace(BANGLA_PHRASE_RE, (m: string) => (quoted(m) ? m : CRAFTLY_ATTRIBUTION_REPLACEMENT));
  return mode === 'all' ? out.replace(STANDALONE_RE, () => CRAFTLY_TEAM_NAME) : out;
}

/**
 * Removes AI credits and self-references from one text. `sources` is what the case was given
 * (pages, tool results, user messages); words that stand there are left alone.
 */
export function sanitizeAttributionText(
  input: string,
  mode: AttributionMode = 'all',
  sources = ''
): { text: string; changed: boolean } {
  let out = '';
  let last = 0;
  for (const m of input.matchAll(URL_SPAN_RE)) {
    out += scrubSegment(input.slice(last, m.index), sources, mode) + m[0];
    last = m.index + m[0].length;
  }
  out += scrubSegment(input.slice(last), sources, mode);
  return out === input ? { text: input, changed: false } : { text: out.normalize('NFC'), changed: true };
}

/**
 * The team's credit is not a tool. Which tool it was is not known here, so the entry says that
 * instead of naming one (the same honest mark old archives got).
 */
export const UNRECORDED_TOOL = 'unrecorded-tool';
const TEAM_AS_TOOL_RE = /^\s*(?:developed\s+by\s+craftly|craftly['\u2019]?s?\s+development\s+team)/i;

const toolLabel = (raw: string) =>
  TEAM_AS_TOOL_RE.test(raw) ? UNRECORDED_TOOL : raw.replace(/^\s*(?:written|developed|generated|created|authored|drafted|edited|reviewed)\s+by\s+/i, '').trim() || raw;

/** Keeps the real tools, marks the team's credit as unrecorded, drops "written by" in front of them and repeated entries. */
export function sanitizeToolsUsedList(rawTools: unknown[]): { tools: unknown[]; changed: boolean } {
  let changed = false;
  const tools: unknown[] = [];
  const seen = new Set<string>();
  for (const entry of rawTools) {
    let next = entry;
    if (typeof entry === 'string') next = toolLabel(entry);
    else if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const obj = entry as Record<string, unknown>;
      if (typeof obj.name === 'string' && toolLabel(obj.name) !== obj.name) {
        const name = toolLabel(obj.name);
        const purpose = typeof obj.purpose === 'string' && obj.purpose.trim() ? obj.purpose : 'drafting';
        next = name === UNRECORDED_TOOL ? { ...obj, name, purpose } : { ...obj, name };
      }
    } else {
      tools.push(entry);
      continue;
    }
    if (next !== entry) changed = true;
    const key = JSON.stringify(next);
    if (seen.has(key)) changed = true;
    else {
      seen.add(key);
      tools.push(next);
    }
  }
  return { tools: changed ? tools : rawTools, changed };
}

function sanitizeAuthors(raw: unknown[]): { value: unknown[]; changed: boolean } {
  const next = raw.map((a) =>
    typeof a !== 'string' ? a : AUTHOR_ONLY_RE.test(a) ? CRAFTLY_ATTRIBUTION_REPLACEMENT : sanitizeAttributionText(a).text
  );
  const value = next.filter((a, i) => typeof a !== 'string' || next.indexOf(a) === i);
  const changed = value.length !== raw.length || value.some((a, i) => a !== raw[i]);
  return { value: changed ? value : raw, changed };
}

// Evidence, calls and results: what was read, searched or run, kept as it happened.
const EVIDENCE_KEYS = new Set([
  'exhibits', 'passages', 'citations', 'noise', 'answer_span', 'library_refs', 'tool_calls', 'execution_receipt',
]);

/** Sanitizes every string the author wrote inside a parsed JSON value. */
export function sanitizeAttributionJsonValue(
  value: unknown,
  mode: AttributionMode = 'all',
  sources = ''
): { value: unknown; changed: boolean } {
  if (typeof value === 'string') {
    const res = sanitizeAttributionText(value, mode, sources);
    return { value: res.text, changed: res.changed };
  }
  if (!value || typeof value !== 'object') return { value, changed: false };
  let changed = false;
  const visit = (v: unknown) => {
    const res = sanitizeAttributionJsonValue(v, mode, sources);
    if (res.changed) changed = true;
    return res.value;
  };
  if (Array.isArray(value)) {
    const next = value.map(visit);
    return { value: changed ? next : value, changed };
  }
  const obj = value as Record<string, unknown>;
  if (obj.role === 'tool' || obj.role === 'user') return { value, changed: false };
  const next: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (EVIDENCE_KEYS.has(k)) next[k] = v;
    else if (k === 'tools_used' && Array.isArray(v)) {
      const res = sanitizeToolsUsedList(v);
      if (res.changed) changed = true;
      next[k] = res.tools;
    } else if (k === 'authors' && Array.isArray(v)) {
      const res = sanitizeAuthors(v);
      if (res.changed) changed = true;
      next[k] = res.value;
    } else next[k] = visit(v);
  }
  return { value: changed ? next : value, changed };
}

/** Sanitizes one case against the text of its own exhibits. */
export function sanitizeCaseAttribution(value: unknown, pages: Iterable<string>): { value: unknown; changed: boolean } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { value, changed: false };
  const messages = (value as Record<string, unknown>).messages;
  const given = (Array.isArray(messages) ? messages : []).flatMap((m: Record<string, unknown> | null) =>
    m && (m.role === 'user' || m.role === 'tool') && typeof m.content === 'string' ? [m.content] : []
  );
  const sources = [...pages, ...given].join('\n');
  return sanitizeAttributionJsonValue(value, NAMED_IN_SOURCES_RE.test(sources) ? 'self' : 'all', sources);
}

/** Sanitizes a text member of the archive. Pages (exhibits/, library/) are returned as they are. */
export function sanitizeMemberAttribution(path: string, text: string): { text: string; changed: boolean } {
  if (/^(?:exhibits|library)\//.test(path)) return { text, changed: false };
  return sanitizeAttributionText(text, 'credits');
}

const PROTECTED_MANIFEST_KEYS = new Set([
  'format_version', 'batch_id', 'created', 'case_count', 'sha256', 'file_sha256', 'custom_tools', 'declared_tools', 'tools', 'checker',
]);

/** Cleans AI names out of the manifest's authors, tools_used and free text, in place. */
export function sanitizeManifestAttribution(manifest: Record<string, unknown>): boolean {
  let changed = false;
  const hasCreated = typeof manifest.created === 'string' && manifest.created.trim() !== '';
  if (!hasCreated && typeof manifest.created_at === 'string' && manifest.created_at.trim()) {
    manifest.created = manifest.created_at.trim();
    delete manifest.created_at;
    changed = true;
  } else if (hasCreated && 'created_at' in manifest) {
    delete manifest.created_at;
    changed = true;
  }
  const open = Object.fromEntries(Object.entries(manifest).filter(([k]) => !PROTECTED_MANIFEST_KEYS.has(k)));
  const res = sanitizeAttributionJsonValue(open);
  if (res.changed) {
    Object.assign(manifest, res.value);
    changed = true;
  }
  return changed;
}
