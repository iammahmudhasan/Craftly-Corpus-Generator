import React, { useLayoutEffect, useRef, useState } from 'react';
import { Check, LoaderCircle, Mic, Smile, X } from 'lucide-react';
import { inShort } from '../chat.model';
import { callingAt } from '../chat.text';
import type { ChatPerson, ShownMessage } from '../chat.types';
import type { MessageExtra } from '../crypto/extra';
import type { ReadyFile } from '../files/prepare';
import type { StagedFiles } from '../files/staged.controller';
import { canRecord } from '../files/recorder.controller';
import { useAttach, type Tool } from './AttachSheet';
import { EmojiPanel } from './EmojiPanel';
import { MentionList } from './MentionList';
import { SendIcon } from './SendIcon';
import { StagedStrip } from './StagedFiles';
import { VoiceRecorder } from './VoiceRecorder';

interface ComposerProps {
  draft: string;
  onDraft: (text: string) => void;
  replyTo: ShownMessage | null;
  onCancelReply: () => void;
  /** The message whose text is being changed; the draft is its text. */
  editing: ShownMessage | null;
  onCancelEdit: () => void;
  staged: StagedFiles;
  /** Who can be called with an @: nobody in a private chat. */
  people: ChatPerson[];
  onTyping: () => void;
  onTool: (tool: Tool) => void;
  /** `files` instead of the chosen ones: a voice message goes by itself. */
  onSend: (text: string, files?: ReadyFile[], mentions?: MessageExtra['mentions']) => void;
}

const ROUND = 'grid h-[52px] w-[52px] shrink-0 cursor-pointer place-items-center rounded-full bg-ink text-white transition-transform duration-150 enabled:hover:bg-zinc-800 enabled:active:scale-90 disabled:cursor-default';

/** Enter sends on a computer and starts a new line on a phone. */
export const Composer: React.FC<ComposerProps> = ({ draft, onDraft, replyTo, onCancelReply, editing, onCancelEdit, staged, people, onTyping, onTool, onSend }) => {
  const [recording, setRecording] = useState(false);
  const [emoji, setEmoji] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const attach = useAttach(attaching, (open) => {
    setAttaching(open);
    if (open) setEmoji(false);
  }, staged.add, onTool);
  const field = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState(0);
  const [chosen, setChosen] = useState(0);
  const calling = people.length ? callingAt(draft, Math.min(caret, draft.length)) : null;
  const found = calling === null ? [] : people.filter((p) => p.name.toLowerCase().split(' ').some((_, i, words) => words.slice(i).join(' ').startsWith(calling.toLowerCase()))).slice(0, 6);
  const callNow = (person: ChatPerson) => {
    const from = caret - (calling?.length ?? 0) - 1;
    const next = `${draft.slice(0, from)}@${person.name} ${draft.slice(caret)}`.slice(0, 4000);
    const at = from + person.name.length + 2;
    onDraft(next);
    setCaret(at);
    setChosen(0);
    requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(at, at);
    });
  };
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 136)}px`;
  }, [draft]);
  useLayoutEffect(() => {
    if (replyTo || editing) field.current?.focus();
  }, [replyTo, editing]);
  const text = draft.trim();
  const some = Boolean(text) || staged.files.length > 0;
  const send = () => {
    if (!some || staged.busy) return;
    const mentions = people.filter((p) => text.includes(`@${p.name}`)).slice(0, 50).map(({ id, name }) => ({ id, name }));
    onSend(text, undefined, mentions.length ? mentions : undefined);
    setEmoji(false);
    field.current?.focus();
  };
  const insert = (sign: string) => {
    const el = field.current;
    const [from, to] = el ? [el.selectionStart, el.selectionEnd] : [draft.length, draft.length];
    onDraft(`${draft.slice(0, from)}${sign}${draft.slice(to)}`.slice(0, 4000));
    requestAnimationFrame(() => el?.setSelectionRange(from + sign.length, from + sign.length));
  };
  return (
    <form
      className="relative shrink-0 border-t border-zinc-200 bg-white px-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 sm:px-4 lg:pb-3"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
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
          {found.length > 0 && <MentionList people={found} chosen={chosen % found.length} onPick={callNow} />}
          {emoji && <EmojiPanel onPick={insert} onClose={() => setEmoji(false)} />}
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1 rounded-[26px] bg-field p-1 ring-zinc-300 transition-shadow focus-within:ring-1">
              {editing && (
                <div className="mb-1 flex items-center gap-2 rounded-[22px] bg-white py-1.5 pl-3 pr-1 text-[13px]">
                  <span className="min-w-0 flex-1 border-l-[3px] border-violet-600 pl-2.5"><span className="block font-semibold text-black">Edit message</span><span className="block truncate text-zinc-600">{editing.body}</span></span>
                  <button type="button" onClick={onCancelEdit} aria-label="Cancel editing" className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full text-zinc-600 hover:bg-zinc-100"><X className="h-4 w-4" /></button>
                </div>
              )}
              {replyTo && (
                <div className="mb-1 flex items-center gap-2 rounded-[22px] bg-white py-1.5 pl-3 pr-1 text-[13px]">
                  <span className="min-w-0 flex-1 border-l-[3px] border-violet-600 pl-2.5">
                    <span className="block truncate font-semibold text-black">{replyTo.sender_name}</span>
                    <span className="block truncate text-zinc-600">{inShort(replyTo.body, replyTo.files, replyTo.extra)}</span>
                  </span>
                  <button type="button" onClick={onCancelReply} aria-label="Cancel reply" className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full text-zinc-600 hover:bg-zinc-100"><X className="h-4 w-4" /></button>
                </div>
              )}
              {(staged.files.length > 0 || staged.busy || staged.error) && <div className="px-2 pt-2"><StagedStrip staged={staged} /></div>}
              <div className="flex items-end">
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => {
                  setAttaching(false);
                  setEmoji(!emoji);
                }} aria-label="Emoji" aria-expanded={emoji} className={`grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full hover:text-black ${emoji ? 'text-black' : 'text-zinc-600'}`}><Smile className="h-[23px] w-[23px]" aria-hidden="true" /></button>
                <textarea
                  ref={field}
                  rows={1}
                  value={draft}
                  maxLength={4000}
                  onChange={(e) => {
                    onDraft(e.target.value);
                    setCaret(e.target.selectionStart);
                    setChosen(0);
                    if (e.target.value) onTyping();
                  }}
                  onFocus={() => setAttaching(false)}
                  onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
                  onPaste={(e) => {
                    if (!e.clipboardData.files.length || e.clipboardData.types.includes('text/plain')) return;
                    e.preventDefault();
                    staged.add([...e.clipboardData.files]);
                  }}
                  onKeyDown={(e) => {
                    if (found.length && ['ArrowDown', 'ArrowUp', 'Enter', 'Tab'].includes(e.key) && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      if (e.key === 'ArrowDown') setChosen((n) => n + 1);
                      else if (e.key === 'ArrowUp') setChosen((n) => n + found.length - 1);
                      else callNow(found[chosen % found.length]);
                      return;
                    }
                    if (e.key === 'Escape' && editing) return onCancelEdit();
                    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || window.matchMedia('(pointer: coarse)').matches) return;
                    e.preventDefault();
                    send();
                  }}
                  placeholder={staged.files.length ? 'Add a caption' : 'Message'}
                  aria-label="Write a message"
                  className="block min-w-0 flex-1 resize-none bg-transparent py-2.5 text-[17px] leading-6 text-black placeholder:text-zinc-500 focus:outline-none sm:text-[15px]"
                />
                {!editing && attach.buttons}
              </div>
            </div>
            {!some && !editing && !staged.busy && canRecord() ? (
              <button type="button" onClick={() => {
                setEmoji(false);
                setRecording(true);
              }} aria-label="Record a voice message" title="Voice message" className={ROUND}><Mic className="h-[23px] w-[23px]" aria-hidden="true" /></button>
            ) : (
              <button type="submit" disabled={!some || staged.busy} aria-label={editing ? 'Save the change' : 'Send message'} onMouseDown={(e) => e.preventDefault()} className={ROUND}>
                {staged.busy ? <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" /> : editing ? <Check className="h-6 w-6" aria-hidden="true" /> : <SendIcon />}
              </button>
            )}
          </div>
          {!editing && attach.sheet}
        </>
      )}
    </form>
  );
};
