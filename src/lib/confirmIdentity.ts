/** The server wants to know who is there before an action that is hard to take back (docs/decisions/0074). */
const CONFIRM_FIRST = 428;

/** Shows the question. Answers with the renewed access token, or null when the person gave up. */
type Ask = () => Promise<string | null>;
let ask: Ask | null = null;
let asking: Promise<string | null> | null = null;

export function onConfirmNeeded(next: Ask): () => void {
  ask = next;
  return () => {
    if (ask === next) ask = null;
  };
}

/**
 * Around every request of the website: a refused one shows the question and is then sent once more, so no
 * page needs to know about it. Nothing was written the first time. Two requests at once ask once. Without an
 * answer the refusal goes to whoever asked, with its own words.
 */
export function repeatWhenConfirmed(run: typeof fetch): typeof fetch {
  return async (input, init) => {
    const again = input instanceof Request ? input.clone() : input;
    const res = await run(input, init);
    // Supabase Auth keeps its other requests waiting for this one, also those of the question: they ask beforehand.
    if ((input instanceof Request ? input.url : String(input)).includes('/auth/v1/')) return res;
    if (res.status !== CONFIRM_FIRST || !ask) return res;
    asking ??= ask().finally(() => (asking = null));
    const token = await asking;
    if (!token) return res;
    const headers = new Headers(init?.headers ?? (again instanceof Request ? again.headers : undefined));
    headers.set('Authorization', `Bearer ${token}`);
    return run(again, { ...init, headers });
  };
}
