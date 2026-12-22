import React, { useEffect, useState } from 'react';
import { useAction } from '../verification.controller';
import { hasWaitingRecovery, stopAccountRecovery } from '../verification.service';

/** Someone who is signed in does not need a recovery, so one under way may be somebody else's doing. */
export const AccountRecoveryNotice: React.FC = () => {
  const [waiting, setWaiting] = useState(false);
  const { busy, error, run } = useAction();
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === 'visible') void hasWaitingRecovery().then(setWaiting);
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, []);
  if (!waiting) return null;
  return (
    <div role="alert" className="mb-6 flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-[13px] font-bold text-black">Account recovery is under way for your account</p>
        <p className="mt-0.5 text-xs leading-relaxed text-zinc-700">Someone asked to reset your sign-in verification. You are signed in, so you do not need it. If it was not you, stop it and change your password.</p>
        {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
      </div>
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => void run('stop', async () => {
          await stopAccountRecovery();
          setWaiting(false);
        })}
        className="h-9 shrink-0 cursor-pointer rounded-lg bg-black px-4 text-[12px] font-semibold text-white transition-colors hover:bg-zinc-800 disabled:opacity-50"
      >
        {busy ? 'Stopping…' : 'Stop recovery'}
      </button>
    </div>
  );
};
