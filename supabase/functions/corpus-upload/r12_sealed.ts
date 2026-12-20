/**
 * The sealed pack (CORPUS-NOTE-20DEC-NIGHT §9): split "sealed" cases are held-out test
 * questions, so they take exact answers only. A random guesser passed two of the old
 * three-choice tests, so a sealed question may not offer choices, and an answerable sealed
 * case's answer is one exact value (a number, a date, a name or a quoted line): one line of
 * at most SEALED_ANSWER_MAX_CHARS characters. Refusals (abstain) keep their refusal_kind.
 * Identical copy in supabase/functions/corpus-upload/r12_sealed.ts.
 */
export const SEALED_ANSWER_MAX_CHARS = 200;

const OPTION_LINE_RE = /^\s*\(?([A-Ea-eকখগঘঙ]|[1-5])[).:]\s+\S/;
const INLINE_OPTION_RE = /\(([A-Ea-eকখগঘঙ])\)\s*\S/g;
const OPTIONS_WORD_RE = /\b(options|choices|choose one|which of the following)\b|বিকল্প(গুলো|সমূহ)?\s*[:ঃ]|নিচের কোনটি/i;

/** True when a user message offers answer choices. */
export function offersChoices(text: string): boolean {
  if (OPTIONS_WORD_RE.test(text)) return true;
  const labels = new Set<string>();
  for (const line of text.split('\n')) {
    const m = OPTION_LINE_RE.exec(line);
    if (m) labels.add(m[1].toLowerCase());
  }
  if (labels.size >= 2) return true;
  const inline = new Set(Array.from(text.matchAll(INLINE_OPTION_RE), (m) => m[1].toLowerCase()));
  return inline.size >= 2;
}

/** First problem with a sealed case, or null (other splits always pass). */
export function validateSealedCase(cid: string, c: Record<string, unknown>): string | null {
  if (c.split !== 'sealed') return null;
  const messages = Array.isArray(c.messages) ? (c.messages as Record<string, unknown>[]) : [];
  for (const m of messages) {
    if (m && m.role === 'user' && typeof m.content === 'string' && offersChoices(m.content)) {
      return `Case ${cid}: a sealed question may not offer choices (multiple choice lets a guesser pass); ask for the exact answer`;
    }
  }
  const isRefusal = c.task === 'abstain' || c.approach === 'abstain';
  if (isRefusal) return null;
  const answer = typeof c.answer === 'string' ? c.answer.trim() : '';
  if (!answer) return `Case ${cid}: a sealed case needs its exact answer in "answer" (a number, a date, a name or a quoted line)`;
  if (answer.includes('\n') || Array.from(answer).length > SEALED_ANSWER_MAX_CHARS) {
    return `Case ${cid}: a sealed answer is one exact value on one line of at most ${SEALED_ANSWER_MAX_CHARS} characters (a number, a date, a name or a quoted line)`;
  }
  return null;
}
