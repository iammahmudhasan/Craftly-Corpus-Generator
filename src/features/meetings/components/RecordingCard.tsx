import React, { useEffect } from 'react';
import { Download, Film, Loader2, Trash2, X } from 'lucide-react';
import { clearProblem, deleteSaved, downloadAgain, findLeftOver, putAway, useRecording } from '../record/recorder.controller';

/** After a recording: it is being finished, it was downloaded, or what went wrong. On every page, since the meeting may be over. */
export const RecordingCard: React.FC<{ userId: string; inMeeting: boolean }> = ({ userId, inMeeting }) => {
  const { state, saved, problem } = useRecording();
  useEffect(() => {
    void findLeftOver(userId).catch((err: unknown) => console.warn('Left-over recordings:', err));
  }, [userId]);
  const name = saved[0];
  if (state !== 'saving' && !name && !problem) return null;
  const close = () => {
    clearProblem();
    if (name) putAway(name);
  };
  return (
    <div role="status" className={`theme-fixed fixed inset-x-3 z-[85] mx-auto max-w-md rounded-2xl border border-zinc-700 bg-ink p-4 text-white shadow-2xl sm:left-auto sm:right-6 sm:mx-0 sm:w-[400px] ${inMeeting ? 'top-[max(4.5rem,env(safe-area-inset-top))]' : 'bottom-[max(5.5rem,env(safe-area-inset-bottom))] sm:bottom-6'}`}>
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-zinc-800">{state === 'saving' ? <Loader2 className="h-5 w-5 motion-safe:animate-spin" aria-hidden="true" /> : <Film className="h-5 w-5" aria-hidden="true" />}</span>
        <div className="min-w-0 flex-1">
          <p className="text-[14.5px] font-semibold">{state === 'saving' ? 'Finishing the video…' : name ? 'The recording is in your downloads' : 'Recording'}</p>
          <p className="mt-0.5 break-words text-[13px] leading-relaxed text-zinc-300">{state === 'saving' ? 'It downloads by itself. Keep this page open.' : (problem ?? name?.replace('.part.mp4', '.mp4'))}</p>
        </div>
        {state !== 'saving' && <button type="button" onClick={close} aria-label="Close" className="-mr-1 -mt-1 grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-zinc-800"><X className="h-4 w-4" aria-hidden="true" /></button>}
      </div>
      {state !== 'saving' && name && (
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={() => downloadAgain(name)} className="flex h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-white text-[13.5px] font-semibold text-black hover:bg-zinc-200"><Download className="h-4 w-4" aria-hidden="true" />Download again</button>
          <button type="button" onClick={() => void deleteSaved(name)} title="Your download stays" className="flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-zinc-600 px-3 text-[13.5px] hover:border-white"><Trash2 className="h-4 w-4" aria-hidden="true" />Clear from browser</button>
        </div>
      )}
    </div>
  );
};
