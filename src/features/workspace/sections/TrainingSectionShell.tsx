import React from 'react';
import { CheckerDownloadLink } from '../components/CheckerDownloadLink';
import { PromptDownloadButton } from '../components/PromptDownloadButton';
import { usePromptUpdateStatus } from '../promptVersion.controller';
import { usePromptNotifyPermission } from '../promptNotify.controller';
import { usePromptReleaseHistory } from '../promptChangelog.controller';
import { usePromptPush } from '../promptPush.controller';
import { PromptUpdateNotice } from '../components/PromptUpdateNotice';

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
  const promptNotify = usePromptNotifyPermission();
  const releaseHistory = usePromptReleaseHistory(promptUpdate.activeHash);
  const push = usePromptPush(promptNotify.permission, false);
  const enableNotifications = async () => {
    if ((await promptNotify.enable()) === 'granted') await push.enable();
  };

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
            <div className="inline-flex items-center p-0.5 bg-paper rounded-lg border border-zinc-200 text-xs">
              <button
                type="button"
                onClick={() => onAdminViewModeChange('all')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  adminViewMode === 'all'
                    ? 'bg-ink text-white'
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
                    ? 'bg-ink text-white'
                    : 'text-zinc-600 hover:text-black'
                }`}
              >
                My Uploads
              </button>
            </div>
          )}

          {/* Phones download from the prompt notice below. */}
          <div className="hidden sm:flex sm:items-center sm:gap-2">
            <CheckerDownloadLink />
            <PromptDownloadButton
              hasUpdate={promptUpdate.hasUpdate}
              statusKind={promptUpdate.statusKind}
              shortVersionTag={promptUpdate.shortVersionTag}
              onDownloaded={promptUpdate.markPromptDownloaded}
            />
          </div>
        </div>
      </div>

      <PromptUpdateNotice
        hasUpdate={promptUpdate.hasUpdate}
        statusKind={promptUpdate.statusKind}
        activeHash={promptUpdate.activeHash}
        history={releaseHistory}
        shortVersionTag={promptUpdate.shortVersionTag}
        onDownloaded={promptUpdate.markPromptDownloaded}
        notifyPermission={promptNotify.permission}
        onEnableNotify={() => void enableNotifications()}
      />

      {/* Active Training Module Content */}
      <div className="space-y-7 min-w-0">{children}</div>
    </div>
  );
};
