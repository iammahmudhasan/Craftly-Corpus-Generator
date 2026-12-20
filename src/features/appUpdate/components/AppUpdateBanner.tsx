import React from 'react';
import { RefreshCw } from 'lucide-react';
import { useAppUpdate } from '../appUpdate.controller';

/** Shown when this tab runs an older build than the live site. */
export const AppUpdateBanner: React.FC = () => {
  const { stale, reload } = useAppUpdate();
  if (!stale) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-20 z-50 mx-auto flex max-w-xl items-center justify-between gap-3 rounded-xl bg-[#09090B] px-4 py-3 text-white shadow-lg lg:bottom-5"
    >
      <p className="text-[12px] leading-snug">
        <span className="font-semibold">Craftly was updated.</span> Reload before uploading, so your files are
        checked with the current rules.
      </p>
      <button
        type="button"
        onClick={reload}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black cursor-pointer hover:bg-zinc-200"
      >
        <RefreshCw className="h-3.5 w-3.5" />
        Reload
      </button>
    </div>
  );
};
