import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { FIELD, SMALL_DARK } from '../../../components/formControls';
import { loadReplies, MAX_REPLIES, saveReplies } from '../quickReplies';
import { ChatDialog } from './chatUi';

export const QuickReplies: React.FC<{ userId: string; onClose: () => void; onPick: (text: string) => void }> = ({ userId, onClose, onPick }) => {
  const [replies, setReplies] = useState(() => loadReplies(userId));
  const [text, setText] = useState('');
  const change = (next: string[]) => {
    setReplies(next);
    saveReplies(userId, next);
  };
  const line = text.trim();
  return (
    <ChatDialog title="Quick replies" onClose={onClose}>
      <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {replies.map((r) => (
          <li key={r} className="flex items-center pr-3 hover:bg-zinc-50">
            <button type="button" onClick={() => onPick(r)} className="min-h-12 min-w-0 flex-1 cursor-pointer whitespace-pre-wrap break-words py-3 pl-5 pr-2 text-left text-[15px] leading-snug text-black">{r}</button>
            <button type="button" onClick={() => change(replies.filter((x) => x !== r))} aria-label={`Delete: ${r}`} className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full text-zinc-500 hover:bg-zinc-100 hover:text-black"><Trash2 className="h-[18px] w-[18px]" aria-hidden="true" /></button>
          </li>
        ))}
        {!replies.length && <li className="px-5 py-6 text-center text-[13px] text-zinc-600">Write a text you send often. A tap puts it into your message.</li>}
      </ul>
      <form
        className="shrink-0 space-y-3 border-t border-zinc-100 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!line) return;
          change([...replies.filter((r) => r !== line), line]);
          setText('');
        }}
      >
        <div className="flex gap-2">
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder="New quick reply" aria-label="New quick reply" className={`${FIELD} h-11`} />
          <button type="submit" disabled={!line || replies.length >= MAX_REPLIES} className={`${SMALL_DARK} !h-11 shrink-0`}>Add</button>
        </div>
        <p className="text-[12.5px] text-zinc-600">Saved on this device only.</p>
      </form>
    </ChatDialog>
  );
};
