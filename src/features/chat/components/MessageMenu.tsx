import React, { useState } from 'react';
import { ArrowBigUp, Copy, EyeOff, Forward, Info, Pencil, Pin, PinOff, Plus, Reply, Star, StarOff, Trash2 } from 'lucide-react';
import { EMOJI, QUICK } from '../emoji';
import { PopMenu, type MenuItem } from './PopMenu';

export interface MessageActions {
  onReact?: (emoji: string) => void;
  onReply?: () => void;
  onEdit?: () => void;
  onCopy?: () => void;
  onForward?: () => void;
  onPin?: () => void;
  pinned?: boolean;
  onStar?: () => void;
  starred?: boolean;
  onInfo?: () => void;
  onBump?: () => void;
  onHide?: () => void;
  onDelete?: () => void;
  /** The emoji this person has given. */
  mine?: string | null;
}

/** Reactions, and what can be done with a message, next to it. */
export const MessageMenu: React.FC<MessageActions & { at: DOMRect; onClose: () => void }> = ({ at, onClose, mine, pinned, starred, ...on }) => {
  const [all, setAll] = useState(false);
  const items: MenuItem[] = [
    { label: 'Reply', icon: Reply, run: on.onReply },
    { label: 'Edit', icon: Pencil, run: on.onEdit },
    { label: 'Copy', icon: Copy, run: on.onCopy },
    { label: 'Forward', icon: Forward, run: on.onForward },
    { label: pinned ? 'Unpin' : 'Pin', icon: pinned ? PinOff : Pin, run: on.onPin },
    { label: starred ? 'Remove star' : 'Star', icon: starred ? StarOff : Star, run: on.onStar },
    { label: 'Info', icon: Info, run: on.onInfo },
    { label: 'Bump', icon: ArrowBigUp, run: on.onBump },
    { label: 'Delete for me', icon: EyeOff, run: on.onHide },
    { label: 'Delete for everyone', icon: Trash2, run: on.onDelete, danger: true },
  ];
  const button = (e: string) => (
    <button key={e} type="button" aria-label={`React ${e}`} aria-pressed={mine === e} onClick={() => on.onReact?.(e)} className={`grid h-9 w-full cursor-pointer place-items-center rounded-lg text-[21px] leading-none hover:bg-zinc-100 ${mine === e ? 'bg-zinc-200' : ''}`}>{e}</button>
  );
  return (
    <PopMenu
      at={at}
      label="Message options"
      onClose={onClose}
      items={all ? [] : items}
      top={on.onReact && (
        <div role="group" aria-label="React" onClick={(e) => all && e.target === e.currentTarget && e.stopPropagation()} className={`grid p-1.5 ${all ? 'max-h-72 grid-cols-6 overflow-y-auto overscroll-contain' : 'grid-cols-7 border-b border-zinc-100'}`}>
          {(all ? EMOJI.flatMap((g) => g.list) : QUICK).map(button)}
          {!all && <button type="button" aria-label="More emoji" onClick={(e) => { e.stopPropagation(); setAll(true); }} className="grid h-9 w-full cursor-pointer place-items-center rounded-lg text-zinc-600 hover:bg-zinc-100"><Plus className="h-5 w-5" aria-hidden="true" /></button>}
        </div>
      )}
    />
  );
};
