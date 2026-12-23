/**
 * Parts of the workspace that are downloaded when they are needed, or a moment before (docs/decisions/0042).
 *
 * Not React.lazy: that shows its placeholder for at least a moment even when the part is already here.
 * A part that cannot be downloaded is usually one of an older release, so the page is loaded again once.
 */
import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { isAppReloadHeld } from '../features/appUpdate';

const RELOADED_KEY = 'craftly_part_reload_at';
const RELOAD_GAP_MS = 60_000;

/** At most once a minute, never while a call or an upload is going on, and not without a connection. */
function reloadOnce(): boolean {
  if (isAppReloadHeld() || !navigator.onLine) return false;
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED_KEY) ?? 0) < RELOAD_GAP_MS) return false;
    sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

/**
 * "Not found" is kept by the browser as long as the file itself would be: a year. The files that failed are
 * asked for again past that memory, so a second try, or a new start, sees what the server has now.
 */
async function forgetFailures(err: unknown): Promise<void> {
  const failed = new Set(
    (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter((r) => r.responseStatus >= 400 && /\/assets\/[^/]+\.js$/.test(r.name)).map((r) => r.name)
  );
  const named = /https?:\/\/\S+?\.js/.exec(String(err))?.[0];
  if (named) failed.add(named);
  await Promise.all([...failed].slice(0, 12).map((url) => fetch(url, { cache: 'reload' }).catch(() => undefined)));
}

const Opening: React.FC = () => {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 250);
    return () => clearTimeout(timer);
  }, []);
  if (!slow) return null;
  return (
    <div role="status" aria-label="Opening" className="animate-pulse space-y-5">
      <div className="h-8 w-44 rounded-lg bg-field" />
      <div className="h-36 rounded-2xl bg-field" />
      <div className="h-24 rounded-2xl bg-field" />
    </div>
  );
};

const NotHere: React.FC<{ onAgain: () => void }> = ({ onAgain }) => (
  <div role="alert" className="rounded-2xl border border-zinc-200 px-5 py-10 text-center">
    <p className="text-[15px] font-semibold text-black">This part did not load</p>
    <p className="mt-1 text-[13px] text-zinc-500">Check your connection and try again.</p>
    <button type="button" onClick={onAgain} className="mt-4 inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-ink px-4 text-[13px] font-semibold text-white">
      <RefreshCw className="h-4 w-4" aria-hidden="true" />
      Try again
    </button>
  </div>
);

export type LazyPage<P> = React.FC<P> & { preload: () => Promise<unknown> };

/** `quiet`: a part without a place on the page; nothing is shown while it loads. */
export function lazyPage<P extends object>(load: () => Promise<React.ComponentType<P>>, quiet = false): LazyPage<P> {
  let here: React.ComponentType<P> | null = null;
  let running: Promise<unknown> | null = null;
  const preload = () =>
    (running ??= load().catch((err: unknown) => forgetFailures(err).then(load)).then(
      (part) => {
        here = part;
      },
      (err: unknown) => {
        running = null;
        throw err;
      }
    ));
  const Page: React.FC<P> = (props) => {
    const [, setLoaded] = useState(false);
    const [failed, setFailed] = useState(false);
    const [turn, setTurn] = useState(0);
    useEffect(() => {
      if (here) return;
      let on = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      preload().then(
        () => on && setLoaded(true),
        () => {
          if (!on || reloadOnce()) return;
          setFailed(true);
          if (quiet) timer = setTimeout(() => setTurn((n) => n + 1), 20_000);
        }
      );
      return () => {
        on = false;
        clearTimeout(timer);
      };
    }, [turn]);
    if (here) return React.createElement(here, props);
    if (quiet) return null;
    return failed ? <NotHere onAgain={() => (setFailed(false), setTurn((n) => n + 1))} /> : <Opening />;
  };
  return Object.assign(Page, { preload });
}

/** Downloads parts one after another while the page has nothing else to do. */
export function preloadLater(parts: { preload: () => Promise<unknown> }[], afterMs = 1_500): () => void {
  const line = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (line?.saveData || /2g/.test(line?.effectiveType ?? '')) return () => undefined;
  let on = true;
  const rest = (run: () => void) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(run, { timeout: 3_000 }) : setTimeout(run, 200));
  const next = (i: number) => {
    if (!on || i >= parts.length) return;
    rest(() => void parts[i].preload().then(() => next(i + 1), () => undefined));
  };
  const timer = setTimeout(() => next(0), afterMs);
  return () => {
    on = false;
    clearTimeout(timer);
  };
}
