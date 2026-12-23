import React, { useRef, useState } from 'react';
import { Camera, Pencil } from 'lucide-react';
import { FIELD, SMALL_DARK } from '../../../components/formControls';
import { saveAbout, squarePhoto, useGroupText } from '../about.controller';
import { chatIdOf, textParts } from '../chat.model';
import { renameChatGroup } from '../chat.service';
import type { ChatEntry } from '../chat.types';
import { ChatAvatar } from './chatUi';

const PENCIL = 'grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full text-zinc-600 hover:bg-zinc-100 hover:text-black';

/** Picture, name and description. The picture and the description are locked like messages. */
export const GroupHead: React.FC<{ chat: ChatEntry; people: number; mayEdit: boolean; busy: boolean; run: (work: () => Promise<unknown>, after?: () => void) => Promise<void> }> = ({ chat, people, mayEdit, busy, run }) => {
  const group = chat.kind === 'group';
  const [naming, setNaming] = useState<string | null>(null);
  const [telling, setTelling] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const about = useGroupText(chat.key, group);
  return (
    <div className="flex flex-col items-center gap-1 px-5 pb-5 pt-2 text-center">
      <span className="relative">
        <ChatAvatar chat={chat} large />
        {mayEdit && (
          <>
            <input ref={picker} type="file" accept="image/*" aria-label="Choose a group picture" className="hidden" onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void run(async () => saveAbout(chat.key, 'photo', await squarePhoto(file)), () => undefined);
            }} />
            <button type="button" disabled={busy} onClick={() => picker.current?.click()} aria-label="Change the group picture" className="absolute -bottom-1 -right-2 grid h-9 w-9 cursor-pointer place-items-center rounded-full border-2 border-white bg-ink text-white hover:bg-zinc-800 disabled:opacity-60"><Camera className="h-4 w-4" aria-hidden="true" /></button>
          </>
        )}
      </span>
      {mayEdit && chat.photo && <button type="button" disabled={busy} onClick={() => void run(() => saveAbout(chat.key, 'photo', null), () => undefined)} className="mt-2 h-8 cursor-pointer text-[13px] font-medium text-zinc-700 underline underline-offset-2">Remove the picture</button>}
      {naming === null ? (
        <h3 className="mt-3 flex items-center gap-1 text-[19px] font-bold text-black">
          {chat.name}
          {mayEdit && <button type="button" onClick={() => setNaming(chat.name)} aria-label="Change the name" className={PENCIL}><Pencil className="h-4 w-4" /></button>}
        </h3>
      ) : (
        <form className="mt-3 flex w-full gap-2" onSubmit={(e) => { e.preventDefault(); void run(() => renameChatGroup(chatIdOf(chat.key), naming), () => setNaming(null)); }}>
          <input autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} maxLength={60} aria-label="Group name" className={`${FIELD} h-10`} />
          <button type="submit" disabled={busy || !naming.trim()} className={SMALL_DARK}>Save</button>
        </form>
      )}
      <p className="text-[13px] leading-relaxed text-zinc-600">{group ? `Group, ${people} people` : chat.title}</p>
      {group && (telling === null ? (
        (about.text || mayEdit) && (
          <div className="mt-2 flex w-full items-start gap-1 text-left">
            <p className="min-w-0 flex-1 whitespace-pre-wrap py-1.5 text-[14px] leading-relaxed text-zinc-800 [overflow-wrap:anywhere]">
              {about.text ? textParts(about.text).map((p, i) => (p.href ? <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{p.text}</a> : p.text)) : <span className="text-zinc-600">{about.text === null ? 'Opening the description…' : 'No description yet'}</span>}
            </p>
            {mayEdit && <button type="button" onClick={() => setTelling(about.text ?? '')} aria-label="Change the description" className={PENCIL}><Pencil className="h-4 w-4" /></button>}
          </div>
        )
      ) : (
        <form className="mt-2 w-full space-y-2 text-right" onSubmit={(e) => { e.preventDefault(); void run(() => saveAbout(chat.key, 'text', telling.trim() || null), () => { setTelling(null); about.reload(); }); }}>
          <textarea autoFocus rows={4} value={telling} onChange={(e) => setTelling(e.target.value)} maxLength={1000} aria-label="Group description" placeholder="What is this group for?" className={`${FIELD} block py-3`} />
          <button type="submit" disabled={busy} className={SMALL_DARK}>Save</button>
        </form>
      ))}
    </div>
  );
};
