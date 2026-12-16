import React from 'react';
import { ChevronDown, Download, FileText } from 'lucide-react';
import { PROMPT_DOWNLOAD_FILENAME, PROMPT_DOWNLOAD_URL, PromptUpdateStatusKind } from '../promptVersion.model';
import type { PromptReleaseNote } from '../promptChangelog.model';
import type { PromptNotifyPermission } from '../promptNotify.service';
import type { PromptPushResult } from '../promptPush.controller';
import { PromptNotifyToggle } from './PromptNotifyToggle';
import { PromptReleaseDetails, formatReleaseDate } from './PromptReleaseDetails';

export interface PromptUpdateNoticeProps {
  hasUpdate: boolean;
  statusKind: PromptUpdateStatusKind;
  note: PromptReleaseNote | null;
  shortVersionTag: string;
  onDownloaded: () => void;
  notifyPermission: PromptNotifyPermission;
  onEnableNotify: () => void;
  push: PromptPushResult;
}

/** Prompt update notice: what changed, what to do next, download, and notification settings. */
export const PromptUpdateNotice: React.FC<PromptUpdateNoticeProps> = ({
  hasUpdate,
  statusKind,
  note,
  shortVersionTag,
  onDownloaded,
  notifyPermission,
  onEnableNotify,
  push,
}) => {
  const released = formatReleaseDate(note?.date);
  const meta = [shortVersionTag && `Version ${shortVersionTag}`, released && `Released ${released}`].filter(Boolean).join(' · ');
  const footer = (
    <div className="border-t border-zinc-200 bg-zinc-50/70 px-5 py-3.5">
      <PromptNotifyToggle permission={notifyPermission} onEnable={onEnableNotify} push={push} />
    </div>
  );

  if (!hasUpdate) {
    return (
      <details className="group overflow-hidden rounded-xl border border-zinc-200 bg-white">
        <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-3.5 [&::-webkit-details-marker]:hidden">
          <FileText className="h-4 w-4 shrink-0 text-zinc-500" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-black">{note?.title ?? 'Corpus Generator prompt'}</p>
            {meta && <p className="text-[11px] text-zinc-500">{meta}</p>}
          </div>
          <span className="hidden rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 sm:inline">
            Up to date
          </span>
          <span className="text-[12px] font-medium text-zinc-600">Release notes</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-zinc-500 transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="border-t border-zinc-200 px-5 py-5">
          <PromptReleaseDetails note={note} />
        </div>
        {footer}
      </details>
    );
  }

  return (
    <section role="status" className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
      <div className="flex flex-col gap-4 border-b border-zinc-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 inline-flex shrink-0 items-center gap-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
            {statusKind === 'updated' ? 'Updated' : 'New'}
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-black">
              {statusKind === 'updated' ? note?.title ?? 'The prompt has been updated' : 'Download the Corpus Generator prompt'}
            </h2>
            <p className="mt-0.5 text-[12px] text-zinc-500">
              {meta ? `${meta} · ` : ''}Download it before your next batch to avoid upload errors.
            </p>
          </div>
        </div>
        <a
          href={PROMPT_DOWNLOAD_URL}
          download={PROMPT_DOWNLOAD_FILENAME}
          onClick={onDownloaded}
          className="inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-lg bg-[#09090B] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-zinc-800 sm:self-center"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Download prompt
        </a>
      </div>
      <div className="px-5 py-5">
        <PromptReleaseDetails note={note} />
      </div>
      {footer}
    </section>
  );
};
