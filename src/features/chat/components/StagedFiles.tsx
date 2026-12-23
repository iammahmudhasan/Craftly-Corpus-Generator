import React, { useRef } from 'react';
import { Camera, FileText, Image, Paperclip, Play, X } from 'lucide-react';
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

const TOOL = 'grid h-10 w-10 cursor-pointer place-items-center rounded-lg text-zinc-700 hover:bg-zinc-200 hover:text-black';

/** Files, photos and, on a phone, the camera: one tap each. */
export const AttachButtons: React.FC<{ onFiles: (files: File[]) => void }> = ({ onFiles }) => {
  const any = useRef<HTMLInputElement>(null);
  const media = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const tools = [
    { label: 'Add files', field: 'Choose files', icon: Paperclip, ref: any },
    { label: 'Add photos or videos', field: 'Choose photos and videos', icon: Image, ref: media, accept: 'image/*,video/*' },
    ...(navigator.maxTouchPoints > 0 ? [{ label: 'Take a photo', field: 'Camera', icon: Camera, ref: camera, accept: 'image/*', capture: 'environment' as const }] : []),
  ];
  return (
    <>
      {tools.map(({ label, field, icon: Icon, ref, ...input }) => (
        <React.Fragment key={label}>
          <input ref={ref} type="file" multiple={!('capture' in input)} aria-label={field} className="hidden" {...input} onChange={(e) => {
            onFiles([...(e.target.files ?? [])]);
            e.target.value = '';
          }} />
          <button type="button" onClick={() => ref.current?.click()} aria-label={label} title={label} className={TOOL}><Icon className="h-5 w-5" aria-hidden="true" /></button>
        </React.Fragment>
      ))}
    </>
  );
};
