import React from 'react';
import { Plus, X } from 'lucide-react';
import type { CliApiKey } from '../../../types/database';
import type { CliGuideStep } from '../cli.types';
import { activeKeyCount, MAX_CONTRIBUTOR_KEYS } from '../cli.model';
import { ContributorKeyList } from './contributor/ContributorKeyList';
import { ContributorNewKey } from './contributor/ContributorNewKey';
import { ContributorQuickStart } from './contributor/ContributorQuickStart';

interface CliUploadAccessCardProps {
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
  guide: CliGuideStep[];
  onGenerate: (e: React.FormEvent) => void;
  onCopyToken: () => void;
  onCopyKey: (k: CliApiKey) => void;
  onRevokeKey: (k: CliApiKey) => void;
  onDeleteKey: (k: CliApiKey) => void;
  onCopySnippet: (target: string, text: string) => void;
}

/** Contributor view: create personal keys, then the commands that use them. */
export const CliUploadAccessCard: React.FC<CliUploadAccessCardProps> = (p) => {
  const active = activeKeyCount(p.keys);
  const full = active >= MAX_CONTRIBUTOR_KEYS;
  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-zinc-200 bg-white px-5 py-5 sm:px-6">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-[15px] font-semibold text-black">Your keys</h2>
          <span className="text-[12px] text-zinc-500">
            {active} of {MAX_CONTRIBUTOR_KEYS} active
          </span>
        </div>
        <p className="mt-1 text-[13px] text-zinc-500">
          A key lets the CLI upload for you. It can't read, list or download anything.
        </p>

        <form onSubmit={p.onGenerate} className="mt-4 flex flex-col gap-2 sm:flex-row">
          <label htmlFor="contributor-key-name" className="sr-only">Key name</label>
          <input
            id="contributor-key-name"
            value={p.keyLabel}
            onChange={(e) => p.setKeyLabel(e.target.value)}
            placeholder="Key name, e.g. My laptop"
            maxLength={60}
            disabled={full}
            className="h-10 w-full min-w-0 sm:flex-1 rounded-lg border border-zinc-200 bg-white px-3 text-[13px] text-black placeholder:text-zinc-400 focus:border-black focus:outline-none disabled:bg-zinc-50"
          />
          <button
            type="submit"
            disabled={p.isGenerating || full || !p.keyLabel.trim()}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-black px-4 text-[13px] font-semibold text-white hover:bg-zinc-800 transition-colors disabled:opacity-40 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            {p.isGenerating ? 'Creating…' : 'Create key'}
          </button>
        </form>
        {full && <p className="mt-2 text-[12px] text-zinc-500">You have {MAX_CONTRIBUTOR_KEYS} active keys. Revoke one to create another.</p>}

        {p.errorMessage && (
          <div className="mt-3 flex items-start justify-between gap-2 rounded-lg bg-red-50 px-3 py-2 text-[12px] text-red-700">
            <span>{p.errorMessage}</span>
            <button type="button" onClick={p.clearError} className="cursor-pointer" aria-label="Dismiss">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {p.generatedToken && (
          <div className="mt-4">
            <ContributorNewKey token={p.generatedToken} copied={p.copiedToken} onCopy={p.onCopyToken} onDismiss={p.clearGeneratedToken} />
          </div>
        )}

        <div className="mt-4 border-t border-zinc-100">
          <ContributorKeyList
            keys={p.keys}
            loading={p.loadingKeys}
            actionId={p.actionId}
            copyingKeyId={p.copyingKeyId}
            copiedKeyId={p.copiedKeyId}
            onCopy={p.onCopyKey}
            onRevoke={p.onRevokeKey}
            onDelete={p.onDeleteKey}
          />
        </div>
      </section>

      <ContributorQuickStart guide={p.guide} copiedTarget={p.copiedTarget} onCopy={p.onCopySnippet} />
    </div>
  );
};
