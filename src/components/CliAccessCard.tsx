import React from 'react';
import {
  AlertCircle,
  BookOpen,
  Bug,
  Check,
  Copy,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Terminal,
  X,
} from 'lucide-react';
import {
  fetchWithNetworkRetry,
  formatNetworkAwareError,
  runQueryWithRetry,
} from '../lib/networkRetry';
import {
  CliCollapsibleSection,
  CliGeneratedTokenBanner,
  CliGuideSteps,
  CliKeysTable,
  postCliKeysAction as sendCliKeysAction,
  useCliAccessController,
  type CliKeyAction,
} from '../features/cli';

const CLI_NETWORK_DEPS = {
  fetchWithNetworkRetry,
  formatNetworkAwareError,
  runQueryWithRetry,
} as const;

async function postCliKeysAction<T extends Record<string, unknown>>(
  uploadBaseUrl: string,
  action: CliKeyAction,
  body: Record<string, unknown>,
  options: { retries?: number; fallbackError: string }
): Promise<T> {
  return sendCliKeysAction<T>(uploadBaseUrl, action, body, {
    ...options,
    fetchWithNetworkRetry,
  });
}

export const CliAccessCard: React.FC = () => {
  const {
    user,
    isAdmin,
    keys,
    loadingKeys,
    keyLabel,
    setKeyLabel,
    isGenerating,
    actionId,
    generatedToken,
    setGeneratedToken,
    copiedToken,
    copyingKeyId,
    copiedKeyId,
    copiedTarget,
    showQuickStartGuide,
    setShowQuickStartGuide,
    showModalGuide,
    setShowModalGuide,
    showRestApiGuide,
    setShowRestApiGuide,
    showReferenceGuide,
    setShowReferenceGuide,
    showBugReportGuide,
    setShowBugReportGuide,
    errorMessage,
    setErrorMessage,
    restApiSteps,
    referenceSteps,
    bugReportSteps,
    guideSteps,
    modalSnippet,
    trainingWalkthroughSnippets,
    fetchKeys,
    handleGenerateKey,
    handleCopyOwnedKey,
    handleRevokeKey,
    handleDeleteKey,
    handleCopyToken,
    handleCopySnippet,
  } = useCliAccessController({
    networkDeps: CLI_NETWORK_DEPS,
    postAction: postCliKeysAction,
  });

  if (!isAdmin || !user) {
    return null;
  }

  return (
    <div className="w-full bg-white border border-zinc-200/90 rounded-2xl p-6 sm:p-7 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5 pb-4 border-b border-zinc-100">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-black flex flex-wrap items-center gap-2.5">
            <Terminal className="w-4 h-4 text-black shrink-0" />
            <span>CLI &amp; Agent Access</span>
            <span className="inline-flex items-center px-2 py-1 rounded-md text-[10px] leading-none font-mono font-semibold tracking-wider bg-[#09090B] text-white uppercase shrink-0 whitespace-nowrap">
              ADMIN ONLY
            </span>
          </h2>
        </div>

        <button
          type="button"
          onClick={() => void fetchKeys()}
          disabled={loadingKeys}
          className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 hover:border-black bg-white hover:bg-[#FAFAFA] text-xs font-medium text-zinc-800 hover:text-black transition-colors self-start sm:self-auto shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-50"
          title="Refresh CLI keys"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${loadingKeys ? 'animate-spin text-black' : ''}`}
          />
          <span>Refresh Keys</span>
        </button>
      </div>

      {/* Error Alert */}
      {errorMessage && (
        <div className="mb-5 p-3 rounded-xl bg-[#FAFAFA] border border-zinc-200 text-black text-xs flex items-center justify-between gap-2">
          <div className="flex items-center space-x-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 text-black" />
            <span>{errorMessage}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void fetchKeys()}
              disabled={loadingKeys}
              className="px-2.5 py-1 rounded-md border border-zinc-300 hover:border-black bg-white text-[11px] font-semibold text-black transition-colors cursor-pointer disabled:opacity-50"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="text-zinc-500 hover:text-black cursor-pointer"
              aria-label="Dismiss error"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Newly Generated Raw Key Callout (Displayed Once) */}
      {generatedToken && (
        <CliGeneratedTokenBanner
          token={generatedToken}
          userEmail={user.email}
          copiedToken={copiedToken}
          onCopy={handleCopyToken}
          onDismiss={() => setGeneratedToken(null)}
        />
      )}

      {/* Generate Key Form */}
      <form
        onSubmit={handleGenerateKey}
        className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3 mb-6"
      >
        <div className="flex-1">
          <label className="block text-xs font-medium text-zinc-800 mb-1.5">
            Key Label
          </label>
          <input
            type="text"
            value={keyLabel}
            onChange={(e) => setKeyLabel(e.target.value)}
            placeholder="e.g. Claude Code Training Agent"
            className="w-full bg-[#FAFAFA] border border-zinc-300 focus:border-black focus:ring-1 focus:ring-black rounded-lg px-3 py-2 text-xs text-black placeholder-zinc-400 transition-colors"
          />
        </div>
        <button
          type="submit"
          disabled={isGenerating}
          className="inline-flex items-center justify-center space-x-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-black text-white hover:bg-zinc-800 shadow-sm transition-all disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {isGenerating ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
              <span>Generating...</span>
            </>
          ) : (
            <>
              <Plus className="w-3.5 h-3.5 text-white" />
              <span>Generate CLI Key</span>
            </>
          )}
        </button>
      </form>

      {/* Keys Table */}
      <CliKeysTable
        keys={keys}
        loadingKeys={loadingKeys}
        currentUserId={user.id}
        copyingKeyId={copyingKeyId}
        copiedKeyId={copiedKeyId}
        actionId={actionId}
        onCopyKey={(item) => void handleCopyOwnedKey(item)}
        onRevokeKey={(item) => void handleRevokeKey(item)}
        onDeleteKey={(item) => void handleDeleteKey(item)}
      />

      {/* Collapsible Guides (Admin Only, hidden by default) */}
      <div className="pt-6 border-t border-zinc-100 space-y-2.5">
        <CliCollapsibleSection
          title="Quick Start Guide"
          icon={<BookOpen className="w-3.5 h-3.5 text-black shrink-0" />}
          isOpen={showQuickStartGuide}
          onToggle={() => setShowQuickStartGuide((prev) => !prev)}
        >
          <p className="text-xs text-zinc-600 leading-relaxed">
            Quick commands to check corpus stats, sync archives locally, and start training runs.
          </p>
          <CliGuideSteps
            items={guideSteps}
            copiedTarget={copiedTarget}
            onCopySnippet={handleCopySnippet}
          />
        </CliCollapsibleSection>

        <CliCollapsibleSection
          title="Training Queue Notebook & GPU Pull (Python & CLI)"
          isOpen={showModalGuide}
          onToggle={() => setShowModalGuide((prev) => !prev)}
        >
          <div className="space-y-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-zinc-600 leading-relaxed">
                  Run directly in Colab, Modal, or Jupyter with{' '}
                  <code className="font-mono text-black">CORPUS_URL</code> and{' '}
                  <code className="font-mono text-black">CLI_KEY</code> set to pull{' '}
                  <code className="font-mono text-black">?action=training_queue</code>.
                </p>
                <button
                  type="button"
                  onClick={() => handleCopySnippet('modal', modalSnippet)}
                  className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-black text-white hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedTarget === 'modal' ? (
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
              <pre className="p-3 rounded-md bg-[#FAFAFA] border border-zinc-200 text-[11px] font-mono text-black overflow-x-auto select-all leading-relaxed">
                {modalSnippet}
              </pre>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-black">
                  CLI Pull (--training-queue), All Batches (--all-batches) &amp; Mark Completed (--complete)
                </p>
                <button
                  type="button"
                  onClick={() =>
                    handleCopySnippet(
                      'training-cli-card',
                      trainingWalkthroughSnippets.cliWorkflow
                    )
                  }
                  className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-white text-black hover:bg-zinc-100 border border-zinc-300 transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedTarget === 'training-cli-card' ? (
                    <>
                      <Check className="w-3 h-3 text-black" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3 text-black" />
                      <span>Copy CLI</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3 rounded-md bg-[#FAFAFA] border border-zinc-200 text-[11px] font-mono text-black overflow-x-auto select-all leading-relaxed">
                {trainingWalkthroughSnippets.cliWorkflow}
              </pre>
            </div>
          </div>
        </CliCollapsibleSection>

        <CliCollapsibleSection
          title="REST API Reference"
          icon={<Globe className="w-3.5 h-3.5 text-black shrink-0" />}
          isOpen={showRestApiGuide}
          onToggle={() => setShowRestApiGuide((prev) => !prev)}
        >
          <p className="text-xs text-zinc-600 leading-relaxed">
            Use your Bearer key with <code className="font-mono text-black">corpus-api</code> to inspect stats, fetch sequences, and generate signed download URLs.
          </p>
          <CliGuideSteps
            items={restApiSteps}
            copiedTarget={copiedTarget}
            onCopySnippet={handleCopySnippet}
          />
        </CliCollapsibleSection>

        <CliCollapsibleSection
          title="Edge Function & Local CLI Reference"
          icon={<Terminal className="w-3.5 h-3.5 text-black shrink-0" />}
          isOpen={showReferenceGuide}
          onToggle={() => setShowReferenceGuide((prev) => !prev)}
        >
          <p className="text-xs text-zinc-600 leading-relaxed">
            Invoke <code className="font-mono text-black">corpus-api</code> or{' '}
            <code className="font-mono text-black">corpus-cli</code> using{' '}
            <code className="font-mono text-black">
              Authorization: Bearer &lt;YOUR_CLI_KEY&gt;
            </code>
            .
          </p>
          <CliGuideSteps
            items={referenceSteps}
            copiedTarget={copiedTarget}
            onCopySnippet={handleCopySnippet}
          />
        </CliCollapsibleSection>

        <CliCollapsibleSection
          title="CLI Bug Report Notebook (Submit & Track Issues)"
          icon={<Bug className="w-3.5 h-3.5 text-black shrink-0" />}
          isOpen={showBugReportGuide}
          onToggle={() => setShowBugReportGuide((prev) => !prev)}
        >
          <p className="text-xs text-zinc-600 leading-relaxed">
            Anyone using the Corpus CLI can report errors directly to{' '}
            <code className="font-mono text-black">Workspace → Feedback → Bug Report</code>{' '}
            with redacted crash context, list open reports, and mark them resolved after fixing.
          </p>
          <CliGuideSteps
            items={bugReportSteps}
            copiedTarget={copiedTarget}
            onCopySnippet={handleCopySnippet}
          />
        </CliCollapsibleSection>
      </div>
    </div>
  );
};
