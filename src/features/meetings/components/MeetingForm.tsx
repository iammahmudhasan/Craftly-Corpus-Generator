import React, { useEffect, useState } from 'react';
import { Globe2, UserPlus, X } from 'lucide-react';
import { FIELD, PRIMARY, SMALL_LIGHT } from '../../../components/formControls';
import { UserAvatar } from '../../../components/UserAvatar';
import { ChatDialog, PeoplePicker, type ChatPerson } from '../../chat';
import { fieldsOf, LENGTHS, lengthText, nextSlot, REPEATS } from '../meetings.model';
import { fetchGuests, saveMeeting } from '../meetings.service';
import type { MeetingCard, Repeats } from '../meetings.types';

export interface FormStart {
  /** Change this one. */
  meeting?: MeetingCard;
  now: boolean;
  /** Begun from a group: everybody in it is invited. */
  group?: { key: string };
}

const LABEL = 'block space-y-1.5 text-[13px] font-medium text-black';

/** Starts a meeting at once, plans one, or changes a planned one. */
export const MeetingForm: React.FC<{ start: FormStart; name: string; onClose: () => void; onSaved: (meeting: MeetingCard, now: boolean) => void }> = ({ start, name, onClose, onSaved }) => {
  const old = start.meeting;
  const [first] = useState(() => fieldsOf(old ? new Date(old.starts_at) : nextSlot()));
  const [title, setTitle] = useState(old?.title ?? (start.now ? `${name.split(' ')[0]}'s meeting` : ''));
  const [day, setDay] = useState(first.day);
  const [time, setTime] = useState(first.time);
  const [minutes, setMinutes] = useState(old?.minutes ?? 30);
  const [repeats, setRepeats] = useState<Repeats>(old?.repeats ?? 'none');
  const [everyone, setEveryone] = useState(old?.everyone ?? false);
  const [lobby, setLobby] = useState(old?.lobby ?? true);
  const [people, setPeople] = useState<ChatPerson[]>([]);
  const [picking, setPicking] = useState(false);
  const [ready, setReady] = useState(!old);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!old) return;
    let on = true;
    fetchGuests(old.id).then((list) => on && (setPeople(list), setReady(true)), (err: unknown) => on && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      on = false;
    };
  }, [old]);
  const toggle = (p: ChatPerson) => setPeople((list) => (list.some((x) => x.id === p.id) ? list.filter((x) => x.id !== p.id) : [...list, p]));
  const save = async () => {
    if (busy || !ready) return;
    setBusy(true);
    setError(null);
    try {
      const starts = start.now ? null : new Date(`${day}T${time}`);
      if (starts && Number.isNaN(starts.getTime())) throw new Error('Choose a day and a time.');
      onSaved(await saveMeeting(old?.id ?? null, { title, starts_at: starts?.toISOString() ?? null, minutes, repeats, everyone, lobby, people: everyone ? [] : people }, start.group?.key ?? null), start.now);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };
  if (picking) {
    return (
      <ChatDialog title="Invite people" onClose={() => setPicking(false)}>
        <PeoplePicker picked={people} onTap={toggle} />
        <div className="shrink-0 border-t border-zinc-100 p-4"><button type="button" onClick={() => setPicking(false)} className={PRIMARY}>{people.length ? `Done, ${people.length} chosen` : 'Done'}</button></div>
      </ChatDialog>
    );
  }
  return (
    <ChatDialog title={old ? 'Change the meeting' : start.now ? 'Start a meeting' : 'Plan a meeting'} onClose={onClose}>
      <form
        className="space-y-4 overflow-y-auto px-5 pb-5 pt-1"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-700">{error}</p>}
        <label className={LABEL}><span>Name</span><input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="Weekly review" className={`${FIELD} h-12`} /></label>
        {!start.now && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <label className={LABEL}><span>Day</span><input type="date" value={day} min={fieldsOf(new Date()).day} onChange={(e) => setDay(e.target.value)} required className={`${FIELD} h-12`} /></label>
              <label className={LABEL}><span>Time</span><input type="time" value={time} onChange={(e) => setTime(e.target.value)} required className={`${FIELD} h-12`} /></label>
              <label className={LABEL}><span>Length</span><select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className={`${FIELD} h-12`}>{[...new Set([...LENGTHS, minutes])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{lengthText(m)}</option>)}</select></label>
              <label className={LABEL}><span>Repeat</span><select value={repeats} onChange={(e) => setRepeats(e.target.value as Repeats)} className={`${FIELD} h-12`}>{Object.entries(REPEATS).map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>
            </div>
            <p className="text-[12.5px] text-zinc-600">In your own time zone. Everybody else sees it in theirs.</p>
          </>
        )}
        {start.group ? <p className="rounded-xl bg-zinc-100 px-4 py-3 text-[13px] text-black">Everybody in the group is invited.</p> : (
          <fieldset className="space-y-2">
            <legend className="text-[13px] font-medium text-black">Who is invited</legend>
            <div className="grid grid-cols-2 gap-2">
              {[{ all: false, text: 'People I choose', Icon: UserPlus }, { all: true, text: 'Everyone at Craftly', Icon: Globe2 }].map(({ all, text, Icon }) => (
                <button key={text} type="button" aria-pressed={everyone === all} onClick={() => setEveryone(all)} className={`flex min-h-12 cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 text-left text-[13.5px] font-medium ${everyone === all ? 'border-ink bg-ink text-white' : 'border-zinc-300 text-black hover:border-black'}`}><Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />{text}</button>
              ))}
            </div>
            {!everyone && (
              <div className="flex flex-wrap items-center gap-1.5">
                {people.map((p) => <button key={p.id} type="button" onClick={() => toggle(p)} aria-label={`Take out ${p.name}`} className="flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-zinc-100 pl-1 pr-2.5 text-[13px] text-black hover:bg-zinc-200"><UserAvatar name={p.name} avatarUrl={p.avatar_url} size="xs" /><span className="max-w-32 truncate">{p.name}</span><X className="h-3.5 w-3.5 text-zinc-600" aria-hidden="true" /></button>)}
                <button type="button" onClick={() => setPicking(true)} disabled={!ready} className={SMALL_LIGHT}>Add people</button>
              </div>
            )}
          </fieldset>
        )}
        <label className="flex cursor-pointer items-start gap-3 text-[13.5px] leading-snug text-black"><input type="checkbox" checked={lobby} onChange={(e) => setLobby(e.target.checked)} className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-black" /><span>Members who only have the link wait until a host lets them in</span></label>
        <button type="submit" disabled={busy || !ready || !title.trim()} className={PRIMARY}>{busy ? 'Saving…' : old ? 'Save' : start.now ? 'Start now' : 'Plan it'}</button>
      </form>
    </ChatDialog>
  );
};
