import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react';
import { usePictureZoom, WHOLE, type View } from '../../../lib/pictureZoom';
import { clock, dayLabel } from '../chat.model';
import type { FileNote } from '../crypto/files';
import { saveFile, useChatFile } from '../files/fileStore';
import { Ring } from './Attachments';

interface Item {
  note: FileNote;
  by: string;
  at: string;
}

const Stage: React.FC<{ note: FileNote; view: { current: View } }> = ({ note, view }) => {
  const { url, progress, error } = useChatFile(note, true);
  const [broken, setBroken] = useState(false);
  const picture = useRef<HTMLImageElement>(null);
  usePictureZoom(picture, view, Boolean(url) && note.kind !== 'video');
  const fit = 'max-h-full max-w-full object-contain';
  if (error || broken) return <p role="alert" className="px-8 text-center text-[15px] text-white">{error ?? 'This browser cannot play this video. Download it to watch it.'}</p>;
  if (url) return note.kind === 'video' ? <video key={url} src={url} controls autoPlay playsInline onError={() => setBroken(true)} className={fit} /> : <img ref={picture} src={url} alt={note.name} draggable={false} className={`${fit} select-none will-change-transform`} />;
  return (
    <>
      {note.tiny && <img src={`data:image/jpeg;base64,${note.tiny}`} alt="" className="h-full w-full object-contain opacity-60 blur-xl" />}
      <span className="absolute grid h-14 w-14 place-items-center rounded-full bg-shade/60 text-[12px] tabular-nums text-snow" role="status"><Ring part={progress ?? 0} />{Math.round((progress ?? 0) * 100)}%</span>
    </>
  );
};

const ROUND = 'grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full text-white hover:bg-white/15';

/** Photos and videos of the chat over the whole screen; arrows or a swipe go to the next one, two fingers or a double tap enlarge a photo. */
export const MediaViewer: React.FC<{ items: Item[]; openId: string; onClose: () => void }> = ({ items, openId, onClose }) => {
  const [id, setId] = useState(openId);
  const at = items.findIndex((i) => i.note.id === id);
  const item = items[at];
  const start = useRef<number | null>(null);
  const view = useRef<View>(WHOLE);
  const root = useRef<HTMLDivElement>(null);
  const go = useCallback((by: number) => items[at + by] && setId(items[at + by].note.id), [items, at]);
  useEffect(() => root.current?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key === 'ArrowRight') go(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, onClose]);
  // Deleted by its writer while it was open.
  useEffect(() => {
    if (!item) onClose();
  }, [item, onClose]);
  if (!item) return null;
  return (
    <div ref={root} tabIndex={-1} role="dialog" aria-modal="true" aria-label={item.note.name} className="theme-fixed fixed inset-0 z-[70] flex flex-col bg-black pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] focus:outline-none">
      <header className="flex h-16 shrink-0 items-center gap-2 px-2 sm:px-4">
        <button type="button" onClick={onClose} aria-label="Close" className={ROUND}><X className="h-6 w-6" /></button>
        <p className="min-w-0 flex-1 text-white"><span className="block truncate text-[15px] font-semibold">{item.by}</span><span className="block text-[12.5px] text-zinc-300">{dayLabel(item.at)}, {clock(item.at)}</span></p>
        <button type="button" onClick={() => void saveFile(item.note)} aria-label="Download" className={ROUND}><Download className="h-5 w-5" /></button>
      </header>
      <div
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden"
        onTouchStart={(e) => (start.current = e.touches.length === 1 && view.current.scale === 1 ? e.touches[0].clientX : null)}
        onTouchEnd={(e) => {
          const moved = start.current === null ? 0 : e.changedTouches[0].clientX - start.current;
          if (Math.abs(moved) > 60 && view.current.scale === 1) go(moved < 0 ? 1 : -1);
        }}
      >
        <Stage key={item.note.id} note={item.note} view={view} />
        {at > 0 && <button type="button" onClick={() => go(-1)} aria-label="Previous" className={`${ROUND} absolute left-3 bg-shade/50 max-sm:hidden`}><ChevronLeft className="h-6 w-6" /></button>}
        {at < items.length - 1 && <button type="button" onClick={() => go(1)} aria-label="Next" className={`${ROUND} absolute right-3 bg-shade/50 max-sm:hidden`}><ChevronRight className="h-6 w-6" /></button>}
      </div>
    </div>
  );
};
