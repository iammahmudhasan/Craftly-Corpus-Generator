import type { ReviewVerdict } from './review.types';

/** What a key press does in the review form. */
export type ReviewShortcut =
  | { kind: 'score'; score: number }
  | { kind: 'move'; step: 1 | -1 }
  | { kind: 'verdict'; verdict: ReviewVerdict }
  | { kind: 'notes' }
  | { kind: 'submit' }
  | { kind: 'skip' }
  | { kind: 'help' }
  | { kind: 'blur' };

export interface ShortcutKey {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  /** True while the focus is in a text field, where plain keys must type text. */
  typing: boolean;
}

const VERDICT_KEYS: Record<string, ReviewVerdict> = { a: 'approved', f: 'needs_fix', r: 'rejected' };

/** Maps a key press to a review action, or null when the browser should handle it. */
export function reviewShortcut(e: ShortcutKey): ReviewShortcut | null {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) return { kind: 'submit' };
  if (e.key === 'Escape') return e.typing ? { kind: 'blur' } : null;
  if (e.typing || e.ctrlKey || e.metaKey || e.altKey) return null;
  if (/^[1-5]$/.test(e.key)) return { kind: 'score', score: Number(e.key) };
  if (e.key === 'ArrowDown' || e.key === 'j') return { kind: 'move', step: 1 };
  if (e.key === 'ArrowUp' || e.key === 'k') return { kind: 'move', step: -1 };
  const k = e.key.toLowerCase();
  if (k in VERDICT_KEYS) return { kind: 'verdict', verdict: VERDICT_KEYS[k] };
  if (k === 'n') return { kind: 'notes' };
  if (k === 's') return { kind: 'skip' };
  if (e.key === '?') return { kind: 'help' };
  return null;
}

/** The criterion to score next: the step from `current`, kept inside the list. */
export function moveCriterion(current: number, step: number, count: number): number {
  return Math.min(Math.max(current + step, 0), Math.max(count - 1, 0));
}

/** After scoring one criterion, jump to the next one still empty (or stay on the last). */
export function nextUnscored(current: number, scored: readonly boolean[]): number {
  for (let i = current + 1; i < scored.length; i++) if (!scored[i]) return i;
  for (let i = 0; i < current; i++) if (!scored[i]) return i;
  return Math.min(current + 1, scored.length - 1);
}

/** The shortcut list shown in the help panel. */
export const SHORTCUT_HELP: readonly { keys: string; action: string }[] = [
  { keys: '1 – 5', action: 'Score the highlighted criterion, then move on' },
  { keys: '↑ ↓  or  K J', action: 'Choose another criterion' },
  { keys: 'A / F / R', action: 'Approve / Needs fix / Reject' },
  { keys: 'N', action: 'Write notes' },
  { keys: 'Esc', action: 'Leave the notes box' },
  { keys: 'Ctrl + Enter', action: 'Save review & next' },
  { keys: 'S', action: 'Skip this archive' },
  { keys: '?', action: 'Show or hide this list' },
];
