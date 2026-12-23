import React, { useState } from 'react';
import { FIELD, PRIMARY } from '../../../components/formControls';
import type { EventNote } from '../crypto/extra';
import { ChatDialog } from './chatUi';

const LABEL = 'block space-y-2 text-[13px] font-medium text-black';
const two = (n: number) => String(n).padStart(2, '0');
const dayOf = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

/** Something that happens at a time. The others answer whether they come. */
export const EventDialog: React.FC<{ onClose: () => void; onSend: (title: string, event: EventNote) => void }> = ({ onClose, onSend }) => {
  const [title, setTitle] = useState('');
  const [day, setDay] = useState(() => dayOf(new Date(Date.now() + 86_400_000)));
  const [time, setTime] = useState('10:00');
  const [place, setPlace] = useState('');
  const at = new Date(`${day}T${time}`);
  const ready = title.trim() !== '' && !Number.isNaN(at.getTime());
  return (
    <ChatDialog title="New event" onClose={onClose}>
      <form className="flex min-h-0 flex-col" onSubmit={(e) => { e.preventDefault(); if (ready) onSend(title.trim(), { at: at.toISOString(), ...(place.trim() ? { place: place.trim() } : {}) }); }}>
        <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-5 pb-4 pt-1">
          <label className={LABEL}><span>Name</span><input autoFocus value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="Team lunch" className={`${FIELD} h-12`} /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className={LABEL}><span>Day</span><input type="date" value={day} min={dayOf(new Date())} required onChange={(e) => setDay(e.target.value)} className={`${FIELD} h-12`} /></label>
            <label className={LABEL}><span>Time</span><input type="time" value={time} required onChange={(e) => setTime(e.target.value)} className={`${FIELD} h-12`} /></label>
          </div>
          <label className={LABEL}><span>Place (optional)</span><input value={place} maxLength={200} onChange={(e) => setPlace(e.target.value)} placeholder="Office, 4th floor" className={`${FIELD} h-12`} /></label>
        </div>
        <div className="shrink-0 border-t border-zinc-100 p-4"><button type="submit" disabled={!ready} className={PRIMARY}>Send the event</button></div>
      </form>
    </ChatDialog>
  );
};
