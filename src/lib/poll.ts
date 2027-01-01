/**
 * Asks again and again, one question at a time, and only while the page is in front.
 *
 * A slow or failing server is asked less often: the wait grows with the time the last answer took and
 * doubles with every failure. A question that was only lost on the way is asked again within seconds. Pages that kept their fixed rhythm once held a busy database down for
 * minutes, because new questions arrived faster than old ones were answered (docs/decisions/0042).
 */
export interface PollOptions {
  /** The wait after an answer, picked between the two; read again each time, so it can depend on a live connection. */
  every: () => readonly [number, number];
  /** Also asks right now. Default: true. */
  now?: boolean;
  /** How long to wait for an answer. Default: POLL_ANSWER_MS. */
  answerMs?: number;
}

export interface Poll {
  /** Something happened: asks soon. Calls that come together are one question. */
  soon: (withinMs?: number) => void;
  stop: () => void;
}

const SLOW_TIMES = 8;
/** An answer that has not come by now is not coming: a phone that changed networks can leave a request open for minutes. */
export const POLL_ANSWER_MS = 45_000;
/** The wait after a first failure, also where the usual rhythm is much slower. */
const RETRY_MS = 6_000;
export const POLL_LONGEST_MS = 300_000;

/** The wait before the next question. */
export function pollDelay(range: readonly [number, number], tookMs: number, failures: number, random: () => number = Math.random): number {
  const [from, to] = range;
  const usual = from + Math.max(0, to - from) * random();
  const slow = tookMs > 1_000 ? tookMs * SLOW_TIMES : 0;
  const wanted = failures ? Math.min(usual, RETRY_MS * (1 + random() / 2)) * 2 ** Math.min(failures - 1, 6) : usual;
  return Math.round(Math.min(Math.max(POLL_LONGEST_MS, usual), Math.max(wanted, slow)));
}

function inTime(answer: Promise<unknown>, ms: number): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}

const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

/** `run` may answer false, or throw, to say that it did not work. */
export function startPoll(run: () => Promise<unknown>, options: PollOptions): Poll {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let due = Infinity;
  let busy = false;
  let again = false;
  let failures = 0;

  const wait = (ms: number) => {
    if (stopped) return;
    clearTimeout(timer);
    due = Date.now() + ms;
    timer = setTimeout(() => void ask(), ms);
  };
  const ask = async () => {
    due = Infinity;
    // A hidden page waits until it is looked at; nothing is planned meanwhile.
    if (stopped || busy || hidden()) return;
    busy = true;
    const began = Date.now();
    try {
      failures = (await inTime(run(), options.answerMs ?? POLL_ANSWER_MS)) === false ? failures + 1 : 0;
    } catch {
      failures++;
    }
    busy = false;
    const next = pollDelay(options.every(), Date.now() - began, failures);
    wait(again && !failures ? Math.min(next, 400) : next);
    again = false;
  };
  const soon = (withinMs = 0) => {
    if (busy) again = true;
    else if (Date.now() + withinMs < due) wait(withinMs);
  };
  const onVisibility = () => {
    if (!hidden()) soon(100 + Math.random() * 500);
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
  if (options.now === false) wait(pollDelay(options.every(), 0, 0));
  else void ask();
  return {
    soon,
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
