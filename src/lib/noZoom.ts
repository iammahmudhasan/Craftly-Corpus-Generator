import { useEffect } from 'react';

let holders = 0;
let viewportBefore: string | null = null;
const viewport = () => document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
// Safari on the iPhone zooms by its own gesture, whatever the page says.
const refuse = (e: Event) => e.preventDefault();

/**
 * No pinch or double-tap zoom while this is on: chat, calls and meetings behave like an app. Pages with
 * something to read keep the zoom (index.css, `.no-zoom`).
 */
export function useNoZoom(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    if (holders++ === 0) {
      const meta = viewport();
      viewportBefore = meta?.content ?? null;
      // Also takes back a zoom the reader brought along from another page.
      if (meta) meta.content = `${viewportBefore}, maximum-scale=1, user-scalable=no`;
      document.documentElement.classList.add('no-zoom');
      document.addEventListener('gesturestart', refuse, { passive: false });
    }
    return () => {
      if (--holders > 0) return;
      const meta = viewport();
      if (meta && viewportBefore !== null) meta.content = viewportBefore;
      document.documentElement.classList.remove('no-zoom');
      document.removeEventListener('gesturestart', refuse);
    };
  }, [on]);
}
