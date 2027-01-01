const FENCE_AND_BRACKET_RE = /```[\s\S]*?```|`[^`]*`|\[[A-Za-z0-9][A-Za-z0-9._-]{0,63}\]/g;
const LINE_ORDINAL_RE =
  /(?:^|\n)\s*(?:[-*•]\s*)?(?:#{1,3}\s*)?(?:\*{1,2})?(?:(?:Step|ধাপ|Slide|স্লাইড)\s*[-#:]?\s*[\d০-৯]{1,3}|[\d০-৯]{1,3}[.):])(?=\s|\*)/gi;
const BN_ORDINAL_DATE_RE =
  /[\d০-৯]+(?:ই|শে|ঠা|রা|লা|তম|য়|ষ্ঠ|র্থ)(?=\s|$|[.,।?!:;)"'\-—–])|(?:[১-৯][\d০-৯]*|[০-৯]+)ম(?=\s|$|[.,।?!:;)"'\-—–])/g;
const TECH_ID_PREFIX_RE =
  /(?:\b(?:RFC|ISO|IEC|IEEE|WCAG|UAX|INC|SOP|INV|REC|CL|ANNEX|SEC|SECTION|PAGE|PAGES|VOL|NO|HTTP|PORT|TIER|PHASE|PART|SLIDE|STEP|ROW|COL|COLUMN|LINE|CHAPTER|CLAUSE|TABLE|FIGURE|FIG|ITEM|ATTEMPT|BATCH|RULE|STAGE|TRIAL|RUN|SAMPLE|Q|V)|(?:^|[\s([—–\-*])(?:ধারা|উপধারা|অনুচ্ছেদ|পরিচ্ছেদ|তফসিল|বিধি|প্রজ্ঞাপন|স্মারক|পৃষ্ঠা|অধ্যায়|সারণি|তালিকা|ভার্সন|নম্বর|ধাপ|স্লাইড|সাল))\s*[:=#/-]?\s*[\d০-৯]+(?:\.[\d০-৯]+)*|(?<![\d০-৯A-Za-z_])[\d০-৯]{1,2}\/[\d০-৯]{1,2}\/[\d০-৯]{2,4}(?![\d০-৯A-Za-z_])|(?<![\d০-৯A-Za-z_])[\d০-৯]{1,2}:[\d০-৯]{2}(?::[\d০-৯]{2}(?:\s*(?:AM|PM|UTC|GMT|BST|টা))?|\s*(?:AM|PM|UTC|GMT|BST|টা))(?![\d০-৯A-Za-z_])|\b24\/7\b|২৪\/৭/gi;
const TEXT_PROGRAM_EXT_RE = /\.(?:py|js|jsx|ts|tsx|mjs|cjs|json|sql|sh|bash|yml|yaml|toml|md|txt|csv|html|css)$/i;
const UNIT_SCALE_CUES_RE = /\b(?:thousand|million|billion|lakh|lac|crore|k|mn|bn|cr)\b|হাজার|লাখ|লক্ষ|কোটি|বিলিয়ন/i;
const COMPACT_SCALE_CUE_RE = /(?<![A-Za-z])[\d০-৯]+(?:\.[\d০-৯]+)?\s*(?:[KMBT]|[Cc]r|[Mm]n|[Bb]n|[Ll]akh)\b/;
const NUM_TOKEN_RE = /(?<![A-Za-z0-9_.-])[\d০-৯]+(?:,(?:[\d০-৯]{3}|[\d০-৯]{2}(?=,[\d০-৯]{2,3})))*(?:\.[\d০-৯]+)?(?![A-Za-z0-9_.-])/g;

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
/** Inline code that holds no code (`1600`, `১,০৯০.৫০ টাকা`) is prose: drop its backticks so its numbers are checked. */
const CODE_MARK_RE = /[A-Za-z_=(){}[\]<>/\\:;]/;
export function unwrapProseCode(s: string): string {
  return s.replace(/```[\s\S]*?```|`([^`\n]*)`/g, (m: string, inner: string | undefined) =>
    inner === undefined || CODE_MARK_RE.test(inner) ? m : inner);
}
export function toAsciiDigits(raw: string): string {
  return raw.replace(/[\u09E6-\u09EF]/g, (ch) => String(BN_DIGITS.indexOf(ch)));
}

async function sha256Text(raw: string): Promise<string> {
  const bytes = new TextEncoder().encode(raw);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

const CALC_FUNCS: Record<string, (...args: number[]) => number> = {
  abs: Math.abs,
  // Ties to the even digit on the number as written (prompt: round(2.675, 2) prints 2.68, round(2.5) prints 2).
  round: (x, d) => {
    const f = 10 ** (d ?? 0);
    const y = Number((x * f).toPrecision(15));
    const fl = Math.floor(y);
    const r = y - fl > 0.5 ? fl + 1 : y - fl < 0.5 ? fl : fl % 2 === 0 ? fl : fl + 1;
    return r / f;
  },
  min: Math.min,
  max: Math.max,
  sum: (...a) => a.reduce((s, v) => s + v, 0),
  pow: Math.pow,
  sqrt: Math.sqrt,
  floor: Math.floor,
  ceil: Math.ceil,
  log: Math.log,
  log10: Math.log10,
  int: Math.trunc,
  float: (x) => x,
};

/** Safe recursive-descent arithmetic evaluator without eval(). */
export function safeEvalCalcExpr(expr: string): number {
  const src = toAsciiDigits(expr).replace(/(?<=\d),(?=(?:\d{2},)*\d{3}(?!\d))/g, '').trim();
  if (!src || src.length > 400) throw new Error('calc expression empty or too long');
  let pos = 0;
  const skipWs = () => {
    while (pos < src.length && /\s/.test(src[pos])) pos += 1;
  };
  const parseExpr = (): number => parseAddSub();
  const parseAddSub = (): number => {
    let val = parseMulDiv();
    while (true) {
      skipWs();
      if (src[pos] === '+') {
        pos += 1;
        val += parseMulDiv();
      } else if (src[pos] === '-') {
        pos += 1;
        val -= parseMulDiv();
      } else break;
    }
    return val;
  };
  const parseMulDiv = (): number => {
    let val = parsePow();
    while (true) {
      skipWs();
      if (src[pos] === '*' && src[pos + 1] !== '*') {
        pos += 1;
        val *= parsePow();
      } else if (src.slice(pos, pos + 2) === '//') {
        pos += 2;
        const r = parsePow();
        if (r === 0) throw new Error('division by zero');
        val = Math.floor(val / r);
      } else if (src[pos] === '/') {
        pos += 1;
        const r = parsePow();
        if (r === 0) throw new Error('division by zero');
        val /= r;
      } else if (src[pos] === '%') {
        pos += 1;
        val %= parsePow();
      } else break;
    }
    return val;
  };
  const parsePow = (): number => {
    const base = parseUnary();
    skipWs();
    if (src.slice(pos, pos + 2) === '**') {
      pos += 2;
      const exp = parsePow();
      if (Math.abs(exp) > 1000) throw new Error('exponent too large');
      return base ** exp;
    }
    return base;
  };
  const parseUnary = (): number => {
    skipWs();
    if (src[pos] === '+') {
      pos += 1;
      return parseUnary();
    }
    if (src[pos] === '-') {
      pos += 1;
      return -parseUnary();
    }
    return parsePrimary();
  };
  /** `( … )` or `[ … ]` with comma-separated items, as Python reads a tuple or list. */
  const parseGroup = (): number[] => {
    const close = src[pos] === '(' ? ')' : ']';
    pos += 1;
    const items: number[] = [];
    skipWs();
    if (src[pos] !== close) {
      items.push(parseExpr());
      skipWs();
      while (src[pos] === ',') {
        pos += 1;
        skipWs();
        if (src[pos] === close) break;
        items.push(parseExpr());
        skipWs();
      }
    }
    if (src[pos] !== close) throw new Error(`expected ${close}`);
    pos += 1;
    return items;
  };
  const parsePrimary = (): number => {
    skipWs();
    if (src[pos] === '(' || src[pos] === '[') {
      const isList = src[pos] === '[';
      const items = parseGroup();
      if (isList || items.length !== 1) {
        throw new Error('a list or tuple is not one number: wrap it in sum(), min() or max(), or use python.run for several values');
      }
      return items[0];
    }
    const idMatch = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(pos));
    if (idMatch) {
      const fnName = idMatch[0];
      pos += fnName.length;
      skipWs();
      const fn = CALC_FUNCS[fnName];
      if (!fn || src[pos] !== '(') throw new Error(`unsupported symbol ${fnName}`);
      pos += 1;
      const args: number[] = [];
      // sum([a, b]) / min((a, b)): a whole-argument list or tuple passes its items, as in Python.
      const parseArg = () => {
        skipWs();
        if (src[pos] === '(' || src[pos] === '[') {
          const start = pos;
          const items = parseGroup();
          skipWs();
          if ((src[pos] === ',' || src[pos] === ')') && (src[start] === '[' || items.length !== 1)) {
            args.push(...items);
            return;
          }
          pos = start;
        }
        args.push(parseExpr());
      };
      skipWs();
      if (src[pos] !== ')') {
        parseArg();
        skipWs();
        while (src[pos] === ',') {
          pos += 1;
          parseArg();
          skipWs();
        }
      }
      if (src[pos] !== ')') throw new Error('missing )');
      pos += 1;
      return fn(...args);
    }
    const numMatch = /^\d+(?:\.\d+)?/.exec(src.slice(pos));
    if (!numMatch) throw new Error(`unexpected token at ${pos}`);
    pos += numMatch[0].length;
    return Number(numMatch[0]);
  };
  const out = parseExpr();
  skipWs();
  if (pos !== src.length || !Number.isFinite(out)) throw new Error('invalid calc expression');
  return out;
}

/** Validates execution receipts, concise doc.read, chain depth, and number tracing. */
export async function validateCaseReceiptsDocReadAndNumbers(
  cid: string,
  task: string,
  messages: Record<string, unknown>[],
  exhibitTexts: Map<string, string>,
  answer: unknown,
  lastAssistantText: string,
  members?: Map<string, Uint8Array>
): Promise<{ error: string | null; assistantChars: number; toolChars: number; hasReceipt: boolean }> {
  const callsById = new Map<string, { name: string; arguments: Record<string, unknown> }>();
  let assistantChars = 0;
  let toolChars = 0;
  let chainCalls = 0;
  let hasReceipt = false;
  const toolOutputs: string[] = [];
  const userPrompts: string[] = [];

  for (const m of messages) {
    if (m.role === 'user') {
      if (typeof m.content === 'string' && m.content.trim()) userPrompts.push(m.content);
    } else if (m.role === 'assistant') {
      if (typeof m.content === 'string') assistantChars += m.content.trim().length;
      if (typeof m.reasoning_content === 'string') assistantChars += m.reasoning_content.trim().length;
      if (Array.isArray(m.tool_calls)) {
        for (const tc of m.tool_calls as Record<string, unknown>[]) {
          callsById.set(String(tc.id || ''), {
            name: String(tc.name || ''),
            arguments: (tc.arguments || {}) as Record<string, unknown>,
          });
          chainCalls += 1;
        }
      }
    } else if (m.role === 'tool') {
      const txt = typeof m.content === 'string' ? m.content : '';
      toolChars += txt.length;
      toolOutputs.push(txt);
      const tc = callsById.get(String(m.tool_call_id || '').trim());
      if (!tc) continue;
      if (tc.name === 'doc.read') {
        const exFull = exhibitTexts.get(String(tc.arguments.exhibit_id || '').trim()) || '';
        if (exFull.length > 2500 && txt.length > Math.max(12000, Math.floor(exFull.length * 0.58))) {
          return {
            error: `Case ${cid}: doc.read returned full ${exFull.length}-char exhibit (${txt.length} chars); return excerpt only`,
            assistantChars,
            toolChars,
            hasReceipt,
          };
        }
      } else if (tc.name === 'python.run' || tc.name === 'calc') {
        const rec = m.execution_receipt as Record<string, unknown> | undefined;
        if (!rec || typeof rec !== 'object' || Array.isArray(rec)) {
          return {
            error: `Case ${cid}: ${tc.name} tool message requires verified execution_receipt`,
            assistantChars,
            toolChars,
            hasReceipt,
          };
        }
        hasReceipt = true;
        // The expression or code the model ran is on screen with its receipt: its operands are traceable.
        toolOutputs.push(String((tc.name === 'python.run' ? tc.arguments.code : tc.arguments.expression) || ''));
        if (rec.verified_result !== undefined && rec.verified_result !== null) {
          toolOutputs.push(String(rec.verified_result));
        }
        if (typeof rec.stdout === 'string' && rec.stdout) {
          toolOutputs.push(rec.stdout);
        }
        if (tc.name === 'python.run') {
          const code = String(tc.arguments.code || '');
          if (rec.code_sha256 !== (await sha256Text(code))) {
            return { error: `Case ${cid}: python.run execution_receipt.code_sha256 mismatch`, assistantChars, toolChars, hasReceipt };
          }
          if (typeof rec.python_version !== 'string' || !rec.python_version.trim() || typeof rec.exit_code !== 'number' || !Number.isInteger(rec.exit_code)) {
            return { error: `Case ${cid}: python.run execution_receipt missing python_version or integer exit_code`, assistantChars, toolChars, hasReceipt };
          }
          if (typeof rec.stdout !== 'string' || rec.result_sha256 !== (await sha256Text(rec.stdout))) {
            return { error: `Case ${cid}: python.run execution_receipt.result_sha256 mismatch`, assistantChars, toolChars, hasReceipt };
          }
        } else {
          const expr = String(tc.arguments.expression || '');
          if (rec.code_sha256 !== (await sha256Text(expr))) {
            return { error: `Case ${cid}: calc execution_receipt.code_sha256 mismatch`, assistantChars, toolChars, hasReceipt };
          }
          if (typeof rec.stdout !== 'string' || rec.result_sha256 !== (await sha256Text(rec.stdout))) {
            return { error: `Case ${cid}: calc execution_receipt.result_sha256 mismatch`, assistantChars, toolChars, hasReceipt };
          }
          try {
            const expected = safeEvalCalcExpr(expr);
            const reported = Number(toAsciiDigits(String(rec.verified_result ?? rec.stdout)).replace(/,/g, ''));
            if (!Number.isFinite(reported) || Math.abs(reported - expected) > Math.max(1e-4, Math.abs(expected) * 1e-5)) {
              return { error: `Case ${cid}: calc expression "${expr}" evaluates to ${expected}, not ${reported}`, assistantChars, toolChars, hasReceipt };
            }
          } catch (e) {
            return { error: `Case ${cid}: calc receipt error (${e instanceof Error ? e.message : 'invalid'})`, assistantChars, toolChars, hasReceipt };
          }
        }
      }
    }
  }

  if (task === 'tools.chain' && chainCalls < 3) {
    return { error: `Case ${cid}: tools.chain requires >=3 meaningful tool calls (got ${chainCalls})`, assistantChars, toolChars, hasReceipt };
  }

  if (task !== 'abstain' && task !== 'safety.injection' && (exhibitTexts.size > 0 || toolOutputs.length > 0)) {
    const programTexts: string[] = [];
    if (members && members.size > 0) {
      const progPrefix = `programs/${cid}/`;
      const progDecoder = new TextDecoder('utf-8', { fatal: false });
      for (const [mPath, mBytes] of members.entries()) {
        if (mPath.startsWith(progPrefix) && TEXT_PROGRAM_EXT_RE.test(mPath)) {
          programTexts.push(progDecoder.decode(mBytes));
        }
      }
    }
    const haystack = toAsciiDigits(
      `${Array.from(exhibitTexts.values()).join('\n')}\n${programTexts.join('\n')}\n${toolOutputs.join('\n')}\n${userPrompts.join('\n')}`
    ).replace(/,/g, '');
    const hayNums: number[] = [];
    for (const hm of haystack.matchAll(/\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g)) {
      const hv = Number(hm[0]);
      if (Number.isFinite(hv)) hayNums.push(hv);
    }
    const ansText = unwrapProseCode(`${typeof answer === 'string' ? answer : ''}\n${lastAssistantText}`.normalize('NFC'))
      .replace(FENCE_AND_BRACKET_RE, ' ')
      .replace(LINE_ORDINAL_RE, ' ')
      .replace(BN_ORDINAL_DATE_RE, ' ')
      .replace(TECH_ID_PREFIX_RE, ' ');
    const asciiAns = toAsciiDigits(ansText);
    for (const m of asciiAns.matchAll(NUM_TOKEN_RE)) {
      const tok = m[0].replace(/,/g, '');
      const numV = Number(tok);
      if (!tok.includes('.') && numV < 10) continue;
      const trimmedTok = Number.isFinite(numV) ? String(numV) : tok;
      const intTok = Number.isInteger(numV) ? String(Math.round(numV)) : tok;
      if (haystack.includes(tok) || haystack.includes(trimmedTok) || haystack.includes(intTok)) {
        continue;
      }
      const strictPrecision = task === 'discovery.search';
      const tol = strictPrecision ? Math.max(1e-6, Math.abs(numV) * 1e-6) : Math.max(0.02, Math.abs(numV) * 1e-3);
      const pctTol = strictPrecision ? Math.max(1e-6, Math.abs(numV) * 1e-6) : Math.max(1e-4, Math.abs(numV) * 1e-3);
      const hasScaleCue =
        UNIT_SCALE_CUES_RE.test(haystack) ||
        UNIT_SCALE_CUES_RE.test(ansText) ||
        COMPACT_SCALE_CUE_RE.test(haystack) ||
        COMPACT_SCALE_CUE_RE.test(ansText);
      const scaleFactors = hasScaleCue ? [1e3, 1e5, 1e6, 1e7] : [];
      const matched =
        Number.isFinite(numV) &&
        hayNums.some(
          (hv) =>
            Math.abs(hv - numV) <= tol ||
            Math.abs(hv * 100 - numV) <= tol ||
            Math.abs(hv / 100 - numV) <= pctTol ||
            scaleFactors.some(
              (sf) => Math.abs(hv * sf - numV) <= tol || Math.abs(hv / sf - numV) <= pctTol
            )
        );
      if (!matched) {
        return { error: `Case ${cid}: number "${m[0]}" in answer is not traceable to exhibits or tool outputs`, assistantChars, toolChars, hasReceipt };
      }
    }
  }
  return { error: null, assistantChars, toolChars, hasReceipt };
}
