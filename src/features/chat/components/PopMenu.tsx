import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';

export interface MenuItem {
  label: string;
  icon: LucideIcon;
  /** Without it the line is left out. */
  run?: () => void;
  danger?: boolean;
}

const WIDTH = 224;

/** A menu next to something, always inside the screen. */
export const PopMenu: React.FC<{ at: DOMRect; label: string; items: MenuItem[]; top?: React.ReactNode; onClose: () => void }> = ({ at, label, items, top, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [y, setY] = useState<number | null>(null);
  useLayoutEffect(() => {
    const height = ref.current?.offsetHeight ?? 0;
    const below = at.bottom + 4;
    setY(below + height + 8 <= window.innerHeight ? below : at.top - height - 4 >= 8 ? at.top - height - 4 : Math.max(8, window.innerHeight - height - 8));
  }, [at, items.length]);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const all = [...(ref.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])];
      const next = all.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1);
      all[(next + all.length) % all.length]?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const left = Math.max(8, Math.min(at.right - WIDTH, window.innerWidth - WIDTH - 8));
  return (
    <div className="fixed inset-0 z-[60]" onClick={onClose}>
      <div ref={ref} style={{ left, top: y ?? 0, visibility: y === null ? 'hidden' : undefined, width: WIDTH }} className="fixed max-h-[calc(100dvh-16px)] overflow-y-auto overscroll-contain rounded-2xl border border-zinc-200 bg-white shadow-lg">
        {top}
        <div role="menu" aria-label={label} className="py-1">
          {items.map(({ label: name, icon: Icon, run, danger }) => run && (
            <button key={name} type="button" role="menuitem" onClick={run} className={`flex h-11 w-full cursor-pointer items-center gap-3 px-4 text-left text-[14px] hover:bg-zinc-100 focus-visible:bg-zinc-100 focus-visible:outline-none ${danger ? 'text-red-700' : 'text-black'}`}>
              <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />{name}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
