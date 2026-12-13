import React from 'react';
import { Download } from 'lucide-react';
import { PromptDownloadButton } from '../components/PromptDownloadButton';
import { usePromptUpdateStatus } from '../promptVersion.controller';
import { PROMPT_DOWNLOAD_FILENAME, PROMPT_DOWNLOAD_URL } from '../promptVersion.model';

export interface TrainingSectionShellProps {
  isAdmin: boolean;
  isResolvingProfile: boolean;
  adminViewMode: 'all' | 'mine';
  onAdminViewModeChange: (mode: 'all' | 'mine') => void;
  children: React.ReactNode;
}

export const TrainingSectionShell: React.FC<TrainingSectionShellProps> = ({
  isAdmin,
  isResolvingProfile,
  adminViewMode,
  onAdminViewModeChange,
  children,
}) => {
  const promptUpdate = usePromptUpdateStatus();

  return (
    <div className="space-y-6 min-w-0">
      {/* Training Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-zinc-200 pb-5">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-black">
            Data Generation
          </h1>
          <p className="mt-1 text-[13px] text-zinc-500">
            Prepare r12.1-zip/1 corpus archives (10–100 cases/zip) and monitor live team mix progress.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!isResolvingProfile && isAdmin && (
            <div className="inline-flex items-center p-0.5 bg-[#F7F7F7] rounded-lg border border-zinc-200 text-xs">
              <button
                type="button"
                onClick={() => onAdminViewModeChange('all')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  adminViewMode === 'all'
                    ? 'bg-[#09090B] text-white'
                    : 'text-zinc-600 hover:text-black'
                }`}
              >
                All Uploads
              </button>
              <button
                type="button"
                onClick={() => onAdminViewModeChange('mine')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  adminViewMode === 'mine'
                    ? 'bg-[#09090B] text-white'
                    : 'text-zinc-600 hover:text-black'
                }`}
              >
                My Uploads
              </button>
            </div>
          )}

          <PromptDownloadButton
            hasUpdate={promptUpdate.hasUpdate}
            statusKind={promptUpdate.statusKind}
            shortVersionTag={promptUpdate.shortVersionTag}
            onDownloaded={promptUpdate.markPromptDownloaded}
          />
        </div>
      </div>

      {promptUpdate.hasUpdate && (
        <div
          role="status"
          className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50/75 px-4 py-3"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="mt-1 relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-500 opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-black">
                {promptUpdate.statusKind === 'updated'
                  ? `Prompt R12.1 (.md) updated (${promptUpdate.shortVersionTag ? `v·${promptUpdate.shortVersionTag}` : 'latest'})`
                  : `New Prompt R12.1 (.md) ready (${promptUpdate.shortVersionTag ? `v·${promptUpdate.shortVersionTag}` : 'latest'})`}
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-700 leading-relaxed">
                Download the latest{' '}
                <span className="font-mono">Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md</span> before generating your next
                batch so uploads pass all validation checks.
              </p>
            </div>
          </div>

          <a
            href={PROMPT_DOWNLOAD_URL}
            download={PROMPT_DOWNLOAD_FILENAME}
            onClick={promptUpdate.markPromptDownloaded}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 whitespace-nowrap transition-colors shrink-0 self-start sm:self-center"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Download New Prompt</span>
          </a>
        </div>
      )}

      {/* Active Training Module Content */}
      <div className="space-y-7 min-w-0">{children}</div>
    </div>
  );
};
