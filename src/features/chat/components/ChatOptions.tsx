import React, { useState } from 'react';
import { BellOff, Images, Link2, Settings2, Star, Timer } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { SMALL_LIGHT } from '../../../components/formControls';
import { chatIdOf } from '../chat.model';
import { chatInvite, setChatOption, setChatPrefs } from '../chat.service';
import type { ChatEntry, ChatOption } from '../chat.types';

const VANISH: [number, string][] = [[0, 'Off'], [1, '24 hours'], [7, '7 days'], [90, '90 days']];
const MUTE: [number, string][] = [[8, '8 hours'], [168, '1 week'], [-1, 'Always']];
const PILL = 'h-9 cursor-pointer rounded-full px-4 text-[13px] font-medium disabled:opacity-60';
const pill = (on: boolean) => `${PILL} ${on ? 'bg-ink text-white' : 'bg-zinc-100 text-zinc-800 hover:bg-zinc-200'}`;

const Line: React.FC<{ icon: LucideIcon; label: string; value?: string; open?: boolean; onClick: () => void; children?: React.ReactNode }> = ({ icon: Icon, label, value, open, onClick, children }) => (
  <>
    <button type="button" onClick={onClick} aria-expanded={children === undefined ? undefined : Boolean(open)} className="flex min-h-12 w-full cursor-pointer items-center gap-4 px-5 text-left text-[14.5px] font-medium text-black hover:bg-zinc-50">
      <Icon className="h-5 w-5 shrink-0 text-zinc-600" aria-hidden="true" />
      <span className="flex-1">{label}</span>
      {value && <span className="text-[13px] font-normal text-zinc-600">{value}</span>}
    </button>
    {open && <div className="px-5 pb-4 pl-14">{children}</div>}
  </>
);

const Allow: React.FC<{ label: string; on: boolean; busy: boolean; onChange: (on: boolean) => void }> = ({ label, on, busy, onChange }) => (
  <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4 text-[14px] text-black">{label}<input type="checkbox" role="switch" checked={on} disabled={busy} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 shrink-0 accent-black" /></label>
);

interface ChatOptionsProps {
  chat: ChatEntry;
  admin: boolean;
  busy: boolean;
  run: (work: () => Promise<unknown>, after?: () => void) => Promise<void>;
  onFiles: () => void;
  onStarred: () => void;
}

/** Mute, shared files, starred messages, and what an admin sets for everybody. */
export const ChatOptions: React.FC<ChatOptionsProps> = ({ chat, admin, busy, run, onFiles, onStarred }) => {
  const [open, setOpen] = useState<'mute' | 'vanish' | 'rules' | 'link' | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const id = chatIdOf(chat.key);
  const toggle = (what: typeof open) => setOpen(open === what ? null : what);
  const stay = () => undefined;
  const option = (name: ChatOption, value: number) => void run(() => setChatOption(id, name, value), stay);
  const invite = (act: 'get' | 'new' | 'off') => run(async () => {
    const code = await chatInvite(id, act);
    setLink(code && `${window.location.origin}/#chat/join:${code}`);
    setCopied(false);
  }, stay);
  const vanish = VANISH.find(([days]) => days === (chat.vanish_days ?? 0))?.[1];
  return (
    <div className="border-y border-zinc-100 py-1">
      {chat.kind !== 'room' && (
        <Line icon={BellOff} label="Mute" value={chat.muted ? 'Muted' : 'Off'} open={open === 'mute'} onClick={() => toggle('mute')}>
          <div className="flex flex-wrap gap-2">
            {chat.muted && <button type="button" disabled={busy} onClick={() => void run(() => setChatPrefs(chat.key, { mute_hours: 0 }), stay)} className={pill(true)}>Turn on again</button>}
            {MUTE.map(([hours, label]) => <button key={hours} type="button" disabled={busy} onClick={() => void run(() => setChatPrefs(chat.key, { mute_hours: hours }), stay)} className={pill(false)}>{label}</button>)}
          </div>
          {chat.kind === 'group' && <p className="mt-2 text-[12.5px] text-zinc-600">When somebody writes @ and your name, your phone still tells you.</p>}
        </Line>
      )}
      <Line icon={Images} label="Photos, files and links" onClick={onFiles} />
      <Line icon={Star} label="Starred messages" onClick={onStarred} />
      {chat.kind !== 'room' && (admin || chat.kind === 'direct') && (
        <Line icon={Timer} label="Disappearing messages" value={vanish} open={open === 'vanish'} onClick={() => toggle('vanish')}>
          <div className="flex flex-wrap gap-2">{VANISH.map(([days, label]) => <button key={days} type="button" disabled={busy} aria-pressed={days === (chat.vanish_days ?? 0)} onClick={() => option('vanish_days', days)} className={pill(days === (chat.vanish_days ?? 0))}>{label}</button>)}</div>
          <p className="mt-2 text-[12.5px] text-zinc-600">New messages are deleted for everybody after this time, with their files.</p>
        </Line>
      )}
      {admin && (
        <Line icon={Settings2} label="Group rules" open={open === 'rules'} onClick={() => toggle('rules')}>
          <Allow label="Everyone can write" on={!chat.admins_send} busy={busy} onChange={(on) => option('admins_send', on ? 0 : 1)} />
          <Allow label="Everyone can change the group info and pin" on={Boolean(chat.members_edit)} busy={busy} onChange={(on) => option('members_edit', on ? 1 : 0)} />
          {!chat.everyone && <Allow label="Everyone can add people" on={Boolean(chat.members_add)} busy={busy} onChange={(on) => option('members_add', on ? 1 : 0)} />}
        </Line>
      )}
      {admin && !chat.everyone && (
        <Line icon={Link2} label="Link to join" open={open === 'link'} onClick={() => { toggle('link'); if (open !== 'link' && !link) void invite('get'); }}>
          {link ? (
            <>
              <p className="break-all rounded-xl bg-zinc-100 px-3 py-2.5 text-[13px] text-black">{link}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(true), stay)} className={SMALL_LIGHT}>{copied ? 'Copied' : 'Copy'}</button>
                <button type="button" disabled={busy} onClick={() => void invite('new')} className={SMALL_LIGHT}>New link</button>
                <button type="button" disabled={busy} onClick={() => void invite('off')} className={SMALL_LIGHT}>Turn off</button>
              </div>
              <p className="mt-2 text-[12.5px] text-zinc-600">Members of the workspace join with it by themselves. A new link stops the old one, and so does removing somebody.</p>
            </>
          ) : (
            <button type="button" disabled={busy} onClick={() => void invite('get')} className={SMALL_LIGHT}>{busy ? 'One moment…' : 'Make a link'}</button>
          )}
        </Line>
      )}
    </div>
  );
};
