import React from 'react';
import { Bell, BellOff, BellRing, Send } from 'lucide-react';
import type { PromptNotifyPermission } from '../promptNotify.service';
import type { PromptPushResult } from '../promptPush.controller';

export interface PromptNotifyToggleProps {
  permission: PromptNotifyPermission;
  onEnable: () => void;
  push: PromptPushResult;
}

const btn =
  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 bg-white text-xs font-semibold text-black hover:border-black transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-wait';

/** Phone/laptop notifications for new prompt versions, including when the site is closed. */
export const PromptNotifyToggle: React.FC<PromptNotifyToggleProps> = ({ permission, onEnable, push }) => {
  if (permission === 'unsupported') {
    return (
      <p className="text-[11px] text-zinc-500">
        এই browser-এ notification সমর্থিত নয় (iPhone/iPad-এ আগে Share → "Add to Home Screen" দিয়ে site-টি যোগ করে সেখান থেকে খুলুন)।
      </p>
    );
  }
  if (permission === 'denied') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-600">
        <BellOff className="w-3.5 h-3.5" />
        Notification বন্ধ — browser-এর site settings থেকে অনুমতি দিন
      </span>
    );
  }
  if (permission === 'default') {
    return (
      <button type="button" onClick={onEnable} className={btn} disabled={push.busy}>
        <Bell className="w-3.5 h-3.5" />
        ফোন/ল্যাপটপে notification চালু করুন
      </button>
    );
  }
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        {push.state === 'on' ? (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
            <BellRing className="w-3.5 h-3.5" />
            চালু — site বন্ধ থাকলেও নতুন prompt এলে এই device-এ notification যাবে
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-700">
            <BellRing className="w-3.5 h-3.5" />
            {push.state === 'off'
              ? 'শুধু site খোলা থাকলে notification যাবে'
              : push.state === 'checking'
                ? 'Notification যাচাই হচ্ছে…'
                : 'Site খোলা থাকলে notification যাবে (background notification এখনো চালু নেই)'}
          </span>
        )}
        {push.state === 'off' && (
          <button type="button" onClick={() => void push.enable()} className={btn} disabled={push.busy}>
            <Bell className="w-3.5 h-3.5" />
            Site বন্ধ থাকলেও notification চালু করুন
          </button>
        )}
        {push.state === 'on' && (
          <>
            <button type="button" onClick={() => void push.sendTest()} className={btn} disabled={push.busy}>
              <Send className="w-3.5 h-3.5" />
              Test notification পাঠান
            </button>
            <button
              type="button"
              onClick={() => void push.disable()}
              disabled={push.busy}
              className="text-[11px] text-zinc-500 underline hover:text-black cursor-pointer disabled:cursor-wait"
            >
              বন্ধ করুন
            </button>
          </>
        )}
      </div>
      {push.message && <p className="text-[11px] text-zinc-600" role="status">{push.message}</p>}
    </div>
  );
};
