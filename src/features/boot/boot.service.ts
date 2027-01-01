// The opening screen (docs/decisions/0066). Its markup and styles are in index.html, outside #root, so it is there
// before the app is loaded, and a new version of the workspace comes in behind the same screen.

const FADE_MS = 200;

// The model of another feature may be loaded where there is no page (checks).
let shown: HTMLElement | null = typeof document === 'undefined' ? null : document.getElementById('boot');
const blank = shown?.cloneNode(true) as HTMLElement | undefined;

/** `now`: the ring is there at once, without the short pause that hides a quick wait. */
export function showBoot(now = false): void {
  if (!shown && blank) {
    shown = blank.cloneNode(true) as HTMLElement;
    document.body.append(shown);
    shown.classList.toggle('cl-boot--again', !now);
  } else if (now) shown?.classList.remove('cl-boot--again');
}

/** Takes the screen away once the page under it has its place. The result calls it off. */
export function hideBoot(): () => void {
  const timer = setTimeout(() => {
    const el = shown;
    shown = null;
    if (!el) return;
    el.style.pointerEvents = 'none';
    void el
      .animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: 'ease-in', fill: 'forwards' })
      .finished.catch(() => undefined)
      .finally(() => el.remove());
    // A tab in the background does not run animations.
    setTimeout(() => el.remove(), FADE_MS * 3);
  }, 30);
  return () => clearTimeout(timer);
}
