import React from 'react';
import {
  fetchWithNetworkRetry,
  formatNetworkAwareError,
  runQueryWithRetry,
} from '../lib/networkRetry';
import {
  CliGuideTabs,
  CliKeysPanel,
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

/** API & CLI page body: the key panel and the command guide, for admins and contributors alike. */
export const CliAccessCard: React.FC = () => {
  const c = useCliAccessController({
    networkDeps: CLI_NETWORK_DEPS,
    postAction: postCliKeysAction,
  });

  if (!c.user) {
    return null;
  }

  return (
    <div className="space-y-5">
      <CliKeysPanel
        isAdmin={c.isAdmin}
        keys={c.keys}
        loadingKeys={c.loadingKeys}
        keyLabel={c.keyLabel}
        setKeyLabel={c.setKeyLabel}
        keyScope={c.keyScope}
        setKeyScope={c.setKeyScope}
        isGenerating={c.isGenerating}
        actionId={c.actionId}
        generatedToken={c.generatedToken}
        clearGeneratedToken={() => c.setGeneratedToken(null)}
        copiedToken={c.copiedToken}
        copyingKeyId={c.copyingKeyId}
        copiedKeyId={c.copiedKeyId}
        errorMessage={c.errorMessage}
        clearError={() => c.setErrorMessage(null)}
        onGenerate={c.handleGenerateKey}
        onCopyToken={c.handleCopyToken}
        onCopyKey={(item) => void c.handleCopyOwnedKey(item)}
        onRevokeKey={(item) => void c.handleRevokeKey(item)}
        onDeleteKey={(item) => void c.handleDeleteKey(item)}
      />
      <CliGuideTabs
        title={c.isAdmin ? 'Commands' : 'Use your key'}
        tabs={c.guideTabs}
        copiedTarget={c.copiedTarget}
        onCopy={c.handleCopySnippet}
      />
    </div>
  );
};
