import { FILES_MS } from './appUpdate.constants';

/** Fields somebody has typed in. One that is empty again, or gone from the page, has been sent or given up. */
const typed = new Set<HTMLElement>();
let filesAt = -Infinity;

function onInput(e: Event): void {
  const el = e.target;
  if (!(el instanceof HTMLElement)) return;
  if (el instanceof HTMLInputElement && ['file', 'search', 'checkbox', 'radio', 'range'].includes(el.type)) return;
  typed.add(el);
}

/** From the question for a file on: the phone hides the page meanwhile, and the files then wait in it. */
function onFiles(e: Event): void {
  if (!(e.target instanceof HTMLInputElement) || e.target.type !== 'file') return;
  filesAt = e.type === 'cancel' ? -Infinity : Date.now();
}

export function watchUnsaved(): () => void {
  document.addEventListener('input', onInput, true);
  for (const type of ['click', 'change', 'cancel']) document.addEventListener(type, onFiles, true);
  return () => {
    document.removeEventListener('input', onInput, true);
    for (const type of ['click', 'change', 'cancel']) document.removeEventListener(type, onFiles, true);
  };
}

/** Something a new load would throw away: typed text, chosen files, an open dialog. */
export function hasUnsavedWork(): boolean {
  for (const el of typed) {
    const text = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement ? el.value : el.textContent;
    if (!el.isConnected || !text?.trim()) typed.delete(el);
  }
  return typed.size > 0 || Date.now() - filesAt < FILES_MS || document.querySelector('[role="dialog"], dialog[open]') !== null;
}
