import React from 'react';
import { Bell, BellOff, BellRing } from 'lucide-react';
import type { PromptNotifyPermission } from '../promptNotify.service';

export interface PromptNotifyToggleProps {
  permission: PromptNotifyPermission;
  onEnable: () => void;
}

/** Lets a contributor turn on phone/laptop notifications for new prompt versions. */
export const PromptNotifyToggle: React.FC<PromptNotifyToggleProps> = ({ permission, onEnable }) => {
  if (permission === 'unsupported') {
    return (
      <p className="text-[11px] text-zinc-500">
        এই browser-এ notification সমর্থিত নয় (iPhone-এ আগে site-টি Home Screen-এ যোগ করুন)।
      </p>
    );
  }
  if (permission === 'granted') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
        <BellRing className="w-3.5 h-3.5" />
        নতুন prompt এলে এই device-এ notification যাবে
      </span>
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
  return (
    <button
      type="button"
      onClick={onEnable}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 bg-white text-xs font-semibold text-black hover:border-black transition-colors cursor-pointer"
    >
      <Bell className="w-3.5 h-3.5" />
      ফোন/ল্যাপটপে notification চালু করুন
    </button>
  );
};
