import React, { useEffect, useRef } from 'react';
import { ArrowBigUp, Copy, Reply, Trash2 } from 'lucide-react';

const WIDTH = 208;
const HEIGHT = 200;

/** Reply, copy, bump and delete, next to the message and always inside the screen. */
export const MessageMenu: React.FC<{ at: DOMRect; onClose: () => void; onReply?: () => void; onCopy?: () => void; onBump?: () => void; onDelete?: () => void }> = ({ at, onClose, onReply, onCopy, onBump, onDelete }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector('button')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const items = [
    { label: 'Reply', icon: Reply, run: onReply },
    { label: 'Copy', icon: Copy, run: onCopy },
    { label: 'Bump', icon: ArrowBigUp, run: onBump },
    { label: 'Delete for everyone', icon: Trash2, run: onDelete },
  ];
  const left = Math.max(8, Math.min(at.right - WIDTH, window.innerWidth - WIDTH - 8));
  const top = at.bottom + HEIGHT > window.innerHeight ? Math.max(8, at.top - HEIGHT) : at.bottom + 4;
  return (
    <div className="fixed inset-0 z-[60]" onClick={onClose}>
      <div ref={ref} role="menu" aria-label="Message options" style={{ left, top, width: WIDTH }} className="fixed overflow-hidden rounded-xl border border-zinc-200 bg-white py-1 shadow-lg">
        {items.map(({ label, icon: Icon, run }) => run && (
          <button key={label} type="button" role="menuitem" onClick={run} className={`flex h-11 w-full cursor-pointer items-center gap-3 px-4 text-left text-[14px] hover:bg-zinc-100 focus:bg-zinc-100 focus:outline-none ${label.startsWith('Delete') ? 'text-red-700' : 'text-black'}`}>
            <Icon className="h-[18px] w-[18px]" aria-hidden="true" />{label}
          </button>
        ))}
      </div>
    </div>
  );
};
