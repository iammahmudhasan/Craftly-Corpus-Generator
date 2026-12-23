import React from 'react';
import { Video } from 'lucide-react';

/** A meeting was started for this chat: a card with the way in. */
export const MeetingLine: React.FC<{ id: string; meeting: { title: string; code: string }; by: string }> = ({ id, meeting, by }) => (
  <div id={`message-${id}`} className="mx-auto my-2 flex w-full max-w-sm items-center gap-3 rounded-2xl border border-zinc-200 bg-white p-3">
    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-zinc-100 text-black"><Video className="h-5 w-5" aria-hidden="true" /></span>
    <span className="min-w-0 flex-1">
      <span className="block truncate text-[14px] font-semibold text-black">{meeting.title}</span>
      <span className="block truncate text-[12.5px] text-zinc-600">{by} started a meeting</span>
    </span>
    <button type="button" onClick={() => (window.location.hash = `meetings/${meeting.code}`)} className="h-9 shrink-0 cursor-pointer rounded-lg bg-ink px-4 text-[13px] font-semibold text-white hover:bg-zinc-800">Open</button>
  </div>
);
