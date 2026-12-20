// Exact calc replay (R12.5): the calculator accepts digits, + - * / % ( ) , and round(x, n)
// only, works in exact fractions, and its printed result must be the exact value (a result
// that does not end is printed rounded half to even). Shared byte for byte with the edge copy.

type Frac = { n: bigint; d: bigint };

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
const toAscii = (raw: string): string => raw.replace(/[\u09E6-\u09EF]/g, (ch) => String(BN_DIGITS.indexOf(ch)));

const gcd = (a: bigint, b: bigint): bigint => {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y) [x, y] = [y, x % y];
  return x || 1n;
};
const mk = (n: bigint, d: bigint): Frac => {
  if (d === 0n) throw new Error('division by zero');
  const s = d < 0n ? -1n : 1n;
  const g = gcd(n, d);
  return { n: (s * n) / g, d: (s * d) / g };
};
const add = (a: Frac, b: Frac) => mk(a.n * b.d + b.n * a.d, a.d * b.d);
const sub = (a: Frac, b: Frac) => mk(a.n * b.d - b.n * a.d, a.d * b.d);
const mul = (a: Frac, b: Frac) => mk(a.n * b.n, a.d * b.d);
const div = (a: Frac, b: Frac) => mk(a.n * b.d, a.d * b.n);
const floorDiv = (n: bigint, d: bigint): bigint => {
  const q = n / d;
  return (n % d !== 0n && (n < 0n) !== (d < 0n)) ? q - 1n : q;
};
/** Python's a % b: a - b * floor(a / b). */
const mod = (a: Frac, b: Frac): Frac => {
  const q = div(a, b);
  return sub(a, mul(b, mk(floorDiv(q.n, q.d), 1n)));
};

/** Rounds to `places` decimals, ties to the even digit (Python's round). */
export function roundHalfEven(x: Frac, places: number): Frac {
  const scale = 10n ** BigInt(Math.max(0, places));
  const num = x.n * scale;
  let q = floorDiv(num, x.d);
  const rem = num - q * x.d; // 0 <= rem < d
  const twice = rem * 2n;
  if (twice > x.d || (twice === x.d && q % 2n !== 0n)) q += 1n;
  return mk(q, scale);
}

/** The value as a plain decimal string if it ends, else null. */
export function exactDecimal(x: Frac): string | null {
  let d = x.d;
  let places = 0;
  while (d % 2n === 0n) { d /= 2n; places += 1; }
  let p5 = 0;
  while (d % 5n === 0n) { d /= 5n; p5 += 1; }
  if (d !== 1n) return null;
  return fixed(x, Math.max(places, p5)).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

function fixed(x: Frac, places: number): string {
  const r = roundHalfEven(x, places);
  const neg = r.n < 0n;
  const scale = 10n ** BigInt(places);
  const abs = ((neg ? -r.n : r.n) * scale) / r.d;
  const whole = (abs / scale).toString();
  const frac = places > 0 ? '.' + (abs % scale).toString().padStart(places, '0') : '';
  return `${neg && abs !== 0n ? '-' : ''}${whole}${frac}`;
}

/** Parses and evaluates a calc expression exactly; throws with a reason when outside the grammar. */
export function evalCalcExact(expression: string): Frac {
  const src = toAscii(expression).trim();
  if (!src || src.length > 400) throw new Error('expression empty or too long');
  if (src.includes('**')) throw new Error('"**" is not in the calc grammar; write powers as products or use python.run');
  if (src.includes('//')) throw new Error('"//" is not in the calc grammar');
  if (!/^(?:[\d\s+\-*/%().,]|round(?=\s*\())*$/.test(src)) {
    throw new Error('calc accepts digits, + - * / % ( ) , and round(x, n) only');
  }
  let pos = 0;
  const ws = () => { while (pos < src.length && /\s/.test(src[pos])) pos += 1; };
  const expr = (): Frac => {
    let v = term();
    for (;;) {
      ws();
      const ch = src[pos];
      if (ch === '+') { pos += 1; v = add(v, term()); } else if (ch === '-') { pos += 1; v = sub(v, term()); } else return v;
    }
  };
  const term = (): Frac => {
    let v = unary();
    for (;;) {
      ws();
      const ch = src[pos];
      if (ch === '*') { pos += 1; v = mul(v, unary()); } else if (ch === '/') { pos += 1; v = div(v, unary()); } else if (ch === '%') { pos += 1; v = mod(v, unary()); } else return v;
    }
  };
  const unary = (): Frac => {
    ws();
    if (src[pos] === '-') { pos += 1; const v = unary(); return mk(-v.n, v.d); }
    if (src[pos] === '+') { pos += 1; return unary(); }
    return primary();
  };
  const primary = (): Frac => {
    ws();
    if (src.startsWith('round', pos)) {
      pos += 5; ws();
      if (src[pos] !== '(') throw new Error('round needs (');
      pos += 1;
      const x = expr();
      ws();
      let places = 0;
      if (src[pos] === ',') {
        pos += 1;
        const p = expr();
        if (p.d !== 1n || p.n < 0n || p.n > 30n) throw new Error('round(x, n) needs a whole n from 0 to 30');
        places = Number(p.n);
        ws();
      }
      if (src[pos] !== ')') throw new Error('missing )');
      pos += 1;
      return roundHalfEven(x, places);
    }
    if (src[pos] === '(') {
      pos += 1;
      const v = expr();
      ws();
      if (src[pos] !== ')') throw new Error('missing )');
      pos += 1;
      return v;
    }
    const m = /^\d+(?:\.\d+)?/.exec(src.slice(pos));
    if (!m) throw new Error(`unexpected "${src[pos] ?? 'end'}"`);
    pos += m[0].length;
    const [w, f = ''] = m[0].split('.');
    return mk(BigInt(w + f), 10n ** BigInt(f.length));
  };
  const out = expr();
  ws();
  if (pos !== src.length) throw new Error(`unexpected "${src[pos]}"`);
  return out;
}

/** Null when `shown` is the exact value of `expression`; otherwise the reason. */
export function checkCalcDisplay(expression: string, shown: string): string | null {
  let value: Frac;
  try {
    value = evalCalcExact(expression);
  } catch (e) {
    return `calc expression outside the grammar (${e instanceof Error ? e.message : 'invalid'})`;
  }
  const out = toAscii(shown.trim());
  if (!/^-?\d+(?:\.\d+)?$/.test(out)) return `calc result "${shown.trim().slice(0, 40)}" is not a plain number`;
  const exact = exactDecimal(value);
  const places = out.includes('.') ? out.split('.')[1].length : 0;
  if (exact !== null) {
    const trimmed = out.includes('.') ? out.replace(/0+$/, '').replace(/\.$/, '') : out;
    if (trimmed === exact || (trimmed === '-0' && exact === '0')) return null;
    return `calc result "${out}" is not the exact value ${exact}`;
  }
  if (places >= 1 && fixed(value, places) === out) return null;
  return `calc result "${out}" is not the value rounded half to even (${fixed(value, Math.max(places, 6))}…)`;
}
