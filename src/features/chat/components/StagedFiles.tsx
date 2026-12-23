import React, { useRef, useState } from 'react';
import { Camera, ChartBarBig, FileText, Image, Paperclip, Play, X } from 'lucide-react';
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
        <span className="grid h-full w-full place-items-center bg-zinc-900 bg-cover bg-center" style={note.tiny ? { backgroundImage: `url(data:image/jpeg;base64,${note.tiny})` } : undefined}><Play className="h-6 w-6 fill-snow text-snow" aria-label={note.name} /></span>
      )}
      {!picture && (
        <>
          <FileText className="h-6 w-6 shrink-0 text-zinc-500" aria-hidden="true" />
          <span className="min-w-0"><span className="block truncate text-[13px] font-medium text-black">{note.name}</span><span className="block text-[12px] text-zinc-600">{fileSize(note.size)}</span></span>
        </>
      )}
      <button type="button" onClick={onRemove} aria-label={`Remove ${note.name}`} className="absolute right-0 top-0 grid h-9 w-9 cursor-pointer place-items-center"><span className="grid h-6 w-6 place-items-center rounded-full bg-shade/65 text-snow"><X className="h-3.5 w-3.5" aria-hidden="true" /></span></button>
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

const TOOL = 'grid h-11 w-10 shrink-0 cursor-pointer place-items-center rounded-full text-zinc-600 hover:text-black';

/** In the message field at the right: a paperclip, and the camera of a phone or the pictures of a computer. */
export const AttachButtons: React.FC<{ onFiles: (files: File[]) => void; onPoll: () => void }> = ({ onFiles, onPoll }) => {
  const any = useRef<HTMLInputElement>(null);
  const media = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const phone = window.matchMedia('(pointer: coarse)').matches;
  const field = (label: string, ref: React.RefObject<HTMLInputElement | null>, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input ref={ref} type="file" multiple={!more.capture} aria-label={label} className="hidden" {...more} onChange={(e) => {
      onFiles([...(e.target.files ?? [])]);
      e.target.value = '';
    }} />
  );
  const choose = (ref: React.RefObject<HTMLInputElement | null>) => {
    setOpen(false);
    ref.current?.click();
  };
  const files = { label: 'Add files', icon: FileText, ref: any };
  const pictures = { label: 'Add photos or videos', icon: Image, ref: media };
  return (
    <span className="relative flex">
      {field('Choose files', any)}
      {field('Choose photos and videos', media, { accept: 'image/*,video/*' })}
      {phone && field('Camera', camera, { accept: 'image/*', capture: 'environment' })}
      {phone ? (
        <>
          <button type="button" onClick={() => setOpen(!open)} aria-label="Attach" aria-haspopup="menu" aria-expanded={open} className={TOOL}><Paperclip className="h-[22px] w-[22px]" aria-hidden="true" /></button>
          <button type="button" onClick={() => choose(camera)} aria-label="Take a photo" className={TOOL}><Camera className="h-[22px] w-[22px]" aria-hidden="true" /></button>
        </>
      ) : (
        <>
          <button type="button" onClick={() => choose(any)} aria-label={files.label} title={files.label} className={TOOL}><Paperclip className="h-[21px] w-[21px]" aria-hidden="true" /></button>
          <button type="button" onClick={() => choose(media)} aria-label={pictures.label} title={pictures.label} className={TOOL}><Image className="h-[21px] w-[21px]" aria-hidden="true" /></button>
          <button type="button" onClick={onPoll} aria-label="New poll" title="New poll" className={`${TOOL} max-sm:hidden`}><ChartBarBig className="h-[21px] w-[21px]" aria-hidden="true" /></button>
        </>
      )}
      {open && (
        <>
          <span className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <span role="menu" aria-label="Attach" className="absolute bottom-[52px] right-0 z-20 w-60 animate-[chatRise_160ms_ease-out] overflow-hidden rounded-2xl border border-zinc-200 bg-white py-1.5 shadow-lg motion-reduce:animate-none">
            {[pictures, files].map(({ label, icon: Icon, ref }) => (
              <button key={label} type="button" role="menuitem" onClick={() => choose(ref)} className="flex h-12 w-full cursor-pointer items-center gap-3.5 px-4 text-left text-[15px] text-black hover:bg-zinc-100"><Icon className="h-5 w-5 text-zinc-600" aria-hidden="true" />{label.replace('Add p', 'P').replace('Add f', 'F')}</button>
            ))}
            <button type="button" role="menuitem" onClick={() => { setOpen(false); onPoll(); }} className="flex h-12 w-full cursor-pointer items-center gap-3.5 px-4 text-left text-[15px] text-black hover:bg-zinc-100"><ChartBarBig className="h-5 w-5 text-zinc-600" aria-hidden="true" />Poll</button>
          </span>
        </>
      )}
    </span>
  );
};
