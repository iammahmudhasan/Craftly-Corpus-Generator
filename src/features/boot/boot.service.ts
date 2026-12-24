// The opening screen (docs/decisions/0054). Its markup and styles are in index.html, outside #root, so the word is
// already being written while the app loads and React never starts it again.

const FLY_MS = 520;
const FADE_MS = 240;
/** Longest wait for the word; a tab in the background does not run animations. */
const WRITE_CAP_MS = 2600;
/** In the drawing one em is 500 units, and the word starts at 20/520 on its baseline. */
const EM = 500;
const ORIGIN = { x: 20, y: 520 };

let shown: HTMLElement | null = document.getElementById('boot');
const blank = shown?.cloneNode(true) as HTMLElement | undefined;

export function showBoot(): void {
  if (shown || !blank) return;
  shown = blank.cloneNode(true) as HTMLElement;
  shown.classList.add('cl-boot--again');
  document.body.append(shown);
}

function written(el: HTMLElement): Promise<unknown> {
  const strokes = el.getAnimations({ subtree: true }).filter((a) => (a as CSSAnimation).animationName === 'cl-write');
  const ends = strokes.map((a) => a.finished.catch(() => undefined));
  return Promise.race([Promise.all(ends), new Promise((r) => setTimeout(r, WRITE_CAP_MS))]);
}

/** Where the page itself shows the word: text position, size and colour of the visible one. */
function pageWord(): { el: HTMLElement; left: number; baseline: number; size: number; color: string } | null {
  for (const el of document.querySelectorAll<HTMLElement>('[data-wordmark]')) {
    const range = document.createRange();
    range.selectNodeContents(el);
    const box = range.getBoundingClientRect();
    if (box.width === 0 || box.top < 0 || box.bottom > window.innerHeight) continue;
    const mark = document.createElement('i');
    mark.style.cssText = 'display:inline-block;width:0;height:0';
    el.append(mark);
    const baseline = mark.getBoundingClientRect().bottom;
    mark.remove();
    const style = getComputedStyle(el);
    return { el, left: box.left, baseline, size: parseFloat(style.fontSize), color: style.color };
  }
  return null;
}

async function leave(el: HTMLElement, whole: boolean): Promise<void> {
  const word = el.querySelector<HTMLElement>('.cl-boot__word');
  const svg = word?.querySelector('svg');
  el.style.pointerEvents = 'none';
  const target = whole && word && svg && !matchMedia('(prefers-reduced-motion: reduce)').matches ? pageWord() : null;
  if (!target || !word || !svg) {
    await el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: 'ease-in', fill: 'forwards' }).finished;
    return;
  }
  const from = getComputedStyle(word);
  const start = { opacity: from.opacity, color: from.color };
  word.style.animation = 'none';
  svg.querySelectorAll('[mask]').forEach((letter) => letter.removeAttribute('mask'));
  const box = word.getBoundingClientRect();
  const view = svg.viewBox.baseVal;
  const unit = box.width / view.width;
  const scale = target.size / EM / unit;
  const x = target.left - (ORIGIN.x - view.x) * unit * scale - box.left;
  const y = target.baseline - (ORIGIN.y - view.y) * unit * scale - box.top;
  target.el.style.visibility = 'hidden';
  try {
    const paper = getComputedStyle(el).backgroundColor;
    el.animate([{ backgroundColor: paper }, { backgroundColor: 'transparent' }], { duration: FLY_MS, easing: 'ease-in-out', fill: 'forwards' });
    await word.animate(
      [{ transform: 'none', ...start }, { transform: `translate(${x}px, ${y}px) scale(${scale})`, opacity: 1, color: target.color }],
      { duration: FLY_MS, easing: 'cubic-bezier(.65, 0, .2, 1)', fill: 'forwards' }
    ).finished;
  } finally {
    target.el.style.visibility = '';
  }
}

/** Takes the screen away, after the last letter when `whole`. The result calls it off while the word is still being written. */
export function hideBoot(whole: boolean, onLeave: () => void): () => void {
  let off = false;
  void (async () => {
    if (whole && shown) await written(shown);
    // One frame, so that the page under it has its place.
    await new Promise((r) => setTimeout(r, 30));
    if (off) return;
    onLeave();
    const el = shown;
    shown = null;
    if (el) await leave(el, whole).catch(() => undefined).finally(() => el.remove());
  })();
  return () => {
    off = true;
  };
}
