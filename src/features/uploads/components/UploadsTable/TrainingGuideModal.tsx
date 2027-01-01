import React from 'react';
import { Check, Copy, Key, Terminal, X } from 'lucide-react';
import type { CliApiKey } from '../../../../types/database';
import { ModalBox } from '../../../../components/ModalBox';

export interface TrainingGuideModalProps {
  agentKeys: CliApiKey[];
  selectedAgentKeyId: string;
  selectedAgentKeyObj: CliApiKey | null;
  generatingAgentKey: boolean;
  copyingAgentKey: boolean;
  copiedAgentTarget: string | null;
  trainingSnippets: {
    notebookPython: string;
    cliWorkflow: string;
    curlCheckAndComplete: string;
  };
  onClose: () => void;
  onSelectAgentKey: (id: string) => void;
  onCopyAgentKey: () => void;
  onGenerateAgentKey: (label: string) => void;
  onCopyTrainingSnippet: (target: 'notebook' | 'cli' | 'curl') => void;
}

export const TrainingGuideModal: React.FC<TrainingGuideModalProps> = ({
  agentKeys,
  selectedAgentKeyId,
  selectedAgentKeyObj,
  generatingAgentKey,
  copyingAgentKey,
  copiedAgentTarget,
  trainingSnippets,
  onClose,
  onSelectAgentKey,
  onCopyAgentKey,
  onGenerateAgentKey,
  onCopyTrainingSnippet,
}) => (
  <ModalBox
    className="fixed inset-0 z-50 bg-shade/40 backdrop-blur-[1px] flex items-center justify-center p-4"
    onEscape={onClose}
    aria-labelledby="training-guide-modal-title"
  >
    <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl bg-white border border-zinc-300 shadow-xl p-6 space-y-4">
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-zinc-200">
        <div>
          <h3
            id="training-guide-modal-title"
            className="text-base font-bold text-black flex items-center gap-2"
          >
            <Terminal className="w-4 h-4 text-black" />
            <span>Training Queue API, CLI &amp; Notebook Guide</span>
          </h3>
          <p className="text-xs text-zinc-600 mt-1">
            Pull ONLY curated{' '}
            <code className="font-mono text-black bg-zinc-100 px-1 rounded">in_training</code>{' '}
            archives into your training script, Jupyter/Colab notebook, or GPU runtime.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-zinc-500 hover:text-black p-1"
          aria-label="Close Training Guide"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3 rounded-lg bg-paper border border-zinc-200 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 flex-wrap">
          <Key className="w-3.5 h-3.5 text-black shrink-0" />
          <span className="font-semibold text-black">API Key:</span>
          {agentKeys.length > 0 ? (
            <>
              <select
                value={selectedAgentKeyId}
                onChange={(e) => onSelectAgentKey(e.target.value)}
                className="h-7 bg-white border border-zinc-300 rounded px-2 text-[11px] font-mono text-black"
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
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-zinc-300 hover:border-black bg-white text-[11px] font-semibold text-black disabled:opacity-45"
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
            </>
          ) : (
            <button
              type="button"
              onClick={() => onGenerateAgentKey('Training Notebook Key')}
              disabled={generatingAgentKey}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded bg-black text-white text-[11px] font-semibold"
            >
              <Key className="w-3 h-3" />
              <span>{generatingAgentKey ? 'Generating...' : 'Generate Key'}</span>
            </button>
          )}
        </div>
        <span className="text-[10px] font-mono text-zinc-500">
          Copy buttons automatically embed your selected owned key when available.
        </span>
      </div>

      <div className="rounded-lg border border-zinc-200 p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold text-black">
              1. Notebook / Python Cell (Pull &amp; Extract Training Queue)
            </h4>
            <p className="text-[11px] text-zinc-600">
              Works in Google Colab, Modal, Jupyter, or any GPU instance with stdlib Python.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onCopyTrainingSnippet('notebook')}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-black text-white text-[11px] font-semibold whitespace-nowrap shrink-0"
          >
            {copiedAgentTarget === 'training_notebook' ? (
              <>
                <Check className="w-3 h-3 text-white" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3 text-white" />
                <span>Copy Python</span>
              </>
            )}
          </button>
        </div>
        <pre tabIndex={0} className="p-3 rounded-md bg-paper border border-zinc-200 text-[11px] font-mono text-black overflow-x-auto max-h-60 overflow-y-auto leading-relaxed">
          {trainingSnippets.notebookPython}
        </pre>
      </div>

      <div className="rounded-lg border border-zinc-200 p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold text-black">
              2. CLI Commands (Training Queue Pull + Mark Completed)
            </h4>
            <p className="text-[11px] text-zinc-600">
              Distinct from <code className="font-mono text-black">--all-batches</code> testing.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onCopyTrainingSnippet('cli')}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-zinc-300 hover:border-black bg-white text-black text-[11px] font-semibold whitespace-nowrap shrink-0"
          >
            {copiedAgentTarget === 'training_cli' ? (
              <>
                <Check className="w-3 h-3" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>Copy CLI</span>
              </>
            )}
          </button>
        </div>
        <pre tabIndex={0} className="p-3 rounded-md bg-paper border border-zinc-200 text-[11px] font-mono text-black overflow-x-auto leading-relaxed">
          {trainingSnippets.cliWorkflow}
        </pre>
      </div>

      <div className="rounded-lg border border-zinc-200 p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold text-black">
              3. Direct REST Calls (Inspect Queue &amp; Mark Completed)
            </h4>
          </div>
          <button
            type="button"
            onClick={() => onCopyTrainingSnippet('curl')}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-zinc-300 hover:border-black bg-white text-black text-[11px] font-semibold whitespace-nowrap shrink-0"
          >
            {copiedAgentTarget === 'training_curl' ? (
              <>
                <Check className="w-3 h-3" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>Copy curl</span>
              </>
            )}
          </button>
        </div>
        <pre tabIndex={0} className="p-3 rounded-md bg-paper border border-zinc-200 text-[11px] font-mono text-black overflow-x-auto leading-relaxed">
          {trainingSnippets.curlCheckAndComplete}
        </pre>
      </div>
    </div>
  </ModalBox>
);
