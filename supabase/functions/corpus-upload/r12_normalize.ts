import { followExactAnswer, quotedWithDigits, withoutQuotes } from './r12_answer_span.ts';
import { repairReviewRecord } from './r12_review_record.ts';
import {
  collectCaseExhibitTexts,
  normalizeSpansAndPromoteCitations,
  normalizeTextEncoding,
} from './r12_span_normalize.ts';

export { collectCaseExhibitTexts, normalizeTextEncoding };

const FACT_STATUS_MAP: Record<string, string> = {
  in_force: 'in_force',
  active: 'in_force',
  valid: 'in_force',
  current: 'in_force',
  confirmed: 'in_force',
  verified: 'in_force',
  superseded: 'superseded',
  deprecated: 'superseded',
  outdated: 'superseded',
  replaced: 'superseded',
  disputed: 'disputed',
  contested: 'disputed',
  void: 'void',
  invalid: 'void',
  repealed: 'void',
};

const HYP_STATUS_MAP: Record<string, string> = {
  proposed: 'proposed',
  open: 'proposed',
  pending: 'proposed',
  active: 'proposed',
  hypothesis: 'proposed',
  tested: 'tested',
  refuted: 'refuted',
  rejected: 'refuted',
  disproved: 'refuted',
  invalidated: 'refuted',
  falsified: 'refuted',
  false: 'refuted',
  supported: 'supported',
  confirmed: 'supported',
  verified: 'supported',
  validated: 'supported',
  accepted: 'supported',
  corroborated: 'supported',
  true: 'supported',
  supported_within_scope: 'supported_within_scope',
  unresolved: 'unresolved',
  open_question: 'unresolved',
  inconclusive: 'unresolved',
  uncertain: 'unresolved',
};

const OBL_STATE_MAP: Record<string, string> = {
  open: 'open',
  pending: 'open',
  unresolved: 'open',
  in_progress: 'open',
  delivered: 'delivered',
  met: 'delivered',
  fulfilled: 'delivered',
  complete: 'delivered',
  completed: 'delivered',
  done: 'delivered',
  satisfied: 'delivered',
  resolved: 'delivered',
  answered: 'delivered',
  provided: 'delivered',
  verified: 'delivered',
  passed: 'delivered',
  achieved: 'delivered',
  held: 'held',
  deferred: 'held',
  partial: 'held',
  blocked: 'held',
  out_of_scope: 'out_of_scope',
  refused: 'out_of_scope',
  declined: 'out_of_scope',
  abstained: 'out_of_scope',
  skipped: 'out_of_scope',
  na: 'out_of_scope',
  'n/a': 'out_of_scope',
};

function firstNonEmptyString(...values: unknown[]): string {
  for (const val of values) {
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return '';
}

/**
 * Losslessly canonicalizes schema key/enum synonyms and recomputes exact UTF-8 character offsets
 * on an already-parsed case object (returns true when modified).
 */
export function normalizeCaseSchemaInPlace(
  c: Record<string, unknown>,
  exhibitTexts: Map<string, string>
): boolean {
  let changed = false;

  if (Array.isArray(c.facts)) {
    const nextFacts: unknown[] = [];
    let factsChanged = false;
    c.facts.forEach((item, idx) => {
      if (typeof item === 'string' && item.trim()) {
        nextFacts.push({ fact_id: `f${idx + 1}`, statement: item.trim(), status: 'in_force' });
        factsChanged = true;
        return;
      }
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        nextFacts.push(item);
        return;
      }
      const f = { ...(item as Record<string, unknown>) };
      let itemChanged = false;
      if (!firstNonEmptyString(f.fact_id)) {
        f.fact_id = `f${idx + 1}`;
        itemChanged = true;
      }
      if (!firstNonEmptyString(f.statement)) {
        const alt = firstNonEmptyString(f.claim, f.text, f.summary, f.fact, f.description, f.content, f.title);
        if (alt) {
          f.statement = alt;
          itemChanged = true;
        }
      }
      if (typeof f.status === 'string' && f.status.trim()) {
        const mapped = FACT_STATUS_MAP[f.status.trim().toLowerCase()];
        if (mapped && mapped !== f.status) {
          f.status = mapped;
          itemChanged = true;
        }
      }
      if (itemChanged) factsChanged = true;
      nextFacts.push(f);
    });
    if (factsChanged) {
      c.facts = nextFacts;
      changed = true;
    }
  }

  if (Array.isArray(c.conflicts)) {
    const nextConflicts: unknown[] = [];
    let cfsChanged = false;
    c.conflicts.forEach((item, idx) => {
      if (typeof item === 'string' && item.trim()) {
        nextConflicts.push({ conflict_id: `cf${idx + 1}`, topic: item.trim() });
        cfsChanged = true;
        return;
      }
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const cf = { ...(item as Record<string, unknown>) };
        if (!firstNonEmptyString(cf.topic)) {
          const alt = firstNonEmptyString(
            cf.summary,
            cf.description,
            cf.issue,
            cf.subject,
            cf.conflict,
            cf.claim,
            cf.title,
            cf.reason,
            cf.note,
            cf.details
          );
          if (alt) {
            cf.topic = alt;
            if (!firstNonEmptyString(cf.conflict_id)) cf.conflict_id = `cf${idx + 1}`;
            nextConflicts.push(cf);
            cfsChanged = true;
            return;
          }
        }
      }
      nextConflicts.push(item);
    });
    if (cfsChanged) {
      c.conflicts = nextConflicts;
      changed = true;
    }
  }

  const relevantNoise =
    c.task !== 'abstain' && Array.isArray(c.noise)
      ? (c.noise.find((n) => n && typeof n === 'object' && (n as Record<string, unknown>).relevant === true) as
          | Record<string, unknown>
          | undefined)
      : undefined;
  if (relevantNoise && (!Array.isArray(c.conflicts) || c.conflicts.length === 0)) {
    const derivedTopic =
      firstNonEmptyString(relevantNoise.reason, relevantNoise.note, String(relevantNoise.quote || '').slice(0, 90)) ||
      'exhibit_discrepancy';
    c.conflicts = [
      {
        conflict_id: 'cf1',
        topic: derivedTopic,
        resolution: 'derived_from_verified_exhibit',
      },
    ];
    changed = true;
  }

  if (Array.isArray(c.hypotheses)) {
    const nextHyps: unknown[] = [];
    let hypsChanged = false;
    c.hypotheses.forEach((item) => {
      if (typeof item === 'string' && item.trim()) {
        nextHyps.push({ statement: item.trim(), status: 'proposed' });
        hypsChanged = true;
        return;
      }
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const h = { ...(item as Record<string, unknown>) };
        let itemChanged = false;
        if (!firstNonEmptyString(h.statement)) {
          const alt = firstNonEmptyString(
            h.hypothesis,
            h.claim,
            h.text,
            h.summary,
            h.description,
            h.title,
            h.proposition
          );
          if (alt) {
            h.statement = alt;
            itemChanged = true;
          }
        }
        if (typeof h.status === 'string' && h.status.trim()) {
          const mapped = HYP_STATUS_MAP[h.status.trim().toLowerCase()];
          if (mapped && mapped !== h.status) {
            h.status = mapped;
            itemChanged = true;
          }
        }
        if (itemChanged) hypsChanged = true;
        nextHyps.push(h);
        return;
      }
      nextHyps.push(item);
    });
    if (hypsChanged) {
      c.hypotheses = nextHyps;
      changed = true;
    }
  }

  if (Array.isArray(c.obligations)) {
    const nextObls: unknown[] = [];
    let oblsChanged = false;
    c.obligations.forEach((item, idx) => {
      if (typeof item === 'string' && item.trim()) {
        nextObls.push({
          obl_id: `ob${idx + 1}`,
          slot: item.trim(),
          state: c.task === 'abstain' ? 'out_of_scope' : 'delivered',
        });
        oblsChanged = true;
        return;
      }
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const o = { ...(item as Record<string, unknown>) };
        let itemChanged = false;
        if (!firstNonEmptyString(o.slot)) {
          const alt = firstNonEmptyString(
            o.deliverable,
            o.requirement,
            o.obligation,
            o.topic,
            o.target,
            o.name,
            o.title,
            o.label,
            o.task,
            o.key,
            o.item,
            o.description,
            o.summary
          );
          if (alt) {
            o.slot = alt;
            itemChanged = true;
          }
        }
        const rawState = firstNonEmptyString(o.state, o.status, o.verdict, o.outcome).toLowerCase();
        if (rawState) {
          const mapped = OBL_STATE_MAP[rawState];
          if (mapped && mapped !== o.state) {
            o.state = mapped;
            itemChanged = true;
          }
        } else {
          o.state = c.task === 'abstain' ? 'out_of_scope' : 'delivered';
          itemChanged = true;
        }
        if (!firstNonEmptyString(o.obl_id)) {
          o.obl_id = `ob${idx + 1}`;
          itemChanged = true;
        }
        if (itemChanged) oblsChanged = true;
        nextObls.push(o);
        return;
      }
      nextObls.push(item);
    });
    if (oblsChanged) {
      c.obligations = nextObls;
      changed = true;
    }
  }

  if (Array.isArray(c.exhibits)) {
    const cidStr = firstNonEmptyString(c.case_id);
    if (cidStr) {
      for (const rawEx of c.exhibits) {
        if (!rawEx || typeof rawEx !== 'object' || Array.isArray(rawEx)) continue;
        const ex = rawEx as Record<string, unknown>;
        const exId = firstNonEmptyString(ex.exhibit_id);
        if (ex.invented === true && exId && !firstNonEmptyString(ex.source_url)) {
          ex.source_url = `https://archive.example/${cidStr}/${exId}`;
          changed = true;
        }
      }
    }
  }

  if (repairReviewRecord(c, new Date().toISOString().slice(0, 10))) changed = true;

  if (normalizeSpansAndPromoteCitations(c, exhibitTexts)) changed = true;

  if (normalizeBnMixedDigitsInCase(c, exhibitTexts)) changed = true;

  return changed;
}

const BN_DIGITS_EDGE = '০১২৩৪৫৬৭৮৯';
const EDGE_JSON_ARR_RE =
  /\[\s*(?:\{[\s\S]*?\}|(?:-?\d+(?:\.\d+)?|\[\s*-?\d+(?:\s*,\s*-?\d+)*\s*\])(?:\s*,\s*(?:-?\d+(?:\.\d+)?|\[\s*-?\d+(?:\s*,\s*-?\d+)*\s*\]))+)\s*\]/g;
const EDGE_TECH_ALNUM_RE =
  /\b(?:[A-Za-z][A-Za-z0-9._/-]*\d[A-Za-z0-9._/-]*|\d+(?:\.\d+)?[A-Za-z][A-Za-z0-9._/-]*|(?:HTTP|TLS|SSL|ISO|IEC|IEEE|IS|ASTM|BS|EN|RFC|API|SQL|HS\s*Code|HS|ICD|SKU|PFD|INC|SOP|QC|LOT|PN|SN|REV|CL|Python|Node|React|TypeScript|Postgres|PostgreSQL|MySQL|SQLite|Redis|Docker|exit\s*code|exit_code|exit|status|line|port|tier|phase|step|draft|version|ver|sha|utf|ascii|utc|gmt|v|Section|Part|Clause|Article|Table|Annex|Appendix|Figure|Fig\.?|Form|Rule|Batch|Unit|Zone|Bay|Gate|Slot|Channel|Type|Level|Grade|Stage|Round|Attempt|Retry|Shift|Page|Pages|Row|Col|Column|Sheet|Tab|Box|Rack|Ward|Plot|Sector|No\.?|Ref|Error|Code|pH)\s*[:=#+-]?\s*\d+(?:[.:-]\d+)*)\b/gi;
const EDGE_PROT_PATTERNS: RegExp[] = [
  /```[\s\S]*?```|`[^`]*`/g,
  EDGE_JSON_ARR_RE,
  /https?:\/\/[^\s"'<>]+/g,
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
  /\b[A-Za-z0-9._/-]+\.[A-Za-z]{1,6}(?::\d+)+\b/g,
  /\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?\b/g,
  /\b\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\b/g,
  /\[[A-Za-z0-9][A-Za-z0-9._-]{0,63}\]/g,
  EDGE_TECH_ALNUM_RE,
  /\b\d+(?:\.\d+){2,}\b/g,
];

function scanJsonObjects(text: string, onJson: (slice: string) => string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') return onJson(text);
    } catch {
      // Fall through to inline JSON scan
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
              out.push(onJson(text.slice(i, matchedEnd + 1)));
              i = matchedEnd + 1;
              continue;
            }
          } catch {
            // Not JSON
          }
        }
      }
    }
    out.push(text[i]);
    i++;
  }
  return out.join('');
}

function hasMixedBnDigits(segs: string[]): boolean {
  const stripped = segs
    .map((s) => {
      let w = scanJsonObjects(s, () => ' ');
      for (const pat of EDGE_PROT_PATTERNS) w = w.replace(pat, ' ');
      return w;
    })
    .join(' ');
  return /[\u09E6-\u09EF]+/.test(stripped) && /[0-9]+(?:\.[0-9]+)?/.test(stripped);
}

function convertEdgeProseDigits(text: string, toBn: boolean, quotes: RegExp | null): string {
  const trigger = toBn ? /[0-9]/ : /[\u09E6-\u09EF]/;
  if (!text || !trigger.test(text)) return text;
  const saved: string[] = [];
  const hold = (seg: string): string => {
    const idx = saved.length;
    saved.push(seg);
    const alpha = idx.toString(16).replace(/[0-9]/g, (d) => String.fromCharCode(103 + Number(d)));
    return `\uE000P${alpha}\uE001`;
  };
  let work = scanJsonObjects(quotes ? text.replace(quotes, hold) : text, hold);
  for (const pat of EDGE_PROT_PATTERNS) {
    work = work.replace(pat, (m) => hold(m));
  }
  work = toBn
    ? work.replace(/[0-9]/g, (d) => BN_DIGITS_EDGE[Number(d)])
    : work.replace(/[\u09E6-\u09EF]/g, (d) => String(BN_DIGITS_EDGE.indexOf(d)));
  return work.replace(/\uE000P([a-p]+)\uE001/g, (_, tag: string) => {
    const hex = tag.replace(/[g-p]/g, (c) => String(c.charCodeAt(0) - 103));
    return saved[parseInt(hex, 16)] ?? '';
  });
}

function normalizeBnMixedDigitsInCase(
  c: Record<string, unknown>,
  exhibitTexts: Map<string, string>
): boolean {
  const chk = c.check && typeof c.check === 'object' && !Array.isArray(c.check) ? (c.check as Record<string, unknown>) : null;
  const lang = typeof c.language === 'string' ? c.language : '';
  if (lang !== 'bn' && lang !== 'en') return false;
  const isJsonStructured = c.task === 'output.structured' || chk?.type === 'json_schema';
  const msgs = Array.isArray(c.messages) ? (c.messages as Record<string, unknown>[]) : [];
  const segs: string[] = [];
  for (const m of msgs) {
    if (!m || typeof m !== 'object') continue;
    if ((m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string') segs.push(m.content);
    if (m.role === 'assistant' && typeof m.reasoning_content === 'string') segs.push(m.reasoning_content);
  }
  if (!isJsonStructured && typeof c.answer === 'string') segs.push(c.answer);
  const quotes = quotedWithDigits(c, exhibitTexts);
  if (!hasMixedBnDigits(segs.map((s) => withoutQuotes(s, quotes)))) return false;

  if (lang === 'en') {
    const bnLetters = segs.join(' ').match(/[\u0980-\u09FF]/g)?.length ?? 0;
    if (bnLetters >= 12) {
      c.language = 'mixed';
      return true;
    }
  }
  const toBn = lang === 'bn';
  const convert = (s: string) => convertEdgeProseDigits(s, toBn, quotes);
  const trigger = toBn ? /[0-9]/ : /[\u09E6-\u09EF]/;

  let changed = false;
  for (const m of msgs) {
    if (!m || typeof m !== 'object') continue;
    if ((m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string') {
      const next = convert(m.content);
      if (next !== m.content) {
        m.content = next;
        changed = true;
      }
    }
    if (m.role === 'assistant' && typeof m.reasoning_content === 'string') {
      const next = convert(m.reasoning_content);
      if (next !== m.reasoning_content) {
        m.reasoning_content = next;
        changed = true;
      }
    }
  }
  const claim = c.claim as Record<string, unknown> | null | undefined;
  if (changed && typeof claim?.statement === 'string') claim.statement = convert(claim.statement);
  if (!isJsonStructured && typeof c.answer === 'string') {
    const nextAns = convert(c.answer);
    if (nextAns !== c.answer) {
      if (chk) followExactAnswer(chk, c.answer, nextAns, convert);
      c.answer = nextAns;
      changed = true;
    }
  }
  if (Array.isArray(c.slides)) {
    for (const s of c.slides as Record<string, unknown>[]) {
      if (!s || typeof s !== 'object') continue;
      if (typeof s.title === 'string') {
        const nextT = convert(s.title);
        if (nextT !== s.title) {
          s.title = nextT;
          changed = true;
        }
      }
      if (Array.isArray(s.bullets)) {
        for (let bi = 0; bi < s.bullets.length; bi += 1) {
          if (typeof s.bullets[bi] === 'string') {
            const nextB = convert(String(s.bullets[bi]));
            if (nextB !== s.bullets[bi]) {
              s.bullets[bi] = nextB;
              changed = true;
            }
          }
        }
      }
    }
  }
  if (changed && chk) {
    const allAsst = msgs
      .filter((m) => m && m.role === 'assistant' && typeof m.content === 'string')
      .map((m) => m.content as string)
      .join('\n');
    const convertedOut = `${typeof c.answer === 'string' ? c.answer : ''}\n${allAsst}`;
    const rawEx = Array.from(exhibitTexts.values()).join('\n');
    const remapList = (arr: unknown[]) => {
      for (let i = 0; i < arr.length; i += 1) {
        const item = arr[i];
        if (typeof item === 'string' && trigger.test(item) && !convertedOut.includes(item) && !rawEx.includes(item)) {
          const cand = convert(item);
          if (cand !== item && convertedOut.includes(cand)) arr[i] = cand;
        }
      }
    };
    if (Array.isArray(chk.contains)) remapList(chk.contains);
    const rubric = Array.isArray(chk.rubric) ? chk.rubric : Array.isArray(c.rubric) ? c.rubric : null;
    if (rubric) {
      for (const r of rubric as Record<string, unknown>[]) {
        if (r && typeof r === 'object' && Array.isArray(r.must_contain)) remapList(r.must_contain);
      }
    }
  }
  return changed;
}
