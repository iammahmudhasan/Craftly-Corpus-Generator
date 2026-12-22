import React from 'react';
import { SendHorizontal, Trash2 } from 'lucide-react';
import { seconds } from '../chat.model';
import type { ReadyFile } from '../files/prepare';
import { useRecorder } from '../files/recorder.controller';

/** In place of the message field while a voice message is recorded. */
export const VoiceRecorder: React.FC<{ onClose: () => void; onSend: (voice: ReadyFile) => void }> = ({ onClose, onSend }) => {
  const rec = useRecorder();
  const send = async () => {
    const voice = await rec.finish();
    if (voice) onSend(voice);
    else onClose();
  };
  return (
    <div className="flex h-11 items-center gap-2" role="group" aria-label="Voice message">
      <button type="button" onClick={onClose} aria-label="Delete the recording" className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full text-red-700 hover:bg-white"><Trash2 className="h-5 w-5" aria-hidden="true" /></button>
      {rec.error ? (
        <p role="alert" className="min-w-0 flex-1 text-[13px] leading-snug text-red-700">{rec.error}</p>
      ) : (
        <div className="flex h-11 min-w-0 flex-1 items-center gap-3 rounded-3xl bg-white px-4">
          <span className={`h-2.5 w-2.5 shrink-0 rounded-full bg-red-600 ${rec.status === 'recording' ? 'animate-pulse motion-reduce:animate-none' : 'opacity-30'}`} aria-hidden="true" />
          <span className="w-10 shrink-0 text-[15px] tabular-nums text-black" role="timer">{seconds(rec.seconds)}</span>
          <span className="flex h-6 min-w-0 flex-1 items-center justify-end gap-[2px] overflow-hidden" aria-hidden="true">
            {rec.recent.map((level, i) => <span key={i} className="w-[3px] shrink-0 rounded-full bg-zinc-500" style={{ height: `${Math.max(3, Math.min(24, level * 160))}px` }} />)}
          </span>
        </div>
      )}
      <button type="button" disabled={rec.status !== 'recording' && rec.status !== 'done'} onClick={() => void send()} aria-label="Send voice message" className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full bg-green-700 text-white hover:bg-green-800 disabled:cursor-default disabled:bg-zinc-300"><SendHorizontal className="h-5 w-5" aria-hidden="true" /></button>
    </div>
  );
};
