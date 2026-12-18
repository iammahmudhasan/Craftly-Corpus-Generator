import React from 'react';
import { Plus, X } from 'lucide-react';
import type { CliApiKey } from '../../../../types/database';
import type { CliKeyScope } from '../../cli.types';
import { activeKeyCount, MAX_CONTRIBUTOR_KEYS } from '../../cli.model';
import { CliKeyList } from './CliKeyList';
import { CliNewKeyNotice } from './CliNewKeyNotice';

export interface CliKeysPanelProps {
  isAdmin: boolean;
  keys: CliApiKey[];
  loadingKeys: boolean;
  keyLabel: string;
  setKeyLabel: (v: string) => void;
  keyScope: CliKeyScope;
  setKeyScope: (s: CliKeyScope) => void;
  isGenerating: boolean;
  actionId: string | null;
  generatedToken: string | null;
  clearGeneratedToken: () => void;
  copiedToken: boolean;
  copyingKeyId: string | null;
  copiedKeyId: string | null;
  errorMessage: string | null;
  clearError: () => void;
  onGenerate: (e: React.FormEvent) => void;
  onCopyToken: () => void;
  onCopyKey: (k: CliApiKey) => void;
  onRevokeKey: (k: CliApiKey) => void;
  onDeleteKey: (k: CliApiKey) => void;
}

const SCOPES: { value: CliKeyScope; label: string }[] = [
  { value: 'admin', label: 'Admin' },
  { value: 'upload', label: 'Upload only' },
];

/** Create a key and manage existing ones. Admins also pick the access and see every key. */
export const CliKeysPanel: React.FC<CliKeysPanelProps> = (p) => {
  const active = activeKeyCount(p.keys);
  const full = !p.isAdmin && active >= MAX_CONTRIBUTOR_KEYS;
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white px-5 py-5 sm:px-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-[15px] font-semibold text-black">{p.isAdmin ? 'Keys' : 'Your keys'}</h2>
        <span className="text-[12px] text-zinc-500">
          {p.isAdmin ? `${active} active` : `${active} of ${MAX_CONTRIBUTOR_KEYS} active`}
        </span>
      </div>
      <p className="mt-1 text-[13px] text-zinc-500">
        {p.isAdmin
          ? 'Admin keys can read, download and change the corpus, and last 90 days. Upload-only keys can only upload, and last a year.'
          : "A key lets the CLI upload for you for a year. It can't read, list or download anything."}
      </p>

      <form onSubmit={p.onGenerate} className="mt-4 flex flex-col gap-2 sm:flex-row">
        <label htmlFor="cli-key-name" className="sr-only">Key name</label>
        <input
          id="cli-key-name"
          value={p.keyLabel}
          onChange={(e) => p.setKeyLabel(e.target.value)}
          placeholder={p.isAdmin ? 'Key name, e.g. Training agent' : 'Key name, e.g. My laptop'}
          maxLength={60}
          disabled={full}
          className="h-10 w-full min-w-0 sm:flex-1 rounded-lg border border-zinc-200 bg-white px-3 text-[13px] text-black placeholder:text-zinc-400 focus:border-black focus:outline-none disabled:bg-zinc-50"
        />
        {p.isAdmin && (
          <div role="radiogroup" aria-label="Access" className="flex h-10 shrink-0 rounded-lg bg-zinc-100 p-1">
            {SCOPES.map((s) => (
              <button
                key={s.value}
                type="button"
                role="radio"
                aria-checked={p.keyScope === s.value}
                onClick={() => p.setKeyScope(s.value)}
                className={`flex-1 whitespace-nowrap rounded-md px-3 text-[12px] font-medium transition-colors cursor-pointer ${
                  p.keyScope === s.value ? 'bg-white text-black shadow-sm' : 'text-zinc-500 hover:text-black'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        )}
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
          <CliNewKeyNotice token={p.generatedToken} copied={p.copiedToken} onCopy={p.onCopyToken} onDismiss={p.clearGeneratedToken} />
        </div>
      )}

      <div className="mt-4 border-t border-zinc-100">
        <CliKeyList
          keys={p.keys}
          loading={p.loadingKeys}
          showOwnerAndScope={p.isAdmin}
          actionId={p.actionId}
          copyingKeyId={p.copyingKeyId}
          copiedKeyId={p.copiedKeyId}
          onCopy={p.onCopyKey}
          onRevoke={p.onRevokeKey}
          onDelete={p.onDeleteKey}
        />
      </div>
    </section>
  );
};
