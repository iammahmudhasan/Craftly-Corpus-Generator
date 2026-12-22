import React, { useEffect, useState } from 'react';
import { fetchMyPosition } from '../people.service';

/** Home, for a member who has joined but holds no position. A plain Member has the same title, so the database is asked. */
export const WaitingForPosition: React.FC = () => {
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    let live = true;
    fetchMyPosition().then((position) => live && setWaiting(position === null), () => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (!waiting) return null;
  return (
    <section aria-label="Your position" className="mb-6 rounded-2xl border border-zinc-200 bg-zinc-50 px-5 py-4 sm:px-6">
      <h2 className="text-[14px] font-semibold text-black">You have joined Craftly</h2>
      <p className="mt-1 text-[13px] leading-relaxed text-zinc-700">The CEO will give you a position. You get a notification then, and your unit opens in Chat.</p>
    </section>
  );
};
