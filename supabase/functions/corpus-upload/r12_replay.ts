// R12.5 replay gate: the checks the training team's replay runs on every session, run here
// at upload so a batch that would be thrown away downstream is refused with the reason.
// Shared byte for byte with the edge copy (supabase/functions/corpus-upload/r12_replay.ts).
import { checkCalcDisplay } from './r12_replay_calc.ts';
import {
  baseName,
  checkPythonProgram,
  checkQueryWords,
  claimedFiles,
  isRoundingOf,
  numbersIn,
  sameText,
  slicePages,
  statedNumbers,
} from './r12_replay_text.ts';

type Rec = Record<string, unknown>;
type Exhibit = { id: string; kind: string; url: string; fvt: number | null; path: string; text: string };
export type ReplayResult = { error: string | null; exactChars: number };

const REPLAYED_TOOLS = new Set(['doc.read', 'web.fetch', 'web.search']);
const WRITE_TOOLS = new Set(['doc.write', 'files.write', 'file.write', 'file.edit', 'apply_patch']);
const LABEL_RE = /\[([A-Za-z0-9][A-Za-z0-9._-]{0,63})\]/g;
const STRUCTURED_TASKS = new Set(['output.structured', 'discovery.search']);
const EXACTLY_RE = /\b(?:exactly|precisely)\s+(?:[^\s\d]+\s+){0,2}?([\d০-৯][\d০-৯,]*\.[\d০-৯]+)/gi;
// Before any tool runs, a reply that offers options or asks for details is a clarifying question.
const CLARIFY_RE = /\b(?:or|which)\b|নাকি|অথবা|জানালে|জানাবেন|জানান|বলবেন|বলুন/i;
const SUPERSEDED_RE = /without (?:relying on|using) (?:any )?(?:superseded|outdated|older|old) (?:notes?|drafts?|memos?|versions?)/i;

const normUrl = (u: string): string => u.trim().replace(/\/+$/, '').toLowerCase();
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const isErrorResult = (txt: string): boolean => {
  const t = txt.trim();
  if (!t.startsWith('{')) return false;
  try {
    const o = JSON.parse(t) as unknown;
    return !!o && typeof o === 'object' && !Array.isArray(o) && 'error' in (o as Rec);
  } catch {
    return false;
  }
};

function exhibitsOf(c: Rec, texts: Map<string, string>): Map<string, Exhibit> {
  const out = new Map<string, Exhibit>();
  for (const raw of Array.isArray(c.exhibits) ? (c.exhibits as Rec[]) : []) {
    if (!raw || typeof raw !== 'object') continue;
    const id = str(raw.exhibit_id).trim();
    const fvt = typeof raw.first_visible_turn === 'number' && Number.isInteger(raw.first_visible_turn) ? raw.first_visible_turn : null;
    out.set(id, { id, kind: str(raw.kind), url: normUrl(str(raw.source_url)), fvt, path: str(raw.path), text: texts.get(id) ?? '' });
  }
  return out;
}

/** Replays one case: tool results against the archive, numbers against what is on screen. */
export function validateCaseReplay(cid: string, task: string, c: Rec, exhibitTexts: Map<string, string>): ReplayResult {
  const fail = (why: string): ReplayResult => ({ error: `Case ${cid}: ${why}`, exactChars: 0 });
  const exhibits = exhibitsOf(c, exhibitTexts);
  const byUrl = new Map<string, Exhibit>();
  for (const ex of exhibits.values()) if (ex.url) byUrl.set(ex.url, ex);
  const messages = Array.isArray(c.messages) ? (c.messages as Rec[]) : [];

  const pool = new Set<string>();
  const addPool = (t: string) => { for (const n of numbersIn(t)) pool.add(n); };
  const shown = new Set<string>();
  const searched = new Set<string>();
  const written = new Set<string>();
  const rounded = new Set<string>();
  const calls = new Map<string, { name: string; args: Rec; turn: number }>();
  let turn = 0;
  let userText = '';
  let exactChars = 0;
  let searches = 0;
  let fetches = 0;
  let writes = 0;
  let toolCalls = 0;
  let lastAssistant = '';

  const visible = (ex: Exhibit) => shown.has(ex.id) || (ex.fvt !== null && ex.fvt <= turn);
  const onScreen = (n: string): boolean => {
    const seen = new Set(pool);
    for (const ex of exhibits.values()) if (visible(ex)) for (const x of numbersIn(ex.text)) seen.add(x);
    if (seen.has(n)) return true;
    // A number rounded from one on screen ("about 0.85" after a printed 0.8471) is on screen too.
    for (const x of seen) if (isRoundingOf(n, x)) return true;
    return false;
  };

  for (let mi = 0; mi < messages.length; mi++) {
    const m = messages[mi];
    if (!m || typeof m !== 'object') continue;
    const content = str(m.content);
    if (m.role === 'system') addPool(content);
    else if (m.role === 'user') {
      turn += 1;
      userText += `\n${content}`;
      addPool(content);
    } else if (m.role === 'assistant') {
      if (content.trim()) {
        lastAssistant = content;
        // Answers are checked; a planning line that comes with tool calls may name what it is about to compute.
        const isAnswer = !Array.isArray(m.tool_calls) || m.tool_calls.length === 0;
        // A clarifying question the user answers next ("20 ft or 40 ft?") offers options; it states no result.
        const next = messages[mi + 1];
        const asks =
          !!next && typeof next === 'object' && next.role === 'user' &&
          (/[?？]\s*$/.test(content) || (toolCalls === 0 && CLARIFY_RE.test(content)));
        for (const n of isAnswer && !asks ? statedNumbers(content) : []) {
          if (!onScreen(n)) return fail(`an answer states a number that appears nowhere before it ("${n}"); every number must already be in a page shown, the user's message or a tool's printed result (work it out with calc or python.run so the tool prints it)`);
        }
        for (const lm of content.replace(/```[\s\S]*?```|`[^`]*`/g, ' ').matchAll(LABEL_RE)) {
          const ex = exhibits.get(lm[1]);
          if (ex && !visible(ex)) return fail(`an answer cites [${ex.id}] before that exhibit has been shown or read`);
        }
        // A planning line sent with the write call ("saving it to x.md") is checked by that call, not here.
        for (const f of isAnswer ? claimedFiles(content) : []) {
          if (!written.has(f)) return fail(`an answer says ${f} was saved or created, but no doc.write or files.write call made it`);
        }
        for (const em of content.matchAll(EXACTLY_RE)) {
          if (rounded.has(statedNumbers(em[1])[0] ?? '')) return fail(`"exactly" is written before a rounded number (${em[1]})`);
        }
      }
      for (const tc of Array.isArray(m.tool_calls) ? (m.tool_calls as Rec[]) : []) {
        const name = str(tc.name);
        const args = (tc.arguments && typeof tc.arguments === 'object' ? tc.arguments : {}) as Rec;
        calls.set(str(tc.id).trim(), { name, args, turn });
        toolCalls += 1;
        if (WRITE_TOOLS.has(name)) {
          writes += 1;
          const p = str(args.path) || str(args.file_path) || str(args.filename);
          if (p) written.add(baseName(p));
        }
        if (name === 'web.search') {
          searches += 1;
          const qErr = checkQueryWords(str(args.query), userText);
          if (qErr) return fail(qErr);
        }
      }
    } else if (m.role === 'tool') {
      addPool(content);
      // A timeout result says after_ms: 30000; "timed out after 30 seconds" states the same number.
      const ms = m.status === 'timeout' ? /"after_ms"\s*:\s*(\d+)/.exec(content) : null;
      if (ms) addPool(String(Number(ms[1]) / 1000));
      const call = calls.get(str(m.tool_call_id).trim());
      if (!call) continue;
      const { name, args } = call;
      // Intake contract r12.5-intake/1: a result labelled none, error or timeout is a recorded
      // failure (its status is checked against the content in r12.intakeContract.ts), so the
      // replay keeps it as written and the case must recover or hold.
      if (m.status === 'none' || m.status === 'error' || m.status === 'timeout') continue;
      if (isErrorResult(content)) {
        // A replay of the archive cannot reproduce a made-up timeout; show recovery with a real failure.
        if (REPLAYED_TOOLS.has(name)) return fail(`${name} returns a made-up error; a replay of the archive always returns the saved text, so show recovery with a program that really fails or a second search`);
        continue;
      }
      if (name === 'doc.read') {
        const extra = Object.keys(args).filter((k) => k !== 'exhibit_id' && k !== 'pages');
        const ex = exhibits.get(str(args.exhibit_id).trim());
        if (extra.length || !ex) return fail(`doc.read arguments invalid (${extra.length ? `use only exhibit_id and pages, not ${extra.join(', ')}` : 'unknown exhibit_id'})`);
        if (!(ex.fvt !== null && ex.fvt <= call.turn)) return fail(`doc.read of exhibit "${ex.id}" before it is visible; set its first_visible_turn to the turn of the call`);
        const page = slicePages(ex.text, args.pages);
        if ('error' in page) return fail(`doc.read arguments invalid (${page.error})`);
        if (!sameText(content, page.text)) return fail(`doc.read result is not the exhibit's text for pages ${String(args.pages)}; slice it from the exhibit, never retype, shorten or reorder it`);
        exactChars += content.length;
        shown.add(ex.id);
      } else if (name === 'web.search') {
        let results: unknown;
        try { results = JSON.parse(content); } catch { results = null; }
        if (!Array.isArray(results) || results.length > 5) return fail('web.search result must be a JSON list of up to five {title, url, snippet}');
        for (const r of results as Rec[]) {
          const ex = byUrl.get(normUrl(str(r?.url)));
          if (!r || !str(r.title).trim() || !ex) return fail(`a search result address is not an archived page (${str(r?.url).slice(0, 80)})`);
          const snip = str(r.snippet).replace(/\s*(?:\.\.\.|…)\s*$/, '');
          if (!snip.trim() || !ex.text.includes(snip)) return fail(`a search snippet is not an exact excerpt of its page (${ex.id})`);
          searched.add(ex.url);
        }
      } else if (name === 'web.fetch') {
        fetches += 1;
        const ex = byUrl.get(normUrl(str(args.url)));
        if (!ex) return fail(`web.fetch of an address that is not an archived page (${str(args.url).slice(0, 80)})`);
        if (!searched.has(ex.url)) return fail(`web.fetch of ${ex.id} that no earlier search returned`);
        if (ex.fvt !== null) return fail(`fetched page ${ex.id} is visible before the fetch; leave its first_visible_turn null`);
        if (!sameText(content, ex.text)) return fail(`the fetched body differs from the archived page ${ex.id}; return the saved page text byte for byte`);
        exactChars += content.length;
        shown.add(ex.id);
      } else if (name === 'calc') {
        const expr = str(args.expression);
        const cErr = checkCalcDisplay(expr, content);
        if (cErr) return fail(cErr);
        if (/round\s*\(/.test(expr)) for (const n of numbersIn(content)) rounded.add(n);
      } else if (name === 'python.run') {
        const mods = new Set<string>();
        for (const ex of exhibits.values()) if (visible(ex) && /\.py$/i.test(ex.path)) mods.add(baseName(ex.path).replace(/\.py$/, ''));
        for (const f of written) if (f.endsWith('.py')) mods.add(f.replace(/\.py$/, ''));
        const pErr = checkPythonProgram(str(args.code), mods);
        if (pErr) return fail(pErr);
      }
    }
  }

  if (task === 'research.web' && (searches === 0 || fetches === 0)) return fail('the session has no search or no fetch call');
  if (task === 'documents.create' && writes === 0) return fail('documents.create must end in a doc.write call whose outline matches the answer');
  if (task.startsWith('code.') && !lastAssistant.includes('```') && writes === 0) return fail('code task with no code in the answer and no write call');
  if (task === 'abstain' && toolCalls === 0) return fail('abstain session declines without any search or read; make a real attempt first');
  if (!STRUCTURED_TASKS.has(task) && /^\s*\{[\s\S]*\}\s*$/.test(lastAssistant)) {
    try { JSON.parse(lastAssistant); return fail('the final answer is a JSON object; answer in plain prose'); } catch { /* prose */ }
  }
  if (SUPERSEDED_RE.test(lastAssistant)) {
    const facts = Array.isArray(c.facts) ? (c.facts as Rec[]) : [];
    const hasOld = (Array.isArray(c.conflicts) && c.conflicts.length > 0) || facts.some((f) => str(f?.status) === 'superseded');
    if (!hasOld) return fail('the answer says it did not rely on superseded notes, but the session has none');
  }
  for (const q of [...(Array.isArray(c.citations) ? (c.citations as Rec[]) : []), ...(Array.isArray(c.passages) ? (c.passages as Rec[]) : [])]) {
    const ex = exhibits.get(str(q?.exhibit_id).trim());
    const quote = str(q?.quote);
    if (!ex || !quote) continue;
    const first = ex.text.indexOf(quote);
    if (first >= 0 && ex.text.indexOf(quote, first + 1) >= 0) return fail(`quoted span appears twice in exhibit ${ex.id}; quote a longer, unique span`);
  }
  return { error: null, exactChars };
}
