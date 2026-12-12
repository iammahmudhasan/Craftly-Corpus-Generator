import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildAuditAgentPrompt, buildTrainingGuideSnippets } from '../../lib/agentGuides';
import type { UploadViewScope } from '../../lib/bulkDelete';
import { supabaseUrl } from '../../lib/supabase';
import type { AuditReferenceArchive, CliApiKey } from '../../types/database';
import {
  copyAdminAgentKeyToken,
  createAdminAgentKey,
  deleteAuditReferenceZip,
  fetchAdminCliKeys,
  fetchAuditReferenceArchive,
  uploadAuditReferenceZip,
} from './auditWorkbench.service';

export interface UseAuditWorkbenchControllerParams {
  canManageTraining: boolean;
  effectiveViewScope: UploadViewScope;
  qualityCheckCount: number;
  selectedContributorLabel: string | null;
  onError: (msg: string | null) => void;
  onSuccess: (msg: string | null) => void;
}

export function useAuditWorkbenchController({
  canManageTraining,
  effectiveViewScope,
  qualityCheckCount,
  selectedContributorLabel,
  onError,
  onSuccess,
}: UseAuditWorkbenchControllerParams) {
  const [auditReference, setAuditReference] = useState<AuditReferenceArchive | null>(null);
  const [loadingAuditRef, setLoadingAuditRef] = useState(false);
  const [uploadingAuditRef, setUploadingAuditRef] = useState(false);
  const [deletingAuditRef, setDeletingAuditRef] = useState(false);
  const [agentKeys, setAgentKeys] = useState<CliApiKey[]>([]);
  const [selectedAgentKeyId, setSelectedAgentKeyId] = useState<string>('');
  const [generatedAgentToken, setGeneratedAgentToken] = useState<{
    keyId: string;
    token: string;
  } | null>(null);
  const [generatingAgentKey, setGeneratingAgentKey] = useState(false);
  const [copyingAgentKey, setCopyingAgentKey] = useState(false);
  const [copiedAgentTarget, setCopiedAgentTarget] = useState<string | null>(null);
  const [showAgentPromptPreview, setShowAgentPromptPreview] = useState(false);
  const [showTrainingGuideModal, setShowTrainingGuideModal] = useState(false);
  const auditRefInputRef = useRef<HTMLInputElement>(null);

  const fetchAuditReference = useCallback(async () => {
    if (!canManageTraining || !supabaseUrl) return;
    setLoadingAuditRef(true);
    try {
      const ref = await fetchAuditReferenceArchive();
      setAuditReference(ref);
    } catch {
      // Non-fatal UI fetch failure
    } finally {
      setLoadingAuditRef(false);
    }
  }, [canManageTraining]);

  const fetchAgentKeysForAdmin = useCallback(async () => {
    if (!canManageTraining || !supabaseUrl) return;
    try {
      const activeKeys = await fetchAdminCliKeys();
      setAgentKeys(activeKeys);
      setSelectedAgentKeyId((prev) => {
        if (prev && activeKeys.some((k) => k.id === prev)) return prev;
        const preferred =
          activeKeys.find((k) => k.is_owner && k.can_copy) ||
          activeKeys.find((k) => k.is_owner) ||
          activeKeys[0];
        return preferred?.id || '';
      });
    } catch {
      // Non-fatal UI fetch failure
    }
  }, [canManageTraining]);

  useEffect(() => {
    if (!canManageTraining) return;
    if (effectiveViewScope === 'quality_check') {
      void fetchAuditReference();
      void fetchAgentKeysForAdmin();
    } else if (effectiveViewScope === 'training' || showTrainingGuideModal) {
      void fetchAgentKeysForAdmin();
    }
  }, [
    canManageTraining,
    effectiveViewScope,
    showTrainingGuideModal,
    fetchAuditReference,
    fetchAgentKeysForAdmin,
  ]);

  const handleUploadAuditReference = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !canManageTraining || !supabaseUrl) return;

    if (!file.name.toLowerCase().endsWith('.zip')) {
      onError('Reference corpus upload must be a .zip file.');
      return;
    }

    setUploadingAuditRef(true);
    onError(null);
    onSuccess(null);
    try {
      const uploaded = await uploadAuditReferenceZip(file);
      setAuditReference(uploaded);
      onSuccess(
        `Uploaded isolated audit reference "${uploaded.original_filename}". It is stored separately and excluded from Active & contributor archives.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to upload reference ZIP.');
    } finally {
      setUploadingAuditRef(false);
    }
  };

  const handleRemoveAuditReference = async () => {
    if (!canManageTraining || !supabaseUrl || deletingAuditRef) return;
    setDeletingAuditRef(true);
    onError(null);
    try {
      await deleteAuditReferenceZip();
      setAuditReference(null);
      onSuccess('Removed Audit Reference ZIP from isolated audit storage.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to remove reference ZIP.');
    } finally {
      setDeletingAuditRef(false);
    }
  };

  const handleGenerateAgentKeyForPanel = async (label = 'Audit & Training Agent Key') => {
    if (!canManageTraining || !supabaseUrl || generatingAgentKey) return null;
    setGeneratingAgentKey(true);
    onError(null);
    try {
      const created = await createAdminAgentKey(label);
      setGeneratedAgentToken({ keyId: created.key.id, token: created.token });
      setSelectedAgentKeyId(created.key.id);
      await fetchAgentKeysForAdmin();
      return created.token;
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to generate agent key.');
      return null;
    } finally {
      setGeneratingAgentKey(false);
    }
  };

  const resolveCopyableAgentToken = async (): Promise<string | null> => {
    if (!canManageTraining || !supabaseUrl) return null;
    const selected = agentKeys.find((k) => k.id === selectedAgentKeyId);
    if (selected && generatedAgentToken?.keyId === selected.id) {
      return generatedAgentToken.token;
    }
    if (!selected || !selected.can_copy || !selected.is_owner) {
      return null;
    }
    const token = await copyAdminAgentKeyToken(selected.id);
    if (token) {
      setGeneratedAgentToken({ keyId: selected.id, token });
      return token;
    }
    return null;
  };

  const markCopiedAgentTarget = (target: string) => {
    setCopiedAgentTarget(target);
    setTimeout(() => {
      setCopiedAgentTarget((curr) => (curr === target ? null : curr));
    }, 2000);
  };

  const handleCopyAgentKey = async () => {
    if (copyingAgentKey) return;
    setCopyingAgentKey(true);
    try {
      const token = await resolveCopyableAgentToken();
      if (!token) {
        onError('Select a copyable key you own or click Generate Agent Key to create one.');
        return;
      }
      await navigator.clipboard.writeText(token);
      markCopiedAgentTarget('agent_key');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to copy agent key.');
    } finally {
      setCopyingAgentKey(false);
    }
  };

  const selectedAgentKeyObj = useMemo(
    () => agentKeys.find((k) => k.id === selectedAgentKeyId) ?? null,
    [agentKeys, selectedAgentKeyId]
  );

  const resolvedApiBaseUrl = useMemo(
    () =>
      `${(supabaseUrl || 'https://your-project-id.supabase.co').replace(/\/+$/, '')}/functions/v1/corpus-api`,
    []
  );

  const previewAgentPromptText = useMemo(
    () =>
      buildAuditAgentPrompt({
        apiBaseUrl: resolvedApiBaseUrl,
        cliKey:
          generatedAgentToken && generatedAgentToken.keyId === selectedAgentKeyId
            ? generatedAgentToken.token
            : selectedAgentKeyObj
              ? `${selectedAgentKeyObj.key_prefix}...`
              : null,
        referenceFilename: auditReference?.original_filename ?? null,
        referenceSha256: auditReference?.sha256 ?? null,
        auditCount: qualityCheckCount,
        contributorLabel: selectedContributorLabel,
      }),
    [
      resolvedApiBaseUrl,
      generatedAgentToken,
      selectedAgentKeyId,
      selectedAgentKeyObj,
      auditReference,
      qualityCheckCount,
      selectedContributorLabel,
    ]
  );

  const handleCopyAgentPrompt = async () => {
    setCopyingAgentKey(true);
    try {
      const token = await resolveCopyableAgentToken();
      const promptText = buildAuditAgentPrompt({
        apiBaseUrl: resolvedApiBaseUrl,
        cliKey: token || null,
        referenceFilename: auditReference?.original_filename ?? null,
        referenceSha256: auditReference?.sha256 ?? null,
        auditCount: qualityCheckCount,
        contributorLabel: selectedContributorLabel,
      });
      await navigator.clipboard.writeText(promptText);
      markCopiedAgentTarget('agent_prompt');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to copy Agent prompt.');
    } finally {
      setCopyingAgentKey(false);
    }
  };

  const trainingSnippets = useMemo(
    () =>
      buildTrainingGuideSnippets({
        apiBaseUrl: resolvedApiBaseUrl,
        cliKey:
          generatedAgentToken && generatedAgentToken.keyId === selectedAgentKeyId
            ? generatedAgentToken.token
            : null,
      }),
    [resolvedApiBaseUrl, generatedAgentToken, selectedAgentKeyId]
  );

  const handleCopyTrainingSnippet = async (target: 'notebook' | 'cli' | 'curl') => {
    setCopyingAgentKey(true);
    try {
      const token = await resolveCopyableAgentToken();
      const snippets = buildTrainingGuideSnippets({
        apiBaseUrl: resolvedApiBaseUrl,
        cliKey: token || null,
      });
      const text =
        target === 'notebook'
          ? snippets.notebookPython
          : target === 'cli'
            ? snippets.cliWorkflow
            : snippets.curlCheckAndComplete;
      await navigator.clipboard.writeText(text);
      markCopiedAgentTarget(`training_${target}`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to copy Training snippet.');
    } finally {
      setCopyingAgentKey(false);
    }
  };

  return {
    auditReference,
    loadingAuditRef,
    uploadingAuditRef,
    deletingAuditRef,
    agentKeys,
    selectedAgentKeyId,
    setSelectedAgentKeyId,
    selectedAgentKeyObj,
    generatingAgentKey,
    copyingAgentKey,
    copiedAgentTarget,
    showAgentPromptPreview,
    toggleAgentPromptPreview: () => setShowAgentPromptPreview((p) => !p),
    showTrainingGuideModal,
    setShowTrainingGuideModal,
    auditRefInputRef,
    previewAgentPromptText,
    trainingSnippets,
    handleUploadAuditReference,
    handleRemoveAuditReference,
    handleGenerateAgentKeyForPanel,
    handleCopyAgentKey,
    handleCopyAgentPrompt,
    handleCopyTrainingSnippet,
  };
}
