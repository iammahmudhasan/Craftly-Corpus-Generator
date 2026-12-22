import React, { useState } from 'react';
import { Users } from 'lucide-react';
import { FIELD, PRIMARY } from '../../../components/formControls';
import { createChatGroup, startDirectChat } from '../chat.service';
import type { ChatPerson } from '../chat.types';
import { ChatDialog } from './chatUi';
import { PeoplePicker } from './PeoplePicker';

export const toggled = (list: ChatPerson[], person: ChatPerson) => (list.some((p) => p.id === person.id) ? list.filter((p) => p.id !== person.id) : [...list, person]);

/** Pick a person to write to, or several and a name for a group. */
export const NewChatDialog: React.FC<{ onClose: () => void; onOpened: (key: string) => void }> = ({ onClose, onOpened }) => {
  const [step, setStep] = useState<'person' | 'people' | 'name'>('person');
  const [picked, setPicked] = useState<ChatPerson[]>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (work: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      onOpened(await work());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <ChatDialog title={step === 'person' ? 'New chat' : step === 'people' ? 'New group: add people' : 'New group: name'} onClose={onClose}>
      {error && <p role="alert" className="mx-5 mb-3 rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-700">{error}</p>}
      {step === 'person' && (
        <PeoplePicker
          key="person"
          busy={busy}
          onTap={(p) => void run(() => startDirectChat(p.id))}
          top={
            <button type="button" onClick={() => setStep('people')} className="flex w-full cursor-pointer items-center gap-3 px-5 py-2.5 text-left hover:bg-zinc-50">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-green-700 text-white"><Users className="h-5 w-5" aria-hidden="true" /></span>
              <span className="text-[14.5px] font-semibold text-black">New group</span>
            </button>
          }
        />
      )}
      {step === 'people' && (
        <>
          <PeoplePicker key="people" picked={picked} onTap={(p) => setPicked((list) => toggled(list, p))} />
          <div className="shrink-0 border-t border-zinc-100 p-4">
            <button type="button" disabled={!picked.length} onClick={() => setStep('name')} className={PRIMARY}>{picked.length ? `Next, ${picked.length} chosen` : 'Choose people'}</button>
          </div>
        </>
      )}
      {step === 'name' && (
        <form
          className="space-y-4 px-5 pb-5 pt-1"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => createChatGroup(name, picked.map((p) => p.id)));
          }}
        >
          <label className="block space-y-2 text-[13px] font-medium text-black">
            <span>Group name</span>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Launch team" className={`${FIELD} h-12`} />
          </label>
          <p className="text-[13px] leading-relaxed text-zinc-600">You and {picked.map((p) => p.name).slice(0, 3).join(', ')}{picked.length > 3 ? ` and ${picked.length - 3} more` : ''}. Only these people can read the group.</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setStep('people')} className="h-12 shrink-0 cursor-pointer rounded-xl border border-zinc-300 px-5 text-sm font-medium text-black hover:border-black">Back</button>
            <button type="submit" disabled={busy || !name.trim()} className={PRIMARY}>{busy ? 'Making…' : 'Make the group'}</button>
          </div>
        </form>
      )}
    </ChatDialog>
  );
};
