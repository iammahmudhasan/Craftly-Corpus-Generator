import React from 'react';
import { CalendarDays, MapPin, Store } from 'lucide-react';
import { UserAvatar } from '../../../components/UserAvatar';
import type { ShownMessage } from '../chat.types';
import { EVENT_ANSWERS } from '../crypto/extra';

interface ExtraCardProps {
  message: ShownMessage;
  own: boolean;
  userId: string;
  onAnswer?: (choices: number[]) => void;
  onAnswers: () => void;
  onMessage?: (userId: string) => void;
}

/** A place, a contact, something from the catalog or an event, as a card in the chat. */
export const ExtraCard: React.FC<ExtraCardProps> = ({ message, own, userId, onAnswer, onAnswers, onMessage }) => {
  const { event, place, contacts, item } = message.extra ?? {};
  const soft = own ? 'text-zinc-300' : 'text-zinc-600';
  const foot = `mt-2.5 flex h-10 w-full cursor-pointer items-center justify-center border-t text-[13.5px] font-semibold ${own ? 'border-zinc-700 text-zinc-100' : 'border-zinc-200 text-black'}`;
  const sign = (Icon: typeof MapPin) => <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${own ? 'bg-zinc-700 text-white' : 'bg-zinc-100 text-black'}`}><Icon className="h-[22px] w-[22px]" aria-hidden="true" /></span>;
  const box = 'w-[min(68vw,280px)] pt-1';
  if (place) {
    return (
      <div className={box}>
        <div className="flex items-center gap-3">
          {sign(MapPin)}
          <span className="min-w-0"><span className="block font-semibold">Location</span><span className={`block text-[12.5px] tabular-nums ${soft}`}>{place.lat.toFixed(5)}, {place.lng.toFixed(5)}</span></span>
        </div>
        <a href={`https://www.google.com/maps?q=${place.lat},${place.lng}`} target="_blank" rel="noreferrer noopener" className={foot}>Open in Google Maps</a>
      </div>
    );
  }
  if (contacts) {
    return (
      <ul className={`${box} space-y-2.5`}>
        {contacts.map((c) => (
          <li key={c.id} className="flex items-center gap-3">
            <UserAvatar name={c.name} size="md" />
            <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{c.name}</span><span className={`block truncate text-[12.5px] ${soft}`}>{c.title}</span></span>
            {onMessage && c.id !== userId && <button type="button" onClick={() => onMessage(c.id)} aria-label={`Message ${c.name}`} className={`h-9 shrink-0 cursor-pointer rounded-lg border px-3 text-[13px] font-semibold ${own ? 'border-zinc-600' : 'border-zinc-300'}`}>Message</button>}
          </li>
        ))}
      </ul>
    );
  }
  if (item) {
    return (
      <div className={box}>
        <div className="flex items-start gap-3">
          {sign(Store)}
          <span className="min-w-0 flex-1"><span className="block font-semibold [overflow-wrap:anywhere]">{item.name}</span>{item.price && <span className="block text-[13.5px] font-medium">{item.price}</span>}</span>
        </div>
        {item.about && <p className={`mt-2 whitespace-pre-wrap text-[13.5px] leading-snug [overflow-wrap:anywhere] ${soft}`}>{item.about}</p>}
        {item.link && <a href={item.link} target="_blank" rel="noreferrer noopener" className={foot}>Open</a>}
      </div>
    );
  }
  if (!event) return null;
  const at = new Date(event.at);
  const votes = message.votes ?? [];
  const mine = votes.find((v) => v.by === userId)?.choices[0];
  const answered = votes.filter((v) => v.choices.length).length;
  return (
    <div className={box}>
      <div className="flex items-start gap-3">
        {sign(CalendarDays)}
        <span className="min-w-0 flex-1">
          <span className="block font-semibold [overflow-wrap:anywhere]">{message.body}</span>
          <span className={`block text-[13px] ${soft}`}>{at.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'long' })}, {at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
          {event.place && <span className={`block text-[13px] [overflow-wrap:anywhere] ${soft}`}>{event.place}</span>}
        </span>
      </div>
      <div role="radiogroup" aria-label="Your answer" className="mt-3 grid grid-cols-3 gap-1.5">
        {EVENT_ANSWERS.map((answer, i) => {
          const count = votes.filter((v) => v.choices.includes(i)).length;
          return (
            <button key={answer} type="button" role="radio" aria-checked={mine === i} aria-label={`${answer}, ${count}`} disabled={!onAnswer} onClick={() => onAnswer?.(mine === i ? [] : [i])} className={`min-h-11 cursor-pointer rounded-lg border px-1 text-[12.5px] font-medium leading-tight disabled:cursor-default ${mine === i ? 'border-violet-600 bg-violet-600 text-snow' : own ? 'border-zinc-600' : 'border-zinc-300'}`}>{i === 2 ? 'No' : answer}{count > 0 && <span className="ml-1 tabular-nums">{count}</span>}</button>
          );
        })}
      </div>
      <button type="button" disabled={!answered} onClick={onAnswers} className={`${foot} disabled:cursor-default ${answered ? '' : 'opacity-60'}`}>{answered ? `Who answered (${answered})` : 'No answers yet'}</button>
    </div>
  );
};
