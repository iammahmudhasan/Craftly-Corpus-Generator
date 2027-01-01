import React, { useState } from 'react';
import { ChevronDown, FileText, Wrench } from 'lucide-react';
import { EXHIBIT_PREVIEW_CHARS } from '../review.constants';
import { guidanceForTask } from '../review.rubric';
import type { ReviewCase, ReviewExhibit, ReviewHighlight, ReviewMessage } from '../review.types';
import { HighlightableText } from './HighlightableText';
import { QuoteCheckSection } from './QuoteCheckSection';

interface HighlightProps {
  highlights: readonly ReviewHighlight[];
  onFlag?: (messageIndex: number, quote: string) => void;
}

const ROLE_STYLE: Record<string, { label: string; box: string }> = {
  system: { label: 'System', box: 'bg-zinc-50 text-zinc-600 border-dashed' },
  user: { label: 'User', box: 'bg-white' },
  assistant: { label: 'Assistant', box: 'bg-zinc-50' },
  tool: { label: 'Tool result', box: 'bg-paper font-mono text-[12px] text-zinc-700' },
};

const Chip: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <span className={`rounded-full bg-zinc-100 px-2.5 py-1 text-[11px] font-medium text-zinc-700 ${className}`}>{children}</span>
);

const MessageBlock: React.FC<{ message: ReviewMessage; index: number } & HighlightProps> = ({ message, index, highlights, onFlag }) => {
  const style = ROLE_STYLE[message.role] ?? { label: message.role, box: 'bg-white' };
  return (
    <div className={`rounded-xl border border-zinc-200 px-3.5 py-3 ${style.box}`}>
      <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-500">{style.label}</p>
      {message.content && (
        <HighlightableText
          text={message.content}
          messageIndex={index}
          highlights={highlights}
          onFlag={onFlag}
          className="whitespace-pre-wrap break-words text-[13px] leading-relaxed"
        />
      )}
      {message.toolCalls.map((call, i) => (
        <div key={i} className="mt-2 rounded-lg bg-zinc-900 px-3 py-2 font-mono text-[11.5px] text-zinc-100">
          <span className="inline-flex items-center gap-1.5 text-emerald-300">
            <Wrench className="h-3 w-3" />
            {call.name || 'tool'}
          </span>
          <pre className="mt-1 whitespace-pre-wrap break-all text-zinc-300">{call.args}</pre>
        </div>
      ))}
    </div>
  );
};

const ExhibitBlock: React.FC<{ exhibit: ReviewExhibit }> = ({ exhibit }) => {
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(false);
  const text = exhibit.text ?? '';
  const long = text.length > EXHIBIT_PREVIEW_CHARS;
  return (
    <div className="rounded-xl border border-zinc-200">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left cursor-pointer"
      >
        <FileText className="h-4 w-4 shrink-0 text-zinc-500" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold text-black">
            {exhibit.id}
            {exhibit.title && <span className="font-normal text-zinc-500"> · {exhibit.title}</span>}
          </span>
          <span className="block truncate text-[11px] text-zinc-500">
            {exhibit.text === null ? 'File not found in archive' : `${text.length.toLocaleString()} characters`}
          </span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-zinc-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && exhibit.text !== null && (
        <div className="border-t border-zinc-100 px-3.5 py-3">
          <pre tabIndex={0} className="max-h-[420px] overflow-auto whitespace-pre-wrap break-words font-mono text-[11.5px] leading-relaxed text-zinc-700">
            {full || !long ? text : `${text.slice(0, EXHIBIT_PREVIEW_CHARS)}…`}
          </pre>
          {long && (
            <button
              type="button"
              onClick={() => setFull((f) => !f)}
              className="mt-2 text-[12px] font-semibold text-black underline underline-offset-2 cursor-pointer"
            >
              {full ? 'Show less' : 'Show full exhibit'}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

/**
 * Read-only view of one case: metadata, task guidance, the conversation, exhibits and the
 * expected answer. Selecting text in a message or the answer lets the reviewer flag it.
 */
export const ReviewCaseViewer: React.FC<{ reviewCase: ReviewCase; gateFlags?: readonly string[] } & HighlightProps> = ({ reviewCase, gateFlags, highlights, onFlag }) => {
  const guidance = guidanceForTask(reviewCase.task);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Chip className="bg-black text-white">{reviewCase.task}</Chip>
        <Chip>Lang: {reviewCase.language}</Chip>
        <Chip>Difficulty: {reviewCase.difficulty}</Chip>
        <span className="ml-auto font-mono text-[11px] text-zinc-500">{reviewCase.caseId}</span>
      </div>

      {guidance && (
        <p className="rounded-xl bg-sky-50 px-3.5 py-2.5 text-[12.5px] leading-snug text-sky-900">
          <span className="font-semibold">Check first: </span>
          {guidance}
        </p>
      )}
      {onFlag && <p className="text-[11.5px] text-zinc-500">Select text in any message to flag the exact passage that is wrong.</p>}

      <section aria-label="Conversation" className="space-y-2.5">
        {reviewCase.messages.map((m, i) => (
          <MessageBlock key={i} message={m} index={i} highlights={highlights} onFlag={onFlag} />
        ))}
      </section>

      {reviewCase.answer && (
        <section className="rounded-xl border border-emerald-200 bg-emerald-50/50 px-3.5 py-3">
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-700">Expected answer</p>
          <HighlightableText
            text={reviewCase.answer}
            messageIndex={-1}
            highlights={highlights}
            onFlag={onFlag}
            className="whitespace-pre-wrap break-words text-[13px] text-black"
          />
        </section>
      )}

      <QuoteCheckSection checks={reviewCase.quoteChecks ?? []} gateFlags={gateFlags} />

      {reviewCase.exhibits.length > 0 && (
        <section aria-label="Exhibits" className="space-y-2">
          <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
            Exhibits ({reviewCase.exhibits.length})
          </h4>
          {reviewCase.exhibits.map((ex, i) => (
            <ExhibitBlock key={`${ex.id}-${i}`} exhibit={ex} />
          ))}
        </section>
      )}
    </div>
  );
};
