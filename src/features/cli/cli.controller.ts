import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabaseUrl } from '../../lib/supabase';
import { buildTrainingGuideSnippets } from '../../lib/agentGuides';
import type { CliApiKey } from '../../types/database';
import {
  buildBugReportGuideSteps,
  buildQuickStartGuideSteps,
  buildReferenceSteps,
  buildRestApiSteps,
  buildUploadOnlyGuideSteps,
} from './cli.constants';
import { fetchAdminCliKeys } from './cli.service';
import type { CliKeyAction, CliKeyScope, CliNetworkDeps } from './cli.types';

interface UseCliAccessControllerParams {
  networkDeps: CliNetworkDeps;
  postAction: <T extends Record<string, unknown>>(
    uploadBaseUrl: string,
    action: CliKeyAction,
    body: Record<string, unknown>,
    options: { retries?: number; fallbackError: string }
  ) => Promise<T>;
}

/** Controller hook managing admin CLI key CRUD, copy state, and guide toggles. */
export function useCliAccessController({
  networkDeps,
  postAction,
}: UseCliAccessControllerParams) {
  const { user, profile, isProfileLoading } = useAuth();
  const userId = user?.id ?? null;
  const isAdmin =
    !(isProfileLoading && !profile) &&
    String(profile?.role || '').trim().toLowerCase() === 'admin';

  const [keys, setKeys] = useState<CliApiKey[]>([]);
  const [loadingKeys, setLoadingKeys] = useState(false);
  const [keyLabel, setKeyLabel] = useState('');
  const [keyScope, setKeyScope] = useState<CliKeyScope>('admin');
  const [isGenerating, setIsGenerating] = useState(false);
  const [actionId, setActionId] = useState<string | null>(null);
  const [generatedToken, setGeneratedToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [copyingKeyId, setCopyingKeyId] = useState<string | null>(null);
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);
  const [showQuickStartGuide, setShowQuickStartGuide] = useState(false);
  const [showModalGuide, setShowModalGuide] = useState(false);
  const [showRestApiGuide, setShowRestApiGuide] = useState(false);
  const [showReferenceGuide, setShowReferenceGuide] = useState(false);
  const [showBugReportGuide, setShowBugReportGuide] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const baseSupabaseOrigin = (
    supabaseUrl || 'https://your-project-id.supabase.co'
  ).replace(/\/+$/, '');
  const apiBaseUrl = `${baseSupabaseOrigin}/functions/v1/corpus-api`;
  const uploadBaseUrl = `${baseSupabaseOrigin}/functions/v1/corpus-upload`;

  const restApiSteps = buildRestApiSteps(apiBaseUrl);
  const referenceSteps = buildReferenceSteps(apiBaseUrl, uploadBaseUrl);
  const bugReportSteps = buildBugReportGuideSteps(apiBaseUrl, uploadBaseUrl);
  const guideSteps = buildQuickStartGuideSteps(apiBaseUrl);
  const uploadOnlySteps = buildUploadOnlyGuideSteps(uploadBaseUrl);
  const trainingWalkthroughSnippets = buildTrainingGuideSnippets({ apiBaseUrl });
  const modalSnippet = trainingWalkthroughSnippets.notebookPython;

  const networkDepsRef = useRef(networkDeps);
  networkDepsRef.current = networkDeps;
  const postActionRef = useRef(postAction);
  postActionRef.current = postAction;
  const fetchInFlightRef = useRef<Promise<void> | null>(null);

  const fetchKeys = useCallback(async () => {
    // Admins load every key; a contributor gets only their own upload keys.
    if (!userId || (isProfileLoading && !profile)) return;
    if (fetchInFlightRef.current) {
      return fetchInFlightRef.current;
    }

    const run = (async () => {
      setLoadingKeys(true);
      setErrorMessage(null);
      try {
        const result = await fetchAdminCliKeys({
          userId,
          uploadBaseUrl,
          networkDeps: networkDepsRef.current,
        });
        setKeys(result.keys);
      } catch (caught) {
        const wrapped = caught as { err?: unknown; edgeFetchError?: unknown };
        const rootErr = wrapped?.err ?? caught;
        console.error('Error fetching CLI keys:', rootErr);
        setErrorMessage(
          networkDepsRef.current.formatNetworkAwareError(
            wrapped?.edgeFetchError ?? rootErr,
            'Failed to load CLI keys.'
          )
        );
      } finally {
        fetchInFlightRef.current = null;
        setLoadingKeys(false);
      }
    })();

    fetchInFlightRef.current = run;
    return run;
  }, [isProfileLoading, profile, uploadBaseUrl, userId]);

  useEffect(() => {
    void fetchKeys();
  }, [fetchKeys]);

  // Automatically recover when browser network comes back online after a transient drop
  useEffect(() => {
    if (typeof window === 'undefined' || !errorMessage) return;
    const handleOnline = () => {
      void fetchKeys();
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [errorMessage, fetchKeys]);

  const handleGenerateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setGeneratedToken(null);
    setIsGenerating(true);

    try {
      const name = keyLabel.trim() || 'CLI Agent Key';
      // Non-idempotent POST: do not blindly retry creation to avoid duplicate keys on dropped responses
      const payload = await postActionRef.current<{ token?: string }>(
        uploadBaseUrl,
        'cli_keys_create',
        { name, scope: isAdmin ? keyScope : 'upload' },
        { retries: 0, fallbackError: 'Failed to generate CLI key' }
      );
      if (!payload.token) {
        throw new Error('Failed to generate CLI key.');
      }

      setGeneratedToken(payload.token);
      setKeyLabel('');
      await fetchKeys();
    } catch (err) {
      console.error('Error generating CLI key:', err);
      setErrorMessage(
        networkDepsRef.current.formatNetworkAwareError(err, 'Failed to generate CLI key.')
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopyOwnedKey = async (keyItem: CliApiKey) => {
    if (!user || keyItem.created_by !== user.id || !keyItem.can_copy) {
      return;
    }
    setCopyingKeyId(keyItem.id);
    setErrorMessage(null);
    try {
      const payload = await postActionRef.current<{ token?: string }>(
        uploadBaseUrl,
        'cli_keys_copy',
        { keyId: keyItem.id },
        { retries: 1, fallbackError: 'Failed to retrieve key' }
      );
      if (!payload.token) {
        throw new Error('Failed to retrieve key.');
      }

      await navigator.clipboard.writeText(payload.token);
      setCopiedKeyId(keyItem.id);
      setTimeout(() => {
        setCopiedKeyId((curr) => (curr === keyItem.id ? null : curr));
      }, 2000);
    } catch (err) {
      console.error('Error copying CLI key:', err);
      setErrorMessage(
        networkDepsRef.current.formatNetworkAwareError(err, 'Failed to copy CLI key.')
      );
    } finally {
      setCopyingKeyId(null);
    }
  };

  const handleRevokeKey = async (keyItem: CliApiKey) => {
    if (!user || keyItem.created_by !== user.id) return;
    setActionId(keyItem.id);
    setErrorMessage(null);
    try {
      await postActionRef.current<Record<string, unknown>>(
        uploadBaseUrl,
        'cli_keys_revoke',
        { keyId: keyItem.id },
        { retries: 1, fallbackError: 'Failed to revoke CLI key' }
      );

      setKeys((prev) =>
        prev.map((k) => (k.id === keyItem.id ? { ...k, is_active: false } : k))
      );
    } catch (err) {
      console.error('Error revoking CLI key:', err);
      setErrorMessage(
        networkDepsRef.current.formatNetworkAwareError(err, 'Failed to revoke CLI key.')
      );
    } finally {
      setActionId(null);
    }
  };

  const handleDeleteKey = async (keyItem: CliApiKey) => {
    if (!user || keyItem.created_by !== user.id) return;
    setActionId(keyItem.id);
    setErrorMessage(null);
    try {
      await postActionRef.current<Record<string, unknown>>(
        uploadBaseUrl,
        'cli_keys_delete',
        { keyId: keyItem.id },
        { retries: 1, fallbackError: 'Failed to delete CLI key' }
      );

      setKeys((prev) => prev.filter((k) => k.id !== keyItem.id));
    } catch (err) {
      console.error('Error deleting CLI key:', err);
      setErrorMessage(
        networkDepsRef.current.formatNetworkAwareError(err, 'Failed to delete CLI key.')
      );
    } finally {
      setActionId(null);
    }
  };

  const handleCopyToken = () => {
    if (!generatedToken) return;
    void navigator.clipboard.writeText(generatedToken);
    setCopiedToken(true);
    setTimeout(() => setCopiedToken(false), 2000);
  };

  const handleCopySnippet = (target: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedTarget(target);
    setTimeout(() => setCopiedTarget(null), 2000);
  };

  return {
    user,
    isAdmin,
    keyScope,
    setKeyScope,
    uploadOnlySteps,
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
  };
}
