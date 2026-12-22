import React from 'react';
import { ChevronRight, UserPlus } from 'lucide-react';

/** Home, for those who run the workspace: people wait for approval. */
export const WaitingSignupsNotice: React.FC<{ count: number; onOpen: () => void }> = ({ count, onOpen }) => {
  if (count === 0) return null;
  return (
    <button type="button" onClick={onOpen} className="mb-6 flex w-full cursor-pointer items-center gap-3.5 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-left hover:border-amber-400">
      <UserPlus className="h-5 w-5 shrink-0 text-amber-800" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold text-black">{count === 1 ? '1 person is' : `${count} people are`} waiting for approval</span>
        <span className="block text-[13px] text-zinc-700">They cannot sign in until you approve them.</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-zinc-500" aria-hidden="true" />
    </button>
  );
};
