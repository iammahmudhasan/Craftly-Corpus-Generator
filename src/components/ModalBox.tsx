import React, { useEffect, useRef, useState } from 'react';

/** The dialogs that are open, the newest last: only that one answers the keyboard. */
const open: HTMLElement[] = [];
const REACHABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/**
 * The box of a dialog, in the page only while the dialog is open. The keyboard goes into it, Tab stays
 * inside, and afterwards it is back where it was. With `onEscape`, Escape calls it.
 */
export const ModalBox: React.FC<React.HTMLAttributes<HTMLDivElement> & { onEscape?: () => void }> = ({ onEscape, className = '', ...rest }) => {
  const box = useRef<HTMLDivElement>(null);
  const [before] = useState(() => document.activeElement);
  const escape = useRef(onEscape);
  useEffect(() => {
    escape.current = onEscape;
  });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    open.push(el);
    // The box itself, not its first field: that would open the keyboard of a phone over the dialog.
    if (!el.contains(document.activeElement)) el.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (open.at(-1) !== el) return;
      if (e.key === 'Escape') return escape.current?.();
      if (e.key !== 'Tab') return;
      const all = [...el.querySelectorAll<HTMLElement>(REACHABLE)].filter((x) => x.getClientRects().length > 0);
      const at = all.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey ? (at <= 0 ? all.at(-1) : null) : at === all.length - 1 || !el.contains(document.activeElement) ? all[0] : null;
      if (!next) return;
      e.preventDefault();
      next.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      open.splice(open.indexOf(el), 1);
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, [before]);
  return <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" {...rest} className={`outline-none ${className}`} />;
};
