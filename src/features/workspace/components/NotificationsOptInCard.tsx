import React, { useState } from 'react';
import { Bell, BellOff, BellRing, Check, Send } from 'lucide-react';
import { usePromptNotifyPermission } from '../promptNotify.controller';
import { allowSteps, browserKind, unsupportedHelp } from '../notifyHelp.model';
import { usePromptPush } from '../promptPush.controller';

/** What a device gets once notifications are on. The server picks the audience by role. */
const EVERYONE = ['New corpus prompt versions, with what changed'];
const ADMINS_ALSO = [
  'New sign-ups waiting for approval',
  'Ops health alerts (failed jobs, storage, edge errors)',
  'Weekly review report on Sundays',
];

/** The Allow switch: on means this device receives every Craftly push meant for its user. */
const AllowSwitch: React.FC<{ on: boolean; busy: boolean; onChange: (next: boolean) => void }> = ({ on, busy, onChange }) => (
  <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 select-none">
    <span className={`text-[12px] font-semibold ${on ? 'text-black' : 'text-zinc-500'}`}>{on ? 'Allowed' : 'Allow'}</span>
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={on ? 'Turn off notifications' : 'Turn on notifications'}
      disabled={busy}
      onClick={() => onChange(!on)}
      className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors cursor-pointer disabled:cursor-wait disabled:opacity-60 ${on ? 'bg-emerald-600' : 'bg-zinc-300'}`}
    >
      <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-6' : 'translate-x-1'}`} />
    </button>
  </label>
);

/**
 * Top of the Notifications page: one switch for every Craftly push on this device.
 * Contributors get prompt updates; admins also get admin alerts. No per-category choices.
 */
export const NotificationsOptInCard: React.FC<{ isAdmin: boolean }> = ({ isAdmin }) => {
  const notify = usePromptNotifyPermission();
  const push = usePromptPush(notify.permission, false);
  // 'asking': the browser has the question open, maybe only as a small icon. 'closed': it was closed without an answer.
  const [ask, setAsk] = useState<'idle' | 'asking' | 'closed'>('idle');
  const turnOn = async () => {
    if (notify.permission !== 'granted') setAsk('asking');
    const permission = notify.permission === 'granted' ? 'granted' : await notify.enable();
    setAsk(permission === 'default' ? 'closed' : 'idle');
    if (permission === 'granted') await push.enable();
  };
  const browser = browserKind(navigator.userAgent);

  const blocked = notify.permission === 'denied';
  const unsupported = notify.permission === 'unsupported' || push.state === 'unsupported';
  const on = notify.permission === 'granted' && push.state === 'on';
  const openOnly = notify.permission === 'granted' && push.state === 'unavailable';
  const items = isAdmin ? [...EVERYONE, ...ADMINS_ALSO] : EVERYONE;

  let icon = <Bell className="h-5 w-5 text-black" />;
  let title = 'Turn on notifications';
  let detail = 'Switch on Allow, and this phone or laptop gets every Craftly alert meant for you, even with the site closed.';
  if (unsupported) {
    icon = <BellOff className="h-5 w-5 text-zinc-400" />;
    title = 'This browser can’t show notifications';
    detail = unsupportedHelp(browser);
  } else if (blocked) {
    icon = <BellOff className="h-5 w-5 text-zinc-400" />;
    title = 'Notifications are blocked';
    detail = 'This browser was told to refuse them. Change it here, and the switch turns on by itself:';
  } else if (on) {
    icon = <BellRing className="h-5 w-5 text-emerald-600" />;
    title = 'Notifications are on';
    detail = 'This device gets every Craftly alert meant for you, even when the site is closed. It stays on through site updates.';
  } else if (openOnly) {
    icon = <BellRing className="h-5 w-5 text-zinc-600" />;
    title = 'Notifications while the site is open';
    detail = 'Background notifications are not set up on the server yet.';
  } else if (push.state === 'checking' && notify.permission === 'granted') {
    title = 'Checking notifications…';
    detail = '';
  }
  const checking = push.state === 'checking' && notify.permission === 'granted';
  const canSwitch = !unsupported && !blocked && !openOnly && !checking;
  const showTurnOn = canSwitch && !on;
  const steps = unsupported || on ? [] : blocked || (ask !== 'idle' && notify.permission === 'default') ? allowSteps(browser) : [];

  return (
    <section
      aria-label="Notifications on this device"
      className={`rounded-2xl border px-4 py-5 sm:px-6 ${showTurnOn ? 'border-black bg-white shadow-sm' : 'border-zinc-200 bg-zinc-50/70'}`}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="mt-0.5 shrink-0">{icon}</span>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-black">{title}</h2>
            {detail && <p className="mt-0.5 text-[12px] leading-relaxed text-zinc-500">{detail}</p>}
          </div>
        </div>
        {canSwitch && <AllowSwitch on={on} busy={push.busy} onChange={(next) => void (next ? turnOn() : push.disable())} />}
      </div>
      {steps.length > 0 && (
        <div role="status" className="mt-3 ml-8 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-zinc-800">
          {!blocked && <p className="font-semibold text-black">{ask === 'asking' ? 'Your browser is asking. Press Allow there.' : 'The question was closed without Allow.'}</p>}
          {!blocked && <p className="mt-0.5">{ask === 'asking' ? 'No question on the screen? Do this:' : 'Switch it on again and press Allow. If no question appears:'}</p>}
          <ol className={`list-decimal space-y-0.5 pl-5 ${blocked ? '' : 'mt-1.5'}`}>
            {steps.map((step) => <li key={step}>{step}</li>)}
          </ol>
        </div>
      )}
      <ul className="mt-3 space-y-1 pl-8">
        {items.map((item) => (
          <li key={item} className="flex items-start gap-2 text-[12px] text-zinc-700">
            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
            {item}
          </li>
        ))}
      </ul>
      {on && /Android/i.test(navigator.userAgent) && (
        <p className="mt-3 pl-8 text-[12px] leading-relaxed text-zinc-500">
          Alerts only show when Chrome is open? On the phone, open Settings → Apps → Chrome → Battery and choose Unrestricted.
        </p>
      )}
      {on && !push.tested && (
        <div className="mt-4 flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-black">Check this device once</p>
            <p className="mt-0.5 text-[12px] leading-relaxed text-zinc-500">Send yourself one test. If it arrives, this device is set up for good.</p>
          </div>
          <button
            type="button"
            onClick={() => void push.sendTest()}
            disabled={push.busy}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-[#09090B] px-5 py-2.5 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-zinc-800 cursor-pointer disabled:cursor-wait disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {push.busy ? 'Sending…' : 'Send test'}
          </button>
        </div>
      )}
      {push.message && (
        <p className="mt-3 pl-8 text-[13px] text-zinc-800" role="status">
          {push.message}
        </p>
      )}
    </section>
  );
};
