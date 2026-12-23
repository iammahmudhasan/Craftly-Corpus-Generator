import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, FileText, Link2, Play } from 'lucide-react';
import { CHAT_PAGE, fetchUnitChatMessages } from '../chat.service';
import { fileSize, listTime, textParts, toShown } from '../chat.model';
import { useUnlocked } from '../chatKeys.controller';
import { peek } from '../crypto/keyring';
import type { FileNote } from '../crypto/files';
import { saveFile, useChatFile } from '../files/fileStore';
import type { UnitChatMessage } from '../../../lib/workspaceChat';
import { MediaViewer } from './MediaViewer';

const TABS = ['Media', 'Files', 'Links'] as const;

const Thumb: React.FC<{ note: FileNote; onOpen: () => void }> = ({ note, onOpen }) => {
  const { url } = useChatFile(note, note.kind === 'image');
  return (
    <button type="button" onClick={onOpen} aria-label={note.kind === 'video' ? 'Open the video' : 'Open the photo'} className="relative aspect-square cursor-pointer overflow-hidden bg-zinc-200 bg-cover bg-center" style={note.tiny ? { backgroundImage: `url(data:image/jpeg;base64,${note.tiny})` } : undefined}>
      {note.kind === 'image' && url && <img src={url} alt="" className="h-full w-full object-cover" />}
      {note.kind === 'video' && <Play className="absolute inset-0 m-auto h-7 w-7 fill-snow text-snow" aria-hidden="true" />}
    </button>
  );
};

/** Photos, files and links of a chat. The device collects them itself: the server does not know what is in a message. */
export const SharedFiles: React.FC<{ chatKey: string; onBack: () => void }> = ({ chatKey, onBack }) => {
  const [rows, setRows] = useState<UnitChatMessage[]>([]);
  const [more, setMore] = useState<'loading' | 'yes' | 'no'>('loading');
  const [tab, setTab] = useState<(typeof TABS)[number]>('Media');
  const [open, setOpen] = useState<string | null>(null);
  const first = useRef<string | undefined>(undefined);
  const load = useCallback(async () => {
    setMore('loading');
    const next = await fetchUnitChatMessages(chatKey, first.current).catch(() => null);
    first.current = next?.[0]?.created_at ?? first.current;
    setRows((all) => [...(next ?? []).filter((r) => !all.some((a) => a.id === r.id)), ...all]);
    setMore(next && next.length < CHAT_PAGE ? 'no' : 'yes');
  }, [chatKey]);
  useEffect(() => void load(), [load]);
  const unlocked = useUnlocked(rows);
  const messages = useMemo(() => toShown(rows, peek).filter((m) => !m.is_event && !m.deleted_at).reverse(), [rows, unlocked]);
  const files = messages.flatMap((m) => (m.files ?? []).map((note) => ({ note, by: m.sender_name, at: m.created_at })));
  const media = files.filter((f) => f.note.kind === 'image' || f.note.kind === 'video');
  const docs = files.filter((f) => f.note.kind === 'file');
  const links = messages.flatMap((m) => textParts(m.body).flatMap((p) => (p.href ? [{ href: p.href, by: m.sender_name, at: m.created_at }] : [])));
  const count = { Media: media.length, Files: docs.length, Links: links.length }[tab];
  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 px-3 pb-3">
        <button type="button" onClick={onBack} aria-label="Back" className="grid h-10 w-10 cursor-pointer place-items-center rounded-full text-black hover:bg-zinc-100"><ChevronLeft className="h-5 w-5" aria-hidden="true" /></button>
        {TABS.map((t) => <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)} className={`h-9 cursor-pointer rounded-full px-4 text-[13px] font-medium ${tab === t ? 'bg-ink text-white' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}>{t}</button>)}
      </div>
      <div className="h-[60dvh] min-h-0 overflow-y-auto overscroll-contain pb-4 sm:h-[460px]">
        {tab === 'Media' && <div className="grid grid-cols-3 gap-0.5">{media.map((f) => <Thumb key={f.note.id} note={f.note} onOpen={() => setOpen(f.note.id)} />)}</div>}
        {tab === 'Files' && docs.map((f) => (
          <button key={f.note.id} type="button" onClick={() => void saveFile(f.note)} className="flex w-full cursor-pointer items-center gap-3 px-5 py-2.5 text-left hover:bg-zinc-50">
            <FileText className="h-6 w-6 shrink-0 text-zinc-600" aria-hidden="true" />
            <span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-medium text-black">{f.note.name}</span><span className="block truncate text-[12.5px] text-zinc-600">{fileSize(f.note.size)}, {f.by}, {listTime(f.at)}</span></span>
          </button>
        ))}
        {tab === 'Links' && links.map((l, i) => (
          <a key={i} href={l.href} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 px-5 py-2.5 hover:bg-zinc-50">
            <Link2 className="h-5 w-5 shrink-0 text-zinc-600" aria-hidden="true" />
            <span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-medium text-black">{l.href}</span><span className="block truncate text-[12.5px] text-zinc-600">{l.by}, {listTime(l.at)}</span></span>
          </a>
        ))}
        {count === 0 && more !== 'loading' && <p className="px-5 py-8 text-center text-[13px] text-zinc-600">Nothing here yet.</p>}
        {more === 'loading' && <p className="px-5 py-4 text-center text-[13px] text-zinc-600">Loading…</p>}
        {more === 'yes' && <button type="button" onClick={() => void load()} className="mx-auto mt-4 block h-9 cursor-pointer rounded-full border border-zinc-300 px-4 text-[13px] font-medium text-black hover:border-black">Look further back</button>}
      </div>
      {open && <MediaViewer items={media} openId={open} onClose={() => setOpen(null)} />}
    </div>
  );
};
