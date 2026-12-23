import React, { useEffect, useRef, useState } from 'react';
import { Download, FileText, LoaderCircle, Play, RotateCw, X } from 'lucide-react';
import { fileSize, seconds } from '../chat.model';
import type { FileNote } from '../crypto/files';
import { loadFile, saveFile, useChatFile } from '../files/fileStore';
import { VoicePlayer, type VoiceFrom } from './VoicePlayer';

/** True from the moment the place is nearly on the screen. */
function useNear(): [React.RefObject<HTMLDivElement | null>, boolean] {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!ref.current || near) return;
    const watch = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: '800px' });
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, [near]);
  return [ref, near];
}

export const Ring: React.FC<{ part: number }> = ({ part }) => (
  <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90" aria-hidden="true">
    <circle cx="18" cy="18" r="16" fill="none" stroke="currentColor" strokeWidth="2.5" opacity="0.25" />
    <circle cx="18" cy="18" r="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeDasharray={`${Math.max(3, part * 100.5)} 101`} />
  </svg>
);

const Stop: React.FC<{ progress: number; onStop?: () => void }> = ({ progress, onStop }) => (
  <button type="button" onClick={onStop} aria-label={`Stop sending, ${Math.round(progress * 100)}% sent`} className="absolute left-1/2 top-1/2 grid h-12 w-12 -translate-x-1/2 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-black/60 text-white"><Ring part={progress} /><X className="h-5 w-5" aria-hidden="true" /></button>
);

const MediaTile: React.FC<{ note: FileNote; style?: React.CSSProperties; className: string; more?: number; onOpen?: () => void }> = ({ note, style, className, more, onOpen }) => {
  const [ref, near] = useNear();
  const file = useChatFile(note, near && note.kind === 'image');
  return (
    <div ref={ref} style={style} className={`relative overflow-hidden bg-zinc-200 ${className}`}>
      {note.tiny && !(note.kind === 'image' && file.url) && <img src={`data:image/jpeg;base64,${note.tiny}`} alt="" className="absolute inset-0 h-full w-full scale-110 object-cover blur-md" />}
      {note.kind === 'image' && file.url && <img src={file.url} alt={note.name} className="absolute inset-0 h-full w-full object-cover" />}
      <button type="button" onClick={() => (file.error ? void loadFile(note) : onOpen?.())} disabled={!onOpen} aria-label={`${file.error ? 'Load again' : 'Open'} ${note.name}`} className="absolute inset-0 grid cursor-pointer place-items-center focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black disabled:cursor-default">
        {file.error ? (
          <span className="grid h-11 w-11 place-items-center rounded-full bg-black/60 text-white" title={file.error}><RotateCw className="h-5 w-5" aria-hidden="true" /></span>
        ) : more ? (
          <span className="grid h-full w-full place-items-center bg-black/50 text-[22px] font-semibold text-white">+{more}</span>
        ) : note.kind === 'video' ? (
          <>
            <span className="grid h-12 w-12 place-items-center rounded-full bg-black/60 text-white"><Play className="ml-0.5 h-5 w-5 fill-white" aria-hidden="true" /></span>
            <span className="absolute bottom-1.5 left-2 rounded bg-black/55 px-1.5 text-[11.5px] tabular-nums text-white">{note.seconds ? seconds(note.seconds) : fileSize(note.size)}</span>
          </>
        ) : null}
      </button>
    </div>
  );
};

const FileRow: React.FC<{ note: FileNote; own: boolean; progress: number | null; onStop?: () => void }> = ({ note, own, progress, onStop }) => {
  const file = useChatFile(note, false);
  const moving = progress ?? file.progress;
  const kind = /\.([A-Za-z0-9]{1,5})$/.exec(note.name)?.[1].toUpperCase();
  return (
    <button type="button" onClick={() => (progress !== null ? onStop?.() : void saveFile(note))} aria-label={progress !== null ? `Stop sending ${note.name}` : `Download ${note.name}`} className={`flex w-64 max-w-full cursor-pointer items-center gap-3 rounded-md px-2.5 py-2.5 text-left ${own ? 'bg-zinc-800' : 'bg-zinc-100'}`}>
      <FileText className={`h-8 w-8 shrink-0 ${own ? 'text-zinc-300' : 'text-zinc-600'}`} strokeWidth={1.5} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-[14px] leading-snug [overflow-wrap:anywhere]">{note.name}</span>
        <span className={`block text-[12px] ${file.error ? (own ? 'text-red-300' : 'text-red-700') : own ? 'text-zinc-300' : 'text-zinc-600'}`}>{file.error ?? [kind, fileSize(note.size)].filter(Boolean).join(' · ')}</span>
      </span>
      <span className="relative grid h-9 w-9 shrink-0 place-items-center">
        {moving === null ? <Download className="h-5 w-5" aria-hidden="true" /> : moving === 0 ? <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" /> : <><Ring part={moving} />{progress !== null && <X className="h-4 w-4" aria-hidden="true" />}</>}
      </span>
    </button>
  );
};

/** What came with a message: pictures and videos together, then voice, then files. */
export const Attachments: React.FC<{ files: FileNote[]; own: boolean; from: VoiceFrom; progress: number | null; caption: boolean; onStop?: () => void; onOpenMedia: (id: string) => void }> = ({ files, own, from, progress, caption, onStop, onOpenMedia }) => {
  const media = files.filter((f) => f.kind === 'image' || f.kind === 'video');
  const others = files.filter((f) => f.kind === 'file');
  const voice = files.filter((f) => f.kind === 'voice');
  const [one] = media;
  const ratio = one?.w && one.h ? Math.min(1.8, Math.max(0.7, one.w / one.h)) : 1.3;
  const open = (note: FileNote) => (progress === null ? () => onOpenMedia(note.id) : undefined);
  return (
    <div className={`-mx-1.5 -mt-0.5 space-y-1 ${caption ? 'mb-1.5' : 'mb-1'}`}>
      {media.length === 1 && (
        <div className="relative"><MediaTile note={one} style={{ aspectRatio: ratio, width: `min(${Math.round(Math.min(330, 340 * ratio))}px, 66vw)` }} className="rounded-xl" onOpen={open(one)} />{progress !== null && <Stop progress={progress} onStop={onStop} />}</div>
      )}
      {media.length > 1 && (
        <div className="relative grid w-[min(330px,66vw)] grid-cols-2 gap-1">
          {media.slice(0, 4).map((note, i) => (
            <MediaTile key={note.id} note={note} className={`rounded-xl ${media.length === 3 && i === 0 ? 'col-span-2 aspect-[2/1]' : 'aspect-square'}`} more={i === 3 && media.length > 4 ? media.length - 3 : undefined} onOpen={open(note)} />
          ))}
          {progress !== null && <Stop progress={progress} onStop={onStop} />}
        </div>
      )}
      {voice.map((note) => <VoicePlayer key={note.id} note={note} own={own} sending={progress !== null} from={from} />)}
      {others.map((note) => <FileRow key={note.id} note={note} own={own} progress={progress} onStop={onStop} />)}
    </div>
  );
};
