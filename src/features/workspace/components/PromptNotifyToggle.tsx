import React from 'react';
import { Bell, BellOff, BellRing, Send } from 'lucide-react';
import type { PromptNotifyPermission } from '../promptNotify.service';
import type { PromptPushResult } from '../promptPush.controller';

export interface PromptNotifyToggleProps {
  permission: PromptNotifyPermission;
  onEnable: () => void;
  push: PromptPushResult;
}

const secondaryBtn =
  'inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-black transition-colors hover:border-black cursor-pointer disabled:cursor-wait disabled:opacity-50';

const primaryBtn =
  'inline-flex items-center gap-1.5 rounded-lg bg-[#09090B] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-zinc-800 cursor-pointer disabled:cursor-wait disabled:opacity-50';

const Row: React.FC<{ icon: React.ReactNode; title: string; detail?: string; children?: React.ReactNode }> = ({
  icon,
  title,
  detail,
  children,
}) => (
  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
    <div className="flex min-w-0 items-start gap-2.5">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <div className="min-w-0">
        <p className="text-[12px] font-semibold text-black">{title}</p>
        {detail && <p className="text-[11px] leading-relaxed text-zinc-500">{detail}</p>}
      </div>
    </div>
    {children && <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>}
  </div>
);

/** Phone/laptop notifications for new prompt versions, including when the site is closed. */
export const PromptNotifyToggle: React.FC<PromptNotifyToggleProps> = ({ permission, onEnable, push }) => {
  const muted = 'h-4 w-4 text-zinc-400';
  let row: React.ReactNode;

  if (permission === 'unsupported') {
    row = (
      <Row
        icon={<BellOff className={muted} />}
        title="Notifications aren’t supported in this browser"
        detail="On iPhone or iPad, add this site to your Home Screen (Share → Add to Home Screen) and open it from there."
      />
    );
  } else if (permission === 'denied') {
    row = (
      <Row
        icon={<BellOff className={muted} />}
        title="Notifications are blocked"
        detail="Allow notifications for this site in your browser settings to get prompt update alerts."
      />
    );
  } else if (permission === 'default') {
    row = (
      <Row
        icon={<Bell className="h-4 w-4 text-zinc-600" />}
        title="Get notified about prompt updates"
        detail="When the corpus prompt changes, this phone or laptop gets an alert, even with the site closed. Tap Allow, then Allow again in the browser."
      >
        <button type="button" onClick={onEnable} className={primaryBtn} disabled={push.busy}>
          <Bell className="h-3.5 w-3.5" />
          Allow notifications
        </button>
      </Row>
    );
  } else if (push.state === 'on') {
    row = (
      <Row
        icon={<BellRing className="h-4 w-4 text-emerald-600" />}
        title="Notifications are on"
        detail="This device is alerted when a new prompt is released, even when the site is closed."
      >
        <button type="button" onClick={() => void push.sendTest()} className={secondaryBtn} disabled={push.busy}>
          <Send className="h-3.5 w-3.5" />
          Send test
        </button>
        <button
          type="button"
          onClick={() => void push.disable()}
          disabled={push.busy}
          className="rounded-lg px-2 py-1.5 text-xs font-medium text-zinc-500 transition-colors hover:text-black cursor-pointer disabled:cursor-wait"
        >
          Turn off
        </button>
      </Row>
    );
  } else if (push.state === 'off') {
    row = (
      <Row
        icon={<Bell className="h-4 w-4 text-zinc-600" />}
        title="Alerts only while this site is open"
        detail="Turn on background alerts to be notified even when the site is closed."
      >
        <button type="button" onClick={() => void push.enable()} className={primaryBtn} disabled={push.busy}>
          <BellRing className="h-3.5 w-3.5" />
          Enable background alerts
        </button>
      </Row>
    );
  } else {
    row = (
      <Row
        icon={<Bell className="h-4 w-4 text-zinc-600" />}
        title={push.state === 'checking' ? 'Checking notification status…' : 'Alerts while this site is open'}
        detail={push.state === 'checking' ? undefined : 'You’ll be notified of new prompts whenever the site is open.'}
      />
    );
  }

  return (
    <div className="space-y-2">
      {row}
      {push.message && (
        <p className="text-[11px] text-zinc-600" role="status">
          {push.message}
        </p>
      )}
    </div>
  );
};
