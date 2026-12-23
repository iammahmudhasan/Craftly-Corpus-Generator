import { useSyncExternalStore } from 'react';

const KEY = 'craftly-theme';
const CHANGED = 'craftly:theme';

const isDark = () => document.documentElement.classList.contains('dark');

/** White until somebody turns dark on. Kept on this device; public/theme.js reads it before the first paint. */
export function setDark(on: boolean): void {
  document.documentElement.classList.toggle('dark', on);
  try {
    if (on) localStorage.setItem(KEY, 'dark');
    else localStorage.removeItem(KEY);
  } catch {
    // Without storage it lasts until the page is closed.
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** Another tab of the workspace follows. */
window.addEventListener('storage', (e) => {
  if (e.key === KEY) {
    document.documentElement.classList.toggle('dark', e.newValue === 'dark');
    window.dispatchEvent(new Event(CHANGED));
  }
});

export const useDark = (): boolean =>
  useSyncExternalStore((tell) => {
    window.addEventListener(CHANGED, tell);
    return () => window.removeEventListener(CHANGED, tell);
  }, isDark);
