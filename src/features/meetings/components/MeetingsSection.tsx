import React, { useCallback, useEffect, useState } from 'react';
import { CalendarPlus, Check, Link2, Pencil, Repeat2, Trash2, Video } from 'lucide-react';
import { Empty, FIELD, SMALL_DARK, SMALL_LIGHT } from '../../../components/formControls';
import { UserAvatar } from '../../../components/UserAvatar';
import { ChatDialog } from '../../chat';
import { dayText, lengthText, REPEATS, sorted, timeText } from '../meetings.model';
import { codeIn, linkOf, openDoor, useDoorCode, useGroupStart } from '../meetings.navigation';
import { asHost, fetchMyMeetings } from '../meetings.service';
import type { MeetingCard } from '../meetings.types';
import { show, useRoom } from '../room/roomStore';
import { Door } from './Door';
import { MeetingForm, type FormStart } from './MeetingForm';

const LOOK_MS = 30_000;

const Card: React.FC<{ meeting: MeetingCard; live?: boolean; inIt?: boolean; past?: boolean; onChange?: () => void; onCancel?: () => void }> = ({ meeting: m, live, inIt, past, onChange, onCancel }) => {
  const [copied, setCopied] = useState(false);
  const copy = () => void navigator.clipboard.writeText(`${m.title}\n${dayText(m.starts_at)}, ${timeText(m.starts_at)}\n${linkOf(m.code)}`).then(() => {
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2_000);
  });
  const icon = 'grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-lg text-zinc-600 hover:bg-zinc-100 hover:text-black';
  return (
    <li className={`flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border p-4 sm:px-5 ${live ? 'border-ink bg-ink text-white' : 'border-zinc-200 bg-white text-black'}`}>
      <div className="min-w-0 flex-1 basis-56">
        <p className="truncate text-[15.5px] font-semibold">{m.title}</p>
        <p className={`mt-0.5 text-[13px] ${live ? 'text-zinc-300' : 'text-zinc-600'}`}>
          {live && m.here.length ? `On now, ${m.here.length} in it` : `${past || live ? `${dayText(m.starts_at)}, ` : ''}${timeText(m.starts_at)}${m.planned ? `, ${lengthText(m.minutes)}` : ''}`}, by {m.host ? 'you' : m.by}
        </p>
        {!past && <p className={`mt-1 flex items-center gap-1.5 text-[12.5px] ${live ? 'text-zinc-300' : 'text-zinc-600'}`}>{m.repeats !== 'none' && <><Repeat2 className="h-3.5 w-3.5" aria-hidden="true" />{REPEATS[m.repeats]}, </>}{m.everyone ? 'everyone at Craftly' : m.invited === 1 ? 'nobody invited yet' : `${m.invited} people`}</p>}
      </div>
      {live && m.here.length > 0 && <span className="flex -space-x-2">{m.here.slice(0, 4).map((p) => <span key={p.id} className="rounded-full ring-2 ring-ink"><UserAvatar name={p.name} avatarUrl={p.avatar_url} size="md" /></span>)}</span>}
      {!past && (
        <span className="flex items-center gap-1">
          {!live && m.host && <><button type="button" onClick={onChange} aria-label={`Change ${m.title}`} title="Change" className={icon}><Pencil className="h-[18px] w-[18px]" aria-hidden="true" /></button><button type="button" onClick={onCancel} aria-label={`Cancel ${m.title}`} title="Cancel the meeting" className={icon}><Trash2 className="h-[18px] w-[18px]" aria-hidden="true" /></button></>}
          <button type="button" onClick={copy} aria-label={`Copy the link of ${m.title}`} title="Copy the link" className={live ? 'grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-lg text-zinc-300 hover:bg-zinc-800 hover:text-white' : icon}>{copied ? <Check className="h-[18px] w-[18px]" aria-hidden="true" /> : <Link2 className="h-[18px] w-[18px]" aria-hidden="true" />}</button>
          <button type="button" onClick={() => (inIt ? show({ small: false }) : openDoor(m.code))} aria-label={`${inIt ? 'Back to' : 'Join'} ${m.title}`} className={live ? 'h-10 cursor-pointer rounded-lg bg-white px-5 text-[13px] font-semibold text-black hover:bg-zinc-200' : SMALL_LIGHT}>{inIt ? 'Back to it' : 'Join'}</button>
        </span>
      )}
    </li>
  );
};

const List: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section aria-label={title} className="space-y-3"><h2 className="text-[15px] font-bold text-black">{title}</h2>{children}</section>
);

export const MeetingsSection: React.FC<{ self: { name: string; avatarUrl: string | null } }> = ({ self }) => {
  const code = useDoorCode();
  const [group, closeGroup] = useGroupStart();
  const [data, setData] = useState<{ can_start: boolean; meetings: MeetingCard[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The list is another one after a meeting was joined, left or ended.
  const room = useRoom();
  const inIt = room && room.stage !== 'ended' ? room.id : null;
  const [form, setForm] = useState<FormStart | null>(null);
  const [cancel, setCancel] = useState<MeetingCard | null>(null);
  const [typed, setTyped] = useState('');
  const load = useCallback(() => fetchMyMeetings().then((d) => (setData(d), setError(null)), (err: unknown) => setError(err instanceof Error ? err.message : String(err))), []);
  useEffect(() => {
    if (code) return;
    void load();
    const timer = window.setInterval(() => document.visibilityState === 'visible' && void load(), LOOK_MS);
    return () => window.clearInterval(timer);
  }, [code, inIt, load]);

  if (code) return <Door key={code} code={code} self={self} />;
  const { now, next, past } = sorted(data?.meetings ?? []);
  const days = [...new Set(next.map((m) => dayText(m.starts_at)))];
  const start = form ?? (group ? { now: true, group: { key: group } } : null);
  const closeForm = () => {
    setForm(null);
    closeGroup();
  };
  const goal = codeIn(typed);
  return (
    <div className="mx-auto max-w-3xl space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-bold leading-tight text-black">Meetings</h1>
          <p className="mt-1 text-[14px] text-zinc-600">Up to 60 people, end-to-end encrypted.</p>
        </div>
        {data?.can_start && (
          <div className="flex gap-2">
            <button type="button" onClick={() => setForm({ now: false })} className={SMALL_LIGHT}><CalendarPlus className="h-4 w-4" aria-hidden="true" />Plan</button>
            <button type="button" onClick={() => setForm({ now: true })} className={SMALL_DARK}><Video className="h-4 w-4" aria-hidden="true" />Start now</button>
          </div>
        )}
      </header>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (goal) openDoor(goal);
        }}
      >
        <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Paste a meeting link or code" aria-label="Meeting link or code" className={`${FIELD} h-11`} />
        <button type="submit" disabled={!goal} className={`${SMALL_DARK} !h-11 shrink-0`}>Go to it</button>
      </form>
      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-700">{error}</p>}
      {!data && !error && <p className="text-[14px] text-zinc-600">Loading…</p>}
      {now.length > 0 && <List title="Now"><ul className="space-y-2">{now.map((m) => <Card key={m.id} meeting={m} live inIt={m.id === inIt} />)}</ul></List>}
      {data && !now.length && !next.length && <Empty icon={Video} title="No meetings planned" text={data.can_start ? 'Start one now, or plan one and invite people. They get a notification.' : 'When somebody invites you, the meeting is here. You get a notification too.'} />}
      {days.map((day) => (
        <List key={day} title={day}><ul className="space-y-2">{next.filter((m) => dayText(m.starts_at) === day).map((m) => <Card key={m.id} meeting={m} onChange={() => setForm({ meeting: m, now: false })} onCancel={() => setCancel(m)} />)}</ul></List>
      ))}
      {past.length > 0 && <List title="Past 7 days"><ul className="space-y-2">{past.map((m) => <Card key={m.id} meeting={m} past />)}</ul></List>}
      {start && (
        <MeetingForm
          start={start}
          name={self.name}
          onClose={closeForm}
          onSaved={(m, at) => {
            setForm(null);
            if (at) openDoor(m.code);
            else {
              closeGroup();
              void load();
            }
          }}
        />
      )}
      {cancel && (
        <ChatDialog title="Cancel this meeting?" onClose={() => setCancel(null)}>
          <div className="space-y-4 px-5 pb-5 pt-1">
            <p className="text-[14px] leading-relaxed text-zinc-700">{cancel.title}, {dayText(cancel.starts_at)} at {timeText(cancel.starts_at)}{cancel.repeats !== 'none' ? ', and every later one' : ''}. The link stops working.</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCancel(null)} className={SMALL_LIGHT}>Keep it</button>
              <button type="button" onClick={() => void asHost(cancel.id, 'cancel').then(load, (err: unknown) => setError(err instanceof Error ? err.message : String(err))).finally(() => setCancel(null))} className={SMALL_DARK}>Cancel the meeting</button>
            </div>
          </div>
        </ChatDialog>
      )}
    </div>
  );
};
