import React, { useEffect, useRef, useState } from 'react';
import { SendHorizontal } from 'lucide-react';
import { timeText } from '../meetings.model';
import { say } from '../room/controls';
import { show, type RoomNow } from '../room/roomStore';
import { self } from '../room/session';

const LINK = /(https?:\/\/[^\s<>"]+)/g;
const Text: React.FC<{ text: string }> = ({ text }) => (
  <>{text.split(LINK).map((part, i) => (i % 2 ? <a key={i} href={part} target="_blank" rel="noreferrer noopener" className="break-all underline underline-offset-2">{part}</a> : part))}</>
);

/** The chat of a meeting. It is locked like everything else, and gone when the meeting ends. */
export const ChatPanel: React.FC<{ room: RoomNow }> = ({ room }) => {
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const me = self()?.user_id;
  const names = useRef(new Map<string, string>());
  room.people.forEach((p) => names.current.set(p.user_id, p.name));
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
    if (room.unread) show({ unread: 0 });
  }, [room.lines.length, room.unread]);
  const send = () => {
    const line = text.trim().slice(0, 2000);
    if (!line) return;
    setText('');
    void say(line);
  };
  return (
    <>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-3">
        <p className="rounded-xl bg-zinc-800 px-3 py-2.5 text-[12.5px] leading-relaxed text-zinc-300">Only people who are in the meeting can read this. It is deleted when the meeting ends, and people who come later do not see what was written before.</p>
        {room.lines.map((l) => (
          <div key={l.id}>
            <p className="text-[12.5px] text-zinc-400"><span className="font-semibold text-white">{l.from === me ? 'You' : (names.current.get(l.from) ?? 'Somebody')}</span> {timeText(l.at)}</p>
            <p className="mt-0.5 whitespace-pre-wrap break-words text-[14.5px] leading-snug"><Text text={l.text} /></p>
            {l.failed && <p className="text-[12.5px] text-red-400">Not sent</p>}
          </div>
        ))}
        <div ref={end} />
      </div>
      <form
        className="flex shrink-0 items-end gap-2 border-t border-zinc-700 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <textarea value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} rows={1} maxLength={2000} placeholder="Message everyone" aria-label="Message everyone" className="max-h-28 min-h-11 flex-1 resize-none rounded-2xl bg-zinc-800 px-4 py-2.5 text-base text-white placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-white sm:text-[14.5px]" style={{ fieldSizing: 'content' } as React.CSSProperties} />
        <button type="submit" disabled={!text.trim()} aria-label="Send" className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full bg-white text-black hover:bg-zinc-200 disabled:cursor-default disabled:opacity-40"><SendHorizontal className="h-5 w-5" aria-hidden="true" /></button>
      </form>
    </>
  );
};
