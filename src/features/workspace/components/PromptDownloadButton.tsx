import React from 'react';
import { Download } from 'lucide-react';
import {
  PROMPT_DOWNLOAD_FILENAME,
  PROMPT_DOWNLOAD_URL,
  PromptUpdateStatusKind,
} from '../promptVersion.model';

export interface PromptDownloadButtonProps {
  hasUpdate: boolean;
  statusKind: PromptUpdateStatusKind;
  shortVersionTag?: string;
  onDownloaded: () => void;
  label?: string;
  variant?: 'outline' | 'solid';
}

/** Prompt R12.1 (.md) download button with live update dot and status pill. */
export const PromptDownloadButton: React.FC<PromptDownloadButtonProps> = ({
  hasUpdate,
  statusKind,
  shortVersionTag,
  onDownloaded,
  label = 'Prompt R12.1 (.md)',
  variant = 'outline',
}) => {
  const pillText = statusKind === 'updated' ? 'Updated' : 'New';
  const baseClass =
    variant === 'solid'
      ? hasUpdate
        ? 'bg-[#09090B] text-white ring-2 ring-amber-400/80 hover:bg-zinc-800'
        : 'bg-[#09090B] text-white hover:bg-zinc-800'
      : hasUpdate
        ? 'border-amber-500 bg-amber-50/75 hover:border-black hover:bg-amber-50 text-black'
        : 'border-zinc-200 bg-white hover:border-black hover:bg-[#FAFAFA] text-black';

  return (
    <a
      href={PROMPT_DOWNLOAD_URL}
      download={PROMPT_DOWNLOAD_FILENAME}
      onClick={onDownloaded}
      className={`relative inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors ${
        variant === 'solid' ? 'border-transparent px-4 font-semibold ' : ''
      }${baseClass}`}
      title={
        hasUpdate
          ? `New update available (${shortVersionTag || 'latest'}) — click to download ${PROMPT_DOWNLOAD_FILENAME}`
          : `Download ${PROMPT_DOWNLOAD_FILENAME}`
      }
      aria-label={hasUpdate ? `${label} (${pillText} prompt update available)` : label}
    >
      {hasUpdate && (
        <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5" aria-hidden="true">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-500 opacity-75" />
          <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500 ring-2 ring-white" />
        </span>
      )}
      <Download className="w-3.5 h-3.5 shrink-0" />
      <span>{label}</span>
      {hasUpdate && (
        <span className="ml-0.5 inline-flex items-center rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
          {pillText}
        </span>
      )}
    </a>
  );
};
