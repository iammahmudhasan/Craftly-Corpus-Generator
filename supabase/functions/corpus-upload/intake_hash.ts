// The lead's repeat key (static-suite/intake_check.py, rule D1): the first 16 hex digits of
// sha1(norm(first user message + "||" + (answer or final assistant message))), where norm is
// NFKC, lower case, every run of non-word characters made one space, trimmed. Python's \W is
// "not a letter, digit or underscore", so a Bangla vowel sign counts as a separator there too.
// Pure functions: the sweep (intake_hash_sweep.ts) and scripts/lib/intake-hashes.checks.mjs use them.

const NON_WORD_RE = /[^\p{L}\p{N}_]+/gu;

export function intakeNorm(s: string): string {
  return (s || '').normalize('NFKC').toLowerCase().replace(NON_WORD_RE, ' ').trim();
}

/** json.dumps(x, ensure_ascii=False) with Python's default ", " and ": " separators. */
export function pyJson(x: unknown): string {
  if (x === null || x === undefined) return 'null';
  if (typeof x === 'string') return JSON.stringify(x);
  if (typeof x === 'number' || typeof x === 'boolean') return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(pyJson).join(', ')}]`;
  if (typeof x === 'object') return `{${Object.entries(x as Record<string, unknown>).map(([k, v]) => `${JSON.stringify(k)}: ${pyJson(v)}`).join(', ')}}`;
  return JSON.stringify(String(x));
}

const txt = (x: unknown): string => (typeof x === 'string' ? x : pyJson(x));

async function sha1Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The intake key of one case, or null when the case has no messages to key on. */
export async function intakeQaHash(c: Record<string, unknown>): Promise<string | null> {
  const msgs = Array.isArray(c.messages) ? (c.messages as Record<string, unknown>[]).filter((m) => m && typeof m === 'object') : [];
  if (msgs.length === 0) return null;
  const firstUser = msgs.find((m) => m.role === 'user');
  const q = firstUser ? txt(firstUser.content) : '';
  const ans = 'answer' in c ? txt(c.answer) : '';
  const final = txt(msgs[msgs.length - 1].content);
  return (await sha1Hex(intakeNorm(`${q}||${ans || final}`))).slice(0, 16);
}

/** Keys of every case in an archive's cases.jsonl text (bad lines are skipped). */
export async function intakeHashesOfCasesJsonl(text: string): Promise<string[]> {
  const out = new Set<string>();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const c = JSON.parse(line);
      if (c && typeof c === 'object' && !Array.isArray(c)) {
        const h = await intakeQaHash(c as Record<string, unknown>);
        if (h) out.add(h);
      }
    } catch {
      // not JSON: the upload validator already refused such archives
    }
  }
  return [...out];
}
