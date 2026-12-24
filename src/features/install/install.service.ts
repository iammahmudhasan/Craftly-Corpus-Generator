// Installing the workspace as an app (docs/decisions/0055). Chrome checks the manifest and the icon once per page and
// remembers a failure, so after one lost request its menu says "This app cannot be installed" until the page is new.
import { useSyncExternalStore } from 'react';

interface InstallEvent extends Event {
  prompt: () => Promise<unknown>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallState = 'waiting' | 'ready' | 'installed';

/** After the page is loaded. Chrome's own menu gives up after 8 s; a check that needs longer has most likely failed. */
const CHECKS_MS = [10_000, 45_000];

let event: InstallEvent | null = null;
let state: InstallState = 'waiting';
const listeners = new Set<() => void>();

function set(next: InstallState, from: InstallEvent | null): void {
  state = next;
  event = from;
  listeners.forEach((run) => run());
}

/** A phone or tablet with a browser that can install, showing the page in a tab. */
export const canInstallHere = (): boolean =>
  'onbeforeinstallprompt' in window && /Android/i.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches;

/** Chrome forgets its answer when the link to the manifest goes away, and checks again when it is back. */
export function checkAgain(): void {
  const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (!link || state !== 'waiting') return;
  link.remove();
  setTimeout(() => document.head.append(link), 300);
}

/** Called before the app is drawn: Chrome says only once that the page can be installed. */
export function watchInstall(): void {
  if (!canInstallHere()) return;
  window.addEventListener('beforeinstallprompt', (e) => set('ready', e as InstallEvent));
  window.addEventListener('appinstalled', () => set('installed', null));
  window.addEventListener('online', checkAgain);
  window.addEventListener('load', () => CHECKS_MS.forEach((ms) => setTimeout(checkAgain, ms)));
}

/** Opens Chrome's question. It can be asked once for each time Chrome says that the page is ready. */
export async function install(): Promise<void> {
  const asked = event;
  if (!asked) return;
  await asked.prompt();
  const { outcome } = await asked.userChoice;
  if (event === asked && state === 'ready') set(outcome === 'accepted' ? 'installed' : 'waiting', null);
}

export const useInstallState = (): InstallState =>
  useSyncExternalStore(
    (run) => {
      listeners.add(run);
      return () => listeners.delete(run);
    },
    () => state
  );
