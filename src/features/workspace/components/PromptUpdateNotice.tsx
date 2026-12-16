import React from 'react';
import { Download } from 'lucide-react';
import { PROMPT_DOWNLOAD_FILENAME, PROMPT_DOWNLOAD_URL, PromptUpdateStatusKind } from '../promptVersion.model';
import { PROMPT_UPDATE_STEPS } from '../promptRelease.constants';
import type { PromptReleaseNote } from '../promptChangelog.model';
import type { PromptPushResult } from '../promptPush.controller';
import type { PromptNotifyPermission } from '../promptNotify.service';
import { PromptNotifyToggle } from './PromptNotifyToggle';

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

/** Prompt update banner: what changed, what to do next, download, and notification opt-in. */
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
  const versionLabel = shortVersionTag ? `v·${shortVersionTag}` : 'latest';

  if (!hasUpdate) {
    return (
      <details className="rounded-xl border border-zinc-200 bg-[#FAFAFA] px-4 py-3 text-xs">
        <summary className="cursor-pointer font-semibold text-black">
          {note ? `${note.title} — কী বদলেছে ও কী করতে হবে` : 'Prompt আপডেট হলে কী করতে হবে'}
        </summary>
        <NoticeBody note={note} />
        <div className="mt-3">
          <PromptNotifyToggle permission={notifyPermission} onEnable={onEnableNotify} push={push} />
        </div>
      </details>
    );
  }

  return (
    <div role="status" className="rounded-xl border border-amber-300 bg-amber-50/75 px-4 py-3 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="mt-1 relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-500 opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-black">
              {statusKind === 'updated'
                ? `${note?.title ?? 'Prompt R12.1 (.md) updated'} (${versionLabel})`
                : `New Prompt R12.1 (.md) ready (${versionLabel})`}
            </p>
            <p className="mt-0.5 text-[11px] text-zinc-700 leading-relaxed">
              পরের batch বানানোর আগে নতুন <span className="font-mono">{PROMPT_DOWNLOAD_FILENAME}</span> download করুন,
              যাতে upload-এ কোনো error না আসে।
            </p>
          </div>
        </div>
        <a
          href={PROMPT_DOWNLOAD_URL}
          download={PROMPT_DOWNLOAD_FILENAME}
          onClick={onDownloaded}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 whitespace-nowrap transition-colors shrink-0 self-start sm:self-center"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>Download New Prompt</span>
        </a>
      </div>
      <NoticeBody note={note} />
      <PromptNotifyToggle permission={notifyPermission} onEnable={onEnableNotify} push={push} />
    </div>
  );
};

const NoticeBody: React.FC<{ note: PromptReleaseNote | null }> = ({ note }) => (
  <div className="mt-2 grid gap-3 sm:grid-cols-2 text-[11px] leading-relaxed text-zinc-800">
    {note && (
      <div>
        <p className="font-semibold text-black">কী বদলেছে</p>
        <ul className="mt-1 list-disc pl-4 space-y-0.5">
          {note.changes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </div>
    )}
    <div>
      <p className="font-semibold text-black">আপনাকে যা করতে হবে</p>
      <ol className="mt-1 list-decimal pl-4 space-y-0.5">
        {PROMPT_UPDATE_STEPS.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
    </div>
  </div>
);
