import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';

const EASE = 'cubic-bezier(0.2, 0.75, 0.25, 1)';
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const nodeOf = (id?: string) => (id ? document.getElementById(`message-${id}`) : null);

/**
 * A new message rises into its place and the thread glides up to make room, in place of a jump.
 * Runs when the messages or `also` change. `follow` scrolls to the end first; what moved by that is played back from where it stood.
 */
export function useThreadMotion(track: RefObject<HTMLDivElement | null>, ids: string[], follow: () => boolean, also: unknown): { remember: () => void } {
  const last = useRef<{ id: string; top: number } | null>(null);
  const slide = useRef<Animation | null>(null);
  const lastId = ids[ids.length - 1];
  const newest = useRef(lastId);
  newest.current = lastId;
  const remember = useCallback(() => {
    const node = nodeOf(newest.current);
    // While the thread glides its places are not final.
    if (node && slide.current?.playState !== 'running') last.current = { id: newest.current, top: node.getBoundingClientRect().top };
  }, []);
  useLayoutEffect(() => {
    const atEnd = follow();
    const before = last.current;
    const from = before ? ids.indexOf(before.id) : -1;
    const fresh = from >= 0 ? ids.slice(from + 1) : [];
    const old = nodeOf(before?.id);
    if (before && old && fresh.length && atEnd && track.current && !still()) {
      const moving = old.getBoundingClientRect().top;
      slide.current?.cancel();
      const place = old.getBoundingClientRect().top;
      const by = before.top - place + (moving - place);
      if (by > 0 && by < window.innerHeight) slide.current = track.current.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: 280, easing: EASE });
      for (const id of fresh.slice(-3)) {
        const node = nodeOf(id);
        const own = node?.dataset.own === 'true';
        const bubble = node?.lastElementChild as HTMLElement | null | undefined;
        if (!bubble) continue;
        bubble.style.transformOrigin = own ? 'bottom right' : 'bottom left';
        bubble.animate([{ opacity: 0, transform: 'translateY(14px) scale(0.94)' }, { opacity: 1, transform: 'none' }], { duration: 280, easing: EASE });
      }
    }
    // The place without the glide: this is where it will stand.
    const node = nodeOf(lastId);
    if (!node) last.current = null;
    else {
      const shift = track.current ? new DOMMatrixReadOnly(getComputedStyle(track.current).transform).m42 : 0;
      last.current = { id: lastId, top: node.getBoundingClientRect().top - shift };
    }
    // `follow` is new on every render and reads only refs.
  }, [ids, also]);
  return { remember };
}
