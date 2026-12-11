import React from 'react';
import { Download } from 'lucide-react';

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

          <a
            href="/Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md"
            download="Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-200 bg-white hover:border-black hover:bg-[#FAFAFA] text-xs font-medium text-black whitespace-nowrap transition-colors"
            title="Download Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Prompt R12.1 (.md)</span>
          </a>
        </div>
      </div>

      {/* Active Training Module Content */}
      <div className="space-y-7 min-w-0">{children}</div>
    </div>
  );
};
