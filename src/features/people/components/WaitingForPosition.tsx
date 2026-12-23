import React, { useEffect, useState } from 'react';
import { keepSeen, lastSeen } from '../../../lib/lastSeen';
import { fetchMyPosition } from '../people.service';

/** Home, for a member who has joined but holds no position. A plain Member has the same title, so the database is asked. */
export const WaitingForPosition: React.FC<{ userId: string; onChoose: () => void }> = ({ userId, onChoose }) => {
  const [waiting, setWaiting] = useState(() => lastSeen<boolean>('no-position', userId) === true);
  useEffect(() => {
    let live = true;
    fetchMyPosition().then((position) => {
      if (!live) return;
      keepSeen('no-position', userId, position === null);
      setWaiting(position === null);
    }, () => undefined);
    return () => {
      live = false;
    };
  }, [userId]);
  if (!waiting) return null;
  return (
    <section aria-label="Your position" className="mb-6 rounded-2xl border border-zinc-200 bg-zinc-50 px-5 py-4 sm:px-6">
      <h2 className="text-[14px] font-semibold text-black">You have joined Craftly</h2>
      <p className="mt-1 text-[13px] leading-relaxed text-zinc-700">Choose the department you want to work in. Its chief then gives you a position, and your unit opens in Chat.</p>
      <button type="button" onClick={onChoose} className="mt-3 inline-flex h-10 cursor-pointer items-center rounded-lg bg-black px-4 text-[13px] font-semibold text-white hover:bg-zinc-800">Choose a department</button>
    </section>
  );
};
