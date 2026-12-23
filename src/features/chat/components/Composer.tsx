import React, { useLayoutEffect, useRef, useState } from 'react';
import { ArrowUp, LoaderCircle, Mic, X } from 'lucide-react';
import { inShort } from '../chat.model';
import type { ShownMessage } from '../chat.types';
import type { ReadyFile } from '../files/prepare';
import type { StagedFiles } from '../files/staged.controller';
import { canRecord } from '../files/recorder.controller';
import { AttachButtons, StagedStrip } from './StagedFiles';
import { VoiceRecorder } from './VoiceRecorder';

interface ComposerProps {
  draft: string;
  onDraft: (text: string) => void;
  replyTo: ShownMessage | null;
  onCancelReply: () => void;
  staged: StagedFiles;
  /** `files` instead of the chosen ones: a voice message goes by itself. */
  onSend: (text: string, files?: ReadyFile[]) => void;
}

/** Enter sends on a computer and starts a new line on a phone. */
export const Composer: React.FC<ComposerProps> = ({ draft, onDraft, replyTo, onCancelReply, staged, onSend }) => {
  const [recording, setRecording] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 136)}px`;
  }, [draft]);
  useLayoutEffect(() => {
    if (replyTo) field.current?.focus();
  }, [replyTo]);
  const text = draft.trim();
  const some = Boolean(text) || staged.files.length > 0;
  const send = () => {
    if (!some || staged.busy) return;
    onSend(text);
    field.current?.focus();
  };
  return (
    <form
      className="shrink-0 border-t border-zinc-200 bg-white px-3 pb-[max(0.625rem,env(safe-area-inset-bottom))] pt-2.5 sm:px-4 lg:pb-3"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <div className="rounded-2xl border border-transparent bg-[#F4F4F6] p-2 transition-colors focus-within:border-zinc-300">
        {replyTo && (
          <div className="mb-2 flex items-center gap-2 rounded-lg border-l-[3px] border-violet-600 bg-white py-1.5 pl-3 pr-1 text-[13px]">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-black">{replyTo.sender_name}</span>
              <span className="block truncate text-zinc-600">{inShort(replyTo.body, replyTo.files)}</span>
            </span>
            <button type="button" onClick={onCancelReply} aria-label="Cancel reply" className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full text-zinc-600 hover:bg-zinc-100"><X className="h-4 w-4" /></button>
          </div>
        )}
        <StagedStrip staged={staged} />
        {recording ? (
          <VoiceRecorder
            onClose={() => setRecording(false)}
            onSend={(voice) => {
              setRecording(false);
              onSend('', [voice]);
            }}
          />
        ) : (
          <>
            <textarea
              ref={field}
              rows={1}
              value={draft}
              maxLength={4000}
              onChange={(e) => onDraft(e.target.value)}
              onPaste={(e) => {
                if (!e.clipboardData.files.length || e.clipboardData.types.includes('text/plain')) return;
                e.preventDefault();
                staged.add([...e.clipboardData.files]);
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || window.matchMedia('(pointer: coarse)').matches) return;
                e.preventDefault();
                send();
              }}
              placeholder={staged.files.length ? 'Add a caption' : 'Write a message'}
              aria-label="Write a message"
              className="block w-full resize-none bg-transparent px-1.5 pb-1 pt-1.5 text-base leading-6 text-black placeholder:text-zinc-500 focus:outline-none sm:text-[15px]"
            />
            <div className="flex items-center">
              <span className="-ml-1 flex flex-1"><AttachButtons onFiles={staged.add} /></span>
              {!some && !staged.busy && canRecord() && (
                <button type="button" onClick={() => setRecording(true)} aria-label="Record a voice message" title="Voice message" className="mr-1 grid h-10 w-10 cursor-pointer place-items-center rounded-lg text-zinc-700 hover:bg-zinc-200 hover:text-black"><Mic className="h-5 w-5" aria-hidden="true" /></button>
              )}
              <button type="submit" disabled={!some || staged.busy} aria-label="Send message" onMouseDown={(e) => e.preventDefault()} className="grid h-10 w-12 shrink-0 cursor-pointer place-items-center rounded-xl bg-[#09090B] text-white transition-transform duration-150 enabled:hover:bg-zinc-800 enabled:active:scale-90 disabled:cursor-default">
                {staged.busy ? <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" /> : <ArrowUp className="h-5 w-5" aria-hidden="true" />}
              </button>
            </div>
          </>
        )}
      </div>
    </form>
  );
};
