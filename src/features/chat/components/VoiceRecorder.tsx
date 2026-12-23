import React, { useRef } from 'react';
import { ArrowUp, Trash2 } from 'lucide-react';
import { seconds } from '../chat.model';
import type { ReadyFile } from '../files/prepare';
import { useRecorder } from '../files/recorder.controller';
import { VoiceWave } from './VoiceWave';

/** In place of the message field while a voice message is recorded. */
export const VoiceRecorder: React.FC<{ onClose: () => void; onSend: (voice: ReadyFile) => void }> = ({ onClose, onSend }) => {
  const rec = useRecorder();
  const send = async () => {
    const voice = await rec.finish();
    if (voice) onSend(voice);
    else onClose();
  };
  const halo = useRef<HTMLSpanElement>(null);
  const recording = rec.status === 'recording';
  return (
    <div role="group" aria-label="Voice message" className="animate-[chatRise_200ms_ease-out] motion-reduce:animate-none">
      {rec.error ? (
        <p role="alert" className="flex min-h-[34px] items-center px-1.5 text-[13.5px] leading-snug text-red-700">{rec.error}</p>
      ) : (
        <div className="flex h-[34px] items-center gap-3 px-1.5">
          <span className="relative grid h-3 w-3 shrink-0 place-items-center" aria-hidden="true">
            <span ref={halo} className={`absolute inset-0 rounded-full bg-red-600/25 ${recording ? '' : 'opacity-0'}`} />
            <span className={`h-2.5 w-2.5 rounded-full ${recording ? 'bg-red-600' : 'bg-zinc-400'}`} />
          </span>
          <span className="w-11 shrink-0 text-[17px] font-semibold tabular-nums text-black" role="timer">{seconds(rec.seconds)}</span>
          <VoiceWave samples={rec.samples} running={rec.status !== 'done'} halo={halo} />
        </div>
      )}
      <div className="flex items-center">
        <button type="button" onClick={onClose} aria-label="Delete the recording" className="-ml-1 flex h-10 cursor-pointer items-center gap-2 rounded-lg px-2.5 text-[14px] font-medium text-zinc-700 hover:bg-zinc-200 hover:text-black"><Trash2 className="h-[18px] w-[18px]" aria-hidden="true" />Cancel</button>
        <span className="flex-1" />
        <button type="button" disabled={!recording && rec.status !== 'done'} onClick={() => void send()} aria-label="Send voice message" className="grid h-10 w-12 shrink-0 cursor-pointer place-items-center rounded-xl bg-[#09090B] text-white transition-transform duration-150 enabled:hover:bg-zinc-800 enabled:active:scale-90 disabled:cursor-default disabled:bg-zinc-300"><ArrowUp className="h-5 w-5" aria-hidden="true" /></button>
      </div>
    </div>
  );
};
