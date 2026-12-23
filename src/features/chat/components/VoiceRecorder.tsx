import React from 'react';
import { Mic, Pause, Trash2 } from 'lucide-react';
import { seconds } from '../chat.model';
import type { ReadyFile } from '../files/prepare';
import { useRecorder } from '../files/recorder.controller';
import { SendIcon } from './SendIcon';
import { VoiceWave } from './VoiceWave';

/** In place of the message field while a voice message is recorded: the voice above, delete, pause and send below. */
export const VoiceRecorder: React.FC<{ onClose: () => void; onSend: (voice: ReadyFile) => void }> = ({ onClose, onSend }) => {
  const rec = useRecorder();
  const send = async () => {
    const voice = await rec.finish();
    if (voice) onSend(voice);
    else onClose();
  };
  const paused = rec.status === 'paused';
  const going = paused || rec.status === 'recording';
  return (
    <div role="group" aria-label="Voice message" className="animate-[chatRise_200ms_ease-out] px-1 pt-1 motion-reduce:animate-none">
      {rec.error ? (
        <p role="alert" className="flex min-h-12 items-center px-2 text-[14px] leading-snug text-red-700">{rec.error}</p>
      ) : (
        <div className="flex h-12 items-center gap-4 px-2">
          <span className="min-w-11 shrink-0 text-[20px] tabular-nums text-black" role="timer">{seconds(rec.seconds)}</span>
          <VoiceWave samples={rec.samples} clock={rec.clock} running={rec.status === 'recording' || rec.status === 'asking'} />
        </div>
      )}
      <div className="mt-3 flex items-center gap-2">
        <button type="button" onClick={onClose} aria-label="Delete the recording" title="Delete" className="grid h-[52px] w-[52px] shrink-0 cursor-pointer place-items-center rounded-full bg-red-50 text-red-600 transition-transform duration-150 hover:bg-red-100 active:scale-90"><Trash2 className="h-[22px] w-[22px]" aria-hidden="true" /></button>
        <button type="button" disabled={!going} onClick={() => rec.pause(!paused)} className="flex h-[52px] min-w-0 flex-1 cursor-pointer items-center justify-center gap-3 rounded-full bg-[#F4F4F6] text-[16px] font-medium text-black transition-colors enabled:hover:bg-zinc-200 disabled:cursor-default disabled:text-zinc-500">
          {paused ? <Mic className="h-5 w-5 text-red-600" aria-hidden="true" /> : <Pause className="h-5 w-5" aria-hidden="true" />}{paused ? 'Resume' : 'Pause'}
        </button>
        <button type="button" disabled={!going && rec.status !== 'done'} onClick={() => void send()} aria-label="Send voice message" className="grid h-[52px] w-[52px] shrink-0 cursor-pointer place-items-center rounded-full bg-[#09090B] text-white transition-transform duration-150 enabled:hover:bg-zinc-800 enabled:active:scale-90 disabled:cursor-default disabled:bg-zinc-300"><SendIcon /></button>
      </div>
    </div>
  );
};
