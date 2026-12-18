import React from 'react';
import { AlertCircle, RefreshCw, Upload, X } from 'lucide-react';
import type { CliApiKey } from '../../../types/database';
import type { CliGuideStep } from '../cli.types';
import { CliGenerateKeyForm } from './CliGenerateKeyForm';
import { CliGeneratedTokenBanner } from './CliGeneratedTokenBanner';
import { CliGuideSteps } from './CliGuideSteps';
import { CliKeysTable } from './CliKeysTable';

interface CliUploadAccessCardProps {
  userId: string;
  userEmail: string | null | undefined;
  keys: CliApiKey[];
  loadingKeys: boolean;
  keyLabel: string;
  setKeyLabel: (v: string) => void;
  isGenerating: boolean;
  actionId: string | null;
  generatedToken: string | null;
  clearGeneratedToken: () => void;
  copiedToken: boolean;
  copyingKeyId: string | null;
  copiedKeyId: string | null;
  copiedTarget: string | null;
  errorMessage: string | null;
  clearError: () => void;
  steps: CliGuideStep[];
  onRefresh: () => void;
  onGenerate: (e: React.FormEvent) => void;
  onCopyToken: () => void;
  onCopyKey: (k: CliApiKey) => void;
  onRevokeKey: (k: CliApiKey) => void;
  onDeleteKey: (k: CliApiKey) => void;
  onCopySnippet: (target: string, text: string) => void;
}

/** Contributor view: create and manage your own upload-only CLI keys (no corpus access). */
export const CliUploadAccessCard: React.FC<CliUploadAccessCardProps> = (p) => (
  <div className="w-full bg-white border border-zinc-200/90 rounded-2xl p-4 sm:p-7 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
    <div className="flex items-start justify-between gap-3 mb-5 pb-4 border-b border-zinc-100">
      <div className="flex min-w-0 items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-100">
          <Upload className="w-4 h-4 text-black" />
        </span>
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-bold tracking-tight text-black">CLI upload keys</h2>
          <p className="mt-0.5 text-xs text-zinc-500">
            Upload R12 archives and coding tasks from a terminal or agent. These keys can only upload; they cannot
            list, download or change anything.
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={p.onRefresh}
        disabled={p.loadingKeys}
        className="inline-flex h-9 w-9 sm:h-8 sm:w-auto items-center justify-center gap-1.5 sm:px-3 rounded-lg border border-zinc-200 bg-white text-xs font-medium text-zinc-700 hover:border-zinc-400 hover:text-black transition-colors shrink-0 cursor-pointer disabled:opacity-50"
        aria-label="Refresh keys"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${p.loadingKeys ? 'animate-spin text-black' : ''}`} />
        <span className="hidden sm:inline">Refresh</span>
      </button>
    </div>

    {p.errorMessage && (
      <div className="mb-5 p-3 rounded-xl bg-[#FAFAFA] border border-zinc-200 text-black text-xs flex items-center justify-between gap-2">
        <div className="flex items-center space-x-2 min-w-0">
          <AlertCircle className="w-4 h-4 shrink-0 text-black" />
          <span>{p.errorMessage}</span>
        </div>
        <button type="button" onClick={p.clearError} className="text-zinc-500 hover:text-black cursor-pointer" aria-label="Dismiss error">
          <X className="w-4 h-4" />
        </button>
      </div>
    )}

    {p.generatedToken && (
      <CliGeneratedTokenBanner
        token={p.generatedToken}
        userEmail={p.userEmail}
        copiedToken={p.copiedToken}
        onCopy={p.onCopyToken}
        onDismiss={p.clearGeneratedToken}
      />
    )}

    <CliGenerateKeyForm
      idPrefix="cli-upload-key"
      label="New upload key label"
      placeholder="e.g. My laptop"
      buttonLabel="Generate upload key"
      keyLabel={p.keyLabel}
      setKeyLabel={p.setKeyLabel}
      isGenerating={p.isGenerating}
      onGenerate={p.onGenerate}
    />
    <p className="-mt-4 mb-6 text-[11px] text-zinc-500">Up to 5 active keys. Revoke a key you no longer use.</p>

    <CliKeysTable
      keys={p.keys}
      loadingKeys={p.loadingKeys}
      currentUserId={p.userId}
      copyingKeyId={p.copyingKeyId}
      copiedKeyId={p.copiedKeyId}
      actionId={p.actionId}
      onCopyKey={p.onCopyKey}
      onRevokeKey={p.onRevokeKey}
      onDeleteKey={p.onDeleteKey}
    />

    <div className="mt-6">
      <CliGuideSteps items={p.steps} copiedTarget={p.copiedTarget} onCopySnippet={p.onCopySnippet} />
    </div>
  </div>
);
