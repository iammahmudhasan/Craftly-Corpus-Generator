import React, { useId, useState } from 'react';
import { Bell, ChevronDown, Download, FileText } from 'lucide-react';
import { PROMPT_DOWNLOAD_FILENAME, PROMPT_DOWNLOAD_URL, PromptUpdateStatusKind } from '../promptVersion.model';
import type { PromptReleaseHistory as History } from '../promptChangelog.controller';
import type { PromptNotifyPermission } from '../promptNotify.service';
import type { PromptPushResult } from '../promptPush.controller';
import { PromptNotifyToggle } from './PromptNotifyToggle';
import { PromptReleaseHistory, PromptUpdateSteps, formatReleaseDate } from './PromptReleaseDetails';

export interface PromptUpdateNoticeProps {
  hasUpdate: boolean;
  statusKind: PromptUpdateStatusKind;
  activeHash: string;
  history: History;
  shortVersionTag: string;
  onDownloaded: () => void;
  notifyPermission: PromptNotifyPermission;
  onEnableNotify: () => void;
  push: PromptPushResult;
}

/**
 * Prompt status bar. Release notes stay collapsed until the contributor opens them;
 * the panel then slides open with the update history and next steps.
 */
export const PromptUpdateNotice: React.FC<PromptUpdateNoticeProps> = ({
  hasUpdate,
  statusKind,
  activeHash,
  history,
  shortVersionTag,
  onDownloaded,
  notifyPermission,
  onEnableNotify,
  push,
}) => {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const note = history.current;
  const released = formatReleaseDate(note?.date);
  const meta = [shortVersionTag && `Version ${shortVersionTag}`, released && `Released ${released}`].filter(Boolean).join(' · ');
  const title = hasUpdate
    ? statusKind === 'updated'
      ? 'A new prompt is available'
      : 'Download the Corpus Generator prompt'
    : 'You have the latest prompt';

  return (
    <section
      className={`overflow-hidden rounded-xl border bg-white transition-shadow ${
        hasUpdate ? 'border-amber-200 shadow-sm' : 'border-zinc-200'
      }`}
    >
      <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-5">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {hasUpdate ? (
            <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-60 motion-reduce:animate-none" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-amber-500" />
            </span>
          ) : (
            <FileText className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
          )}
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold text-black" role={hasUpdate ? 'status' : undefined}>
              {title}
            </p>
            {meta && <p className="truncate text-[11px] text-zinc-500">{meta}</p>}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {notifyPermission === 'default' && (
            <button
              type="button"
              onClick={onEnableNotify}
              title="Get notified about prompt updates"
              aria-label="Enable prompt update notifications"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 text-zinc-600 transition-colors hover:border-zinc-400 hover:text-black cursor-pointer"
            >
              <Bell className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls={panelId}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-400 hover:text-black cursor-pointer"
          >
            What’s new
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform duration-300 ease-out motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>
          <a
            href={PROMPT_DOWNLOAD_URL}
            download={PROMPT_DOWNLOAD_FILENAME}
            onClick={onDownloaded}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
              hasUpdate
                ? 'bg-[#09090B] text-white hover:bg-zinc-800'
                : 'border border-zinc-200 text-zinc-700 hover:border-zinc-400 hover:text-black sm:hidden'
            }`}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download
          </a>
        </div>
      </div>

      <div
        id={panelId}
        inert={!open}
        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none ${
          open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
        }`}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="grid gap-8 border-t border-zinc-200 px-4 py-5 sm:px-5 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <PromptReleaseHistory notes={history.notes} activeHash={activeHash} />
            <PromptUpdateSteps />
          </div>
          <div className="border-t border-zinc-200 bg-zinc-50/70 px-4 py-3.5 sm:px-5">
            <PromptNotifyToggle permission={notifyPermission} onEnable={onEnableNotify} push={push} />
          </div>
        </div>
      </div>
    </section>
  );
};
