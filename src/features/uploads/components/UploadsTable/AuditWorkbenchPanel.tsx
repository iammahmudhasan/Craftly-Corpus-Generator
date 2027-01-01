import React from 'react';
import {
  Check,
  Copy,
  Download,
  FileArchive,
  Key,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatBytes } from '../../../../lib/supabase';
import type { AuditReferenceArchive, CliApiKey } from '../../../../types/database';

export interface AuditWorkbenchPanelProps {
  uploadReferenceZipLabel: string;
  copyAgentPromptLabel: string;
  auditReference: AuditReferenceArchive | null;
  loadingAuditRef: boolean;
  uploadingAuditRef: boolean;
  deletingAuditRef: boolean;
  agentKeys: CliApiKey[];
  selectedAgentKeyId: string;
  selectedAgentKeyObj: CliApiKey | null;
  generatingAgentKey: boolean;
  copyingAgentKey: boolean;
  copiedAgentTarget: string | null;
  showAgentPromptPreview: boolean;
  previewAgentPromptText: string;
  auditRefInputRef: React.RefObject<HTMLInputElement | null>;
  onUploadReference: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRemoveReference: () => void;
  onSelectAgentKey: (id: string) => void;
  onCopyAgentKey: () => void;
  onGenerateAgentKey: (label: string) => void;
  onTogglePromptPreview: () => void;
  onCopyAgentPrompt: () => void;
}

export const AuditWorkbenchPanel: React.FC<AuditWorkbenchPanelProps> = ({
  uploadReferenceZipLabel,
  copyAgentPromptLabel,
  auditReference,
  loadingAuditRef,
  uploadingAuditRef,
  deletingAuditRef,
  agentKeys,
  selectedAgentKeyId,
  selectedAgentKeyObj,
  generatingAgentKey,
  copyingAgentKey,
  copiedAgentTarget,
  showAgentPromptPreview,
  previewAgentPromptText,
  auditRefInputRef,
  onUploadReference,
  onRemoveReference,
  onSelectAgentKey,
  onCopyAgentKey,
  onGenerateAgentKey,
  onTogglePromptPreview,
  onCopyAgentPrompt,
}) => (
  <div className="mb-4 rounded-xl border border-zinc-200 bg-paper p-4 space-y-3">
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
      <div className="rounded-lg bg-white border border-zinc-200 p-3.5 flex flex-col justify-between gap-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <FileArchive className="w-3.5 h-3.5 text-black shrink-0" />
              <h3 className="text-xs font-bold text-black">Reference Corpus ZIP (Isolated)</h3>
            </div>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Stored separately in audit reference vault — never enters Active or contributor
              archives.
            </p>
          </div>
          <input
            ref={auditRefInputRef}
            type="file"
            accept=".zip,application/zip"
            onChange={onUploadReference}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => auditRefInputRef.current?.click()}
            disabled={uploadingAuditRef}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg bg-black hover:bg-zinc-800 text-white text-[11px] font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {uploadingAuditRef ? (
              <Loader2 className="w-3 h-3 animate-spin text-white" />
            ) : (
              <Upload className="w-3 h-3 text-white" />
            )}
            <span>{auditReference ? 'Replace ZIP' : uploadReferenceZipLabel}</span>
          </button>
        </div>

        {loadingAuditRef ? (
          <div className="text-[11px] font-mono text-zinc-500 flex items-center gap-1.5">
            <Loader2 className="w-3 h-3 animate-spin text-black" />
            <span>Checking audit reference archive...</span>
          </div>
        ) : auditReference ? (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100 text-[11px]">
            <div className="min-w-0 font-mono">
              <span
                className="font-semibold text-black truncate inline-block max-w-[210px] align-bottom"
                title={auditReference.original_filename}
              >
                {auditReference.original_filename}
              </span>
              <span className="text-zinc-500 ml-2">
                {formatBytes(auditReference.file_size_bytes)}
              </span>
              <span className="text-zinc-500 ml-2" title={auditReference.sha256}>
                sha: {auditReference.sha256.slice(0, 8)}...
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {auditReference.download_url && (
                <a
                  href={auditReference.download_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 h-6 px-2 rounded border border-zinc-300 hover:border-black bg-white text-[10px] font-medium text-zinc-800 hover:text-black"
                >
                  <Download className="w-3 h-3" />
                  <span>Download</span>
                </a>
              )}
              <button
                type="button"
                onClick={onRemoveReference}
                disabled={deletingAuditRef}
                className="inline-flex items-center gap-1 h-6 px-2 rounded border border-zinc-200 hover:border-red-400 bg-white text-[10px] font-medium text-zinc-600 hover:text-red-700 disabled:opacity-50"
                title="Remove reference ZIP"
              >
                {deletingAuditRef ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Trash2 className="w-3 h-3" />
                )}
                <span>Remove</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="pt-2 border-t border-zinc-100 text-[11px] font-mono text-zinc-500">
            No reference archive uploaded yet. Upload a known-good{' '}
            <code className="text-black">.zip</code> for AI comparison.
          </div>
        )}
      </div>

      <div className="rounded-lg bg-white border border-zinc-200 p-3.5 flex flex-col justify-between gap-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Key className="w-3.5 h-3.5 text-black shrink-0" />
              <h3 className="text-xs font-bold text-black">Agent AI API Key &amp; Audit Prompt</h3>
            </div>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Copy the prompt below into any AI/CLI agent to inspect, compare against the
              reference ZIP, and fix Audit items via API.
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onTogglePromptPreview}
              className="h-7 px-2 rounded-lg border border-zinc-300 hover:border-black bg-white text-[11px] font-medium text-zinc-700 hover:text-black whitespace-nowrap"
            >
              {showAgentPromptPreview ? 'Hide Prompt' : 'Preview'}
            </button>
            <button
              type="button"
              onClick={onCopyAgentPrompt}
              disabled={copyingAgentKey}
              className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg bg-black hover:bg-zinc-800 text-white text-[11px] font-semibold transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              {copiedAgentTarget === 'agent_prompt' ? (
                <>
                  <Check className="w-3 h-3 text-white" />
                  <span>Prompt Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3 text-white" />
                  <span>{copyAgentPromptLabel}</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100 text-[11px]">
          {agentKeys.length > 0 ? (
            <>
              <div className="flex items-center gap-1.5 min-w-0">
                <select
                  value={selectedAgentKeyId}
                  onChange={(e) => onSelectAgentKey(e.target.value)}
                  aria-label="Select Agent API key"
                  className="h-6 bg-paper border border-zinc-300 rounded px-2 text-[11px] font-mono text-black max-w-[205px]"
                >
                  {agentKeys.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.name} ({k.key_prefix}...)
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={onCopyAgentKey}
                  disabled={copyingAgentKey || !selectedAgentKeyObj?.can_copy}
                  title={
                    selectedAgentKeyObj?.can_copy
                      ? 'Copy Agent API key'
                      : 'Only the admin who created this key can copy it; click New Key to create your own.'
                  }
                  className="inline-flex items-center gap-1 h-6 px-2 rounded border border-zinc-300 hover:border-black bg-white text-[10px] font-semibold text-black disabled:opacity-45 whitespace-nowrap"
                >
                  {copiedAgentTarget === 'agent_key' ? (
                    <>
                      <Check className="w-3 h-3" />
                      <span>Key Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy Key</span>
                    </>
                  )}
                </button>
              </div>
              <button
                type="button"
                onClick={() => onGenerateAgentKey('Audit Agent Key')}
                disabled={generatingAgentKey}
                className="h-6 px-2 rounded border border-zinc-200 hover:border-black bg-zinc-50 text-[10px] font-medium text-zinc-700 hover:text-black whitespace-nowrap"
              >
                {generatingAgentKey ? 'Creating...' : '+ New Key'}
              </button>
            </>
          ) : (
            <div className="flex items-center justify-between gap-2 w-full">
              <span className="font-mono text-zinc-500">
                No active CLI key found for your admin account.
              </span>
              <button
                type="button"
                onClick={() => onGenerateAgentKey('Audit Agent Key')}
                disabled={generatingAgentKey}
                className="inline-flex items-center gap-1 h-6 px-2.5 rounded bg-black text-white text-[10px] font-semibold whitespace-nowrap"
              >
                {generatingAgentKey ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Key className="w-3 h-3" />
                )}
                <span>Generate Agent Key</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>

    {showAgentPromptPreview && (
      <pre tabIndex={0} className="p-3 rounded-lg bg-white border border-zinc-200 text-[11px] font-mono text-zinc-800 overflow-x-auto max-h-56 overflow-y-auto leading-relaxed">
        {previewAgentPromptText}
      </pre>
    )}
  </div>
);
