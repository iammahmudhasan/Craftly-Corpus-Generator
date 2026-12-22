import React, { useEffect, useRef, useState } from 'react';
import { FileText, Image, Paperclip, Play, X } from 'lucide-react';
import { fileSize } from '../chat.model';
import { useChatFile } from '../files/fileStore';
import type { ReadyFile } from '../files/prepare';
import type { StagedFiles } from '../files/staged.controller';

const Tile: React.FC<{ file: ReadyFile; onRemove: () => void }> = ({ file: { note }, onRemove }) => {
  const { url } = useChatFile(note, false);
  const picture = note.kind === 'image' || note.kind === 'video';
  return (
    <li className={`relative h-20 shrink-0 overflow-hidden rounded-lg bg-white ${picture ? 'w-20' : 'flex w-52 items-center gap-2.5 px-3 pr-9'}`}>
      {note.kind === 'image' && url && <img src={url} alt={note.name} className="h-full w-full object-cover" />}
      {note.kind === 'video' && (
        <span className="grid h-full w-full place-items-center bg-zinc-900 bg-cover bg-center" style={note.tiny ? { backgroundImage: `url(data:image/jpeg;base64,${note.tiny})` } : undefined}><Play className="h-6 w-6 fill-white text-white" aria-label={note.name} /></span>
      )}
      {!picture && (
        <>
          <FileText className="h-6 w-6 shrink-0 text-zinc-500" aria-hidden="true" />
          <span className="min-w-0"><span className="block truncate text-[13px] font-medium text-black">{note.name}</span><span className="block text-[12px] text-zinc-600">{fileSize(note.size)}</span></span>
        </>
      )}
      <button type="button" onClick={onRemove} aria-label={`Remove ${note.name}`} className="absolute right-0 top-0 grid h-9 w-9 cursor-pointer place-items-center"><span className="grid h-6 w-6 place-items-center rounded-full bg-black/65 text-white"><X className="h-3.5 w-3.5" aria-hidden="true" /></span></button>
    </li>
  );
};

/** What the next message brings, above the message field. */
export const StagedStrip: React.FC<{ staged: StagedFiles }> = ({ staged }) => (
  <>
    {staged.error && <p role="alert" className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-700">{staged.error}</p>}
    {(staged.files.length > 0 || staged.busy) && (
      <ul className="mb-2 flex gap-2 overflow-x-auto" aria-label="Files to send">
        {staged.files.map((f) => <Tile key={f.note.id} file={f} onRemove={() => staged.remove(f.note.id)} />)}
        {staged.busy && <li className="h-20 w-20 shrink-0 animate-pulse rounded-lg bg-zinc-300 motion-reduce:animate-none" aria-label="Preparing" />}
      </ul>
    )}
  </>
);

export const AttachMenu: React.FC<{ onFiles: (files: File[]) => void }> = ({ onFiles }) => {
  const [open, setOpen] = useState(false);
  const media = useRef<HTMLInputElement>(null);
  const any = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) && setOpen(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', away);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', away);
    };
  }, [open]);
  const input = (ref: React.RefObject<HTMLInputElement | null>, label: string, accept?: string) => (
    <input ref={ref} type="file" multiple accept={accept} aria-label={label} className="hidden" onChange={(e) => {
      onFiles([...(e.target.files ?? [])]);
      e.target.value = '';
    }} />
  );
  const items = [
    { label: 'Photos and videos', icon: Image, color: 'text-violet-700', field: media },
    { label: 'File', icon: FileText, color: 'text-blue-700', field: any },
  ];
  return (
    <div ref={box} className="relative shrink-0">
      {input(media, 'Choose photos and videos', 'image/*,video/*')}
      {input(any, 'Choose files')}
      <button type="button" onClick={() => setOpen((o) => !o)} aria-label="Add photos or files" aria-haspopup="menu" aria-expanded={open} className="grid h-11 w-11 cursor-pointer place-items-center rounded-full text-zinc-700 hover:bg-white"><Paperclip className="h-5 w-5" aria-hidden="true" /></button>
      {open && (
        <div role="menu" className="absolute bottom-12 left-0 z-20 w-56 overflow-hidden rounded-xl border border-zinc-200 bg-white py-1 shadow-lg">
          {items.map(({ label, icon: Icon, color, field }) => (
            <button key={label} type="button" role="menuitem" onClick={() => {
              setOpen(false);
              field.current?.click();
            }} className="flex h-12 w-full cursor-pointer items-center gap-3 px-4 text-left text-[15px] text-black hover:bg-zinc-100"><Icon className={`h-5 w-5 ${color}`} aria-hidden="true" />{label}</button>
          ))}
        </div>
      )}
    </div>
  );
};
