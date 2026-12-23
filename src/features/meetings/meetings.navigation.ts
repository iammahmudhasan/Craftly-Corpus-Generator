import { useSyncExternalStore } from 'react';

const CODE = /^#?\/?meetings\/([a-z]{3}-[a-z]{4}-[a-z]{3})$/i;
export const codeFrom = (hash: string): string | null => CODE.exec(hash)?.[1].toLowerCase() ?? null;
/** What somebody pasted: a whole link, or only the code. */
export const codeIn = (text: string): string | null => /[a-z]{3}-[a-z]{4}-[a-z]{3}/i.exec(text)?.[0].toLowerCase() ?? null;
export const linkOf = (code: string) => `${window.location.origin}/#meetings/${code}`;

export function openDoor(code: string | null): void {
  window.location.hash = code ? `meetings/${code}` : 'meetings';
}
const subscribe = (l: () => void) => {
  window.addEventListener('hashchange', l);
  window.addEventListener('popstate', l);
  return () => {
    window.removeEventListener('hashchange', l);
    window.removeEventListener('popstate', l);
  };
};
export const useDoorCode = (): string | null => useSyncExternalStore(subscribe, () => codeFrom(window.location.hash));

/** #meetings/new/chat:<id>: a group asks for a meeting of all its people. */
const GROUP = /^#?\/?meetings\/new\/(chat:[0-9a-f-]{36})$/;
export function useGroupStart(): [string | null, () => void] {
  const key = useSyncExternalStore(subscribe, () => GROUP.exec(window.location.hash)?.[1] ?? null);
  return [key, () => key && openDoor(null)];
}
