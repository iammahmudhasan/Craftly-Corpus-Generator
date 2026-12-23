import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { fetchStarred } from '../chat.service';
import { closedText, inShort, listTime, markRow, toShown } from '../chat.model';
import type { ChatEntry } from '../chat.types';
import { useUnlocked } from '../chatKeys.controller';
import { peek } from '../crypto/keyring';

type Starred = Awaited<ReturnType<typeof fetchStarred>>;

/** The caller's starred messages, of one chat or of all. */
export const StarredMessages: React.FC<{ chats: ChatEntry[]; unitKey: string | null; onBack?: () => void; onGo: (key: string, id: string) => void }> = ({ chats, unitKey, onBack, onGo }) => {
  const [rows, setRows] = useState<Starred | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    fetchStarred(unitKey).then((r) => live && setRows(r), () => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [unitKey]);
  const edits = useMemo(() => (rows ?? []).flatMap((r) => (r.edit ? [r.edit] : [])), [rows]);
  const locked = useMemo(() => [...(rows ?? []), ...edits.map(markRow)], [rows, edits]);
  const unlocked = useUnlocked(locked);
  const shown = useMemo(() => toShown(rows ?? [], peek, edits), [rows, edits, unlocked]);
  return (
    <div className="flex min-h-0 flex-col">
      {onBack && <div className="px-3 pb-1"><button type="button" onClick={onBack} aria-label="Back" className="grid h-10 w-10 cursor-pointer place-items-center rounded-full text-black hover:bg-zinc-100"><ChevronLeft className="h-5 w-5" aria-hidden="true" /></button></div>}
      <ul className="min-h-0 overflow-y-auto overscroll-contain pb-4">
        {shown.map((m) => (
          <li key={m.id}>
            <button type="button" onClick={() => onGo(m.unit_key, m.id)} className="w-full cursor-pointer px-5 py-3 text-left hover:bg-zinc-50">
              <span className="flex justify-between gap-3 text-[13px]"><span className="truncate font-semibold text-black">{m.sender_name}{!unitKey && <span className="font-normal text-zinc-600"> in {chats.find((c) => c.key === m.unit_key)?.name ?? 'a chat'}</span>}</span><span className="shrink-0 text-zinc-600">{listTime(m.created_at)}</span></span>
              <span className="mt-0.5 line-clamp-3 text-[14px] text-zinc-800 [overflow-wrap:anywhere]">{m.state ? closedText(m.state) : inShort(m.body, m.files, m.extra)}</span>
            </button>
          </li>
        ))}
        {rows?.length === 0 && <li className="px-5 py-8 text-center text-[13px] text-zinc-600">Star a message from its menu, and you find it here.</li>}
        {!rows && <li className="px-5 py-6 text-center text-[13px] text-zinc-600">{failed ? 'Could not be loaded. Check your connection.' : 'Loading…'}</li>}
      </ul>
    </div>
  );
};
