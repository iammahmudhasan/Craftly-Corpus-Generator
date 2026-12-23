import React, { useState } from 'react';
import { X } from 'lucide-react';
import { FIELD, PRIMARY } from '../../../components/formControls';
import { MAX_OPTION_LETTERS, MAX_OPTIONS, type Poll } from '../crypto/extra';
import { ChatDialog } from './chatUi';

export const PollDialog: React.FC<{ onClose: () => void; onSend: (question: string, poll: Poll) => void }> = ({ onClose, onSend }) => {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [many, setMany] = useState(false);
  const filled = [...new Set(options.map((o) => o.trim()).filter(Boolean))];
  // An empty line is always waiting at the end.
  const change = (i: number, text: string) => setOptions((all) => {
    const next = all.map((o, j) => (j === i ? text : o));
    return next[next.length - 1] && next.length < MAX_OPTIONS ? [...next, ''] : next;
  });
  return (
    <ChatDialog title="New poll" onClose={onClose}>
      <form className="flex min-h-0 flex-col" onSubmit={(e) => { e.preventDefault(); if (question.trim() && filled.length > 1) onSend(question.trim(), { options: filled, many }); }}>
        <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-5 pb-4 pt-1">
          <label className="block space-y-2 text-[13px] font-medium text-black"><span>Question</span><input autoFocus value={question} maxLength={300} onChange={(e) => setQuestion(e.target.value)} placeholder="When do we meet?" className={`${FIELD} h-12`} /></label>
          <fieldset className="space-y-2">
            <legend className="mb-2 text-[13px] font-medium text-black">Answers</legend>
            {options.map((o, i) => (
              <div key={i} className="relative">
                <input value={o} maxLength={MAX_OPTION_LETTERS} onChange={(e) => change(i, e.target.value)} aria-label={`Answer ${i + 1}`} placeholder={i < 2 ? `Answer ${i + 1}` : 'Add an answer'} className={`${FIELD} h-11 pr-11`} />
                {options.length > 2 && o && <button type="button" onClick={() => setOptions((all) => all.filter((_, j) => j !== i))} aria-label={`Take out answer ${i + 1}`} className="absolute right-0 top-0 grid h-11 w-11 cursor-pointer place-items-center text-zinc-600 hover:text-black"><X className="h-4 w-4" aria-hidden="true" /></button>}
              </div>
            ))}
          </fieldset>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[14px] text-black"><input type="checkbox" checked={many} onChange={(e) => setMany(e.target.checked)} className="h-5 w-5 accent-black" />Several answers are allowed</label>
          <p className="text-[13px] text-zinc-600">Everybody in the chat sees who voted for what.</p>
        </div>
        <div className="shrink-0 border-t border-zinc-100 p-4"><button type="submit" disabled={!question.trim() || filled.length < 2} className={PRIMARY}>Send the poll</button></div>
      </form>
    </ChatDialog>
  );
};
