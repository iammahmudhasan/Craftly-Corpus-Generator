import { useEffect, useRef } from 'react';
import { reviewShortcut, type ReviewShortcut } from './reviewShortcuts.model';

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

/**
 * Listens for review shortcuts on the whole page while `enabled`. Plain keys are ignored
 * while the reviewer types in a text field; Ctrl/⌘ + Enter and Esc work everywhere.
 */
export function useReviewShortcuts(enabled: boolean, onShortcut: (s: ReviewShortcut) => void) {
  const handler = useRef(onShortcut);
  handler.current = onShortcut;

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing) return;
      const s = reviewShortcut({ key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, typing: isTyping(e.target) });
      if (!s) return;
      e.preventDefault();
      handler.current(s);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}
