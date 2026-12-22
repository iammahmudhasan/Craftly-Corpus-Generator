import { useCallback, useEffect, useRef, useState } from 'react';

export const SIGN_ID = 'conduct-sign';

/** Which part is on the screen and how far the reader is, measured inside the page's own scroll area. */
export function useReading(ids: readonly string[]) {
  const scroller = useRef<HTMLDivElement | null>(null);
  const bar = useRef<HTMLSpanElement | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const key = ids.join();

  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const top = box.getBoundingClientRect().top;
      const line = top + box.clientHeight * 0.35;
      let current: string | null = null;
      for (const id of [...key.split(','), SIGN_ID]) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= line) current = id;
      }
      // The last part may be too short to reach the line.
      if (box.scrollTop > 0 && box.scrollTop + box.clientHeight >= box.scrollHeight - 4) current = SIGN_ID;
      setActive(current);
      const sign = document.getElementById(SIGN_ID);
      const length = sign ? sign.getBoundingClientRect().top - top + box.scrollTop - box.clientHeight * 0.35 : 0;
      const done = length > 0 ? Math.min(1, box.scrollTop / length) : 1;
      // Written straight to the element: a render for every scrolled pixel would be waste.
      if (bar.current) bar.current.style.scale = `${done} 1`;
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(measure);
    };
    measure();
    box.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(frame);
      box.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [key]);

  const goTo = useCallback((id: string) => {
    const el = document.getElementById(id);
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
    // Keyboard and screen reader users continue from there too.
    el?.focus({ preventScroll: true });
  }, []);

  return { scroller, bar, active, goTo };
}
