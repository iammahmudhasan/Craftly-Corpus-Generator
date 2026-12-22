import React from 'react';
import { LogOut } from 'lucide-react';

/** Signing out: the last row of the Profile tab on a phone, under the name card of Account Profile on a desktop. */
export const SignOutCard: React.FC<{ onSignOut: () => void }> = ({ onSignOut }) => (
  <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white">
    <button type="button" onClick={onSignOut} className="flex w-full cursor-pointer items-center gap-3.5 px-4 py-3.5 text-left text-red-600 transition-colors hover:bg-zinc-50 active:bg-zinc-50">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-50">
        <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />
      </span>
      <span className="text-[14px] font-semibold">Sign out</span>
    </button>
  </div>
);
