import React, { useEffect, useRef } from 'react';
import { CalendarDays, Camera, ChartBarBig, CircleUserRound, FileText, Image, MapPin, Paperclip, Store, Zap, type LucideIcon } from 'lucide-react';

/** What opens a dialog of its own. */
export type Tool = 'catalog' | 'quick' | 'location' | 'contact' | 'poll' | 'event';
type Source = 'files' | 'pictures';

const TOOL = 'grid h-11 w-10 shrink-0 cursor-pointer place-items-center rounded-full text-zinc-600 hover:text-black';
const ITEMS: readonly { id: Tool | Source; label: string; icon: LucideIcon }[] = [
  { id: 'files', label: 'Document', icon: FileText },
  { id: 'pictures', label: 'Gallery', icon: Image },
  { id: 'catalog', label: 'Catalog', icon: Store },
  { id: 'quick', label: 'Quick reply', icon: Zap },
  { id: 'location', label: 'Location', icon: MapPin },
  { id: 'contact', label: 'Contact', icon: CircleUserRound },
  { id: 'poll', label: 'Poll', icon: ChartBarBig },
  { id: 'event', label: 'Event', icon: CalendarDays },
];

/** Under the message field on a phone, over its paperclip on a computer. */
const AttachSheet: React.FC<{ onChoose: (id: Tool | Source) => void; onClose: () => void }> = ({ onChoose, onClose }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div role="menu" aria-label="Attach" className="grid animate-[chatRise_180ms_ease-out] grid-cols-4 gap-x-2 gap-y-5 px-1 pb-3 pt-5 motion-reduce:animate-none sm:absolute sm:bottom-full sm:right-20 sm:z-20 sm:mb-2 sm:w-[400px] sm:rounded-3xl sm:border sm:border-zinc-200 sm:bg-white sm:px-4 sm:pb-5 sm:shadow-xl">
      {ITEMS.map(({ id, label, icon: Icon }) => (
        <button key={id} type="button" role="menuitem" onClick={() => onChoose(id)} className="group flex cursor-pointer flex-col items-center gap-2 text-[13px] text-zinc-700 hover:text-black">
          <span className="grid h-12 w-full max-w-[76px] place-items-center rounded-full border border-zinc-300 text-black transition-colors group-hover:border-black group-hover:bg-zinc-100 group-active:bg-zinc-200"><Icon className="h-[23px] w-[23px]" aria-hidden="true" /></span>
          {label}
        </button>
      ))}
    </div>
  );
};

interface Attaching {
  buttons: React.ReactNode;
  sheet: React.ReactNode;
}

/** The paperclip and the camera or pictures button for the message field, and the sheet the paperclip opens. */
export function useAttach(open: boolean, onOpen: (open: boolean) => void, onFiles: (files: File[]) => void, onTool: (tool: Tool) => void): Attaching {
  const any = useRef<HTMLInputElement>(null);
  const media = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const phone = window.matchMedia('(pointer: coarse)').matches;
  // They stay in the page: a field that is gone reports no file.
  const field = (label: string, ref: React.RefObject<HTMLInputElement | null>, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input ref={ref} type="file" multiple={!more.capture} aria-label={label} className="hidden" {...more} onChange={(e) => {
      onFiles([...(e.target.files ?? [])]);
      e.target.value = '';
    }} />
  );
  const choose = (id: Tool | Source) => {
    onOpen(false);
    if (id === 'files') any.current?.click();
    else if (id === 'pictures') media.current?.click();
    else onTool(id);
  };
  const Second = phone ? Camera : Image;
  return {
    buttons: (
      <span className="relative flex">
        {field('Choose files', any)}
        {field('Choose photos and videos', media, { accept: 'image/*,video/*' })}
        {phone && field('Camera', camera, { accept: 'image/*', capture: 'environment' })}
        <button
          type="button"
          onClick={() => {
            // The sheet takes the place of the keyboard.
            if (!open && phone) (document.activeElement as HTMLElement | null)?.blur();
            onOpen(!open);
          }}
          aria-label="Attach"
          title="Attach"
          aria-haspopup="menu"
          aria-expanded={open}
          className={`${TOOL} ${open ? '!text-black' : ''}`}
        >
          <Paperclip className="h-[22px] w-[22px]" aria-hidden="true" />
        </button>
        <button type="button" onClick={() => (phone ? camera : media).current?.click()} aria-label={phone ? 'Take a photo' : 'Add photos or videos'} title={phone ? 'Take a photo' : 'Add photos or videos'} className={TOOL}><Second className="h-[22px] w-[22px]" aria-hidden="true" /></button>
      </span>
    ),
    sheet: open && (
      <>
        <span className="fixed inset-0 z-10 max-sm:hidden" onClick={() => onOpen(false)} aria-hidden="true" />
        <AttachSheet onChoose={choose} onClose={() => onOpen(false)} />
      </>
    ),
  };
}
