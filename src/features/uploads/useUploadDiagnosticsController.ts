import { useCallback, useEffect, useRef, useState } from 'react';
import type { QueueItem } from './uploadZone.types';
import {
  formatDiagnosisForClipboard,
  groupFailedQueueItems,
} from './uploadDiagnostics.model';
import {
  fetchUploadDiagnostics,
  sendUploadDiagnosticGroups,
  subscribeToUploadDiagnostics,
  updateUploadDiagnosticStatus,
} from './uploadDiagnostics.service';
import type {
  UploadDiagnosticRow,
  UploadDiagnosticStatus,
} from './uploadDiagnostics.types';

/**
 * Automatically captures settled failure groups from the browser upload queue
 * (both preflight/Preparing errors and upload pipeline failures) and sends
 * one deduplicated report per unique failure pattern in the background.
 */
export function useUploadFailureReporter(params: {
  queue: QueueItem[];
  isUploading: boolean;
  isCheckingDuplicates: boolean;
  prepProgress: { done: number; total: number } | null;
  clearEpoch: number;
  userId: string | null;
  ensureAccessToken: () => Promise<{ userId: string; accessToken: string } | { error: string }>;
}) {
  const {
    queue,
    isUploading,
    isCheckingDuplicates,
    prepProgress,
    clearEpoch,
    userId,
    ensureAccessToken,
  } = params;
  const reportedKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (clearEpoch > 0) {
      reportedKeysRef.current.clear();
    }
  }, [clearEpoch]);

  useEffect(() => {
    if (!userId || isUploading || isCheckingDuplicates || prepProgress !== null) return;
    const groups = groupFailedQueueItems(queue, reportedKeysRef.current, String(clearEpoch));
    if (groups.length === 0) return;

    let cancelled = false;
    void (async () => {
      const authRes = await ensureAccessToken();
      if (cancelled || 'error' in authRes) return;
      await sendUploadDiagnosticGroups(
        groups,
        authRes.accessToken,
        authRes.userId,
        reportedKeysRef.current
      );
    })();

    return () => {
      cancelled = true;
    };
  }, [
    queue,
    isUploading,
    isCheckingDuplicates,
    prepProgress,
    clearEpoch,
    userId,
    ensureAccessToken,
  ]);
}

/** Controller hook powering the Admin Live Upload Failure Diagnostics panel. */
export function useUploadDiagnosticsController(params: {
  isAdmin: boolean;
  userId: string | null;
  refreshTrigger?: number;
}) {
  const { isAdmin, userId, refreshTrigger } = params;
  const [rows, setRows] = useState<UploadDiagnosticRow[]>([]);
  const [openCount, setOpenCount] = useState(0);
  const [statusFilter, setStatusFilter] = useState<UploadDiagnosticStatus | 'all'>('open');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadDiagnostics = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    const res = await fetchUploadDiagnostics({ status: statusFilter, limit: 40 });
    setRows(res.rows);
    setOpenCount(res.openCount);
    setError(res.error);
    setLoading(false);
  }, [isAdmin, statusFilter]);

  useEffect(() => {
    if (!isAdmin) return;
    void loadDiagnostics();
  }, [isAdmin, loadDiagnostics, refreshTrigger]);

  useEffect(() => {
    if (!isAdmin) return;
    return subscribeToUploadDiagnostics(() => {
      void loadDiagnostics();
    });
  }, [isAdmin, loadDiagnostics]);

  const handleSetStatus = useCallback(
    async (id: string, nextStatus: UploadDiagnosticStatus, note?: string) => {
      if (!isAdmin || !userId) return;
      setUpdatingId(id);
      const res = await updateUploadDiagnosticStatus({
        id,
        status: nextStatus,
        resolvedBy: userId,
        resolutionNote: note,
      });
      setUpdatingId(null);
      if (res.error) {
        setError(res.error);
        return;
      }
      await loadDiagnostics();
    },
    [isAdmin, userId, loadDiagnostics]
  );

  const handleCopyDiagnosis = useCallback(async (row: UploadDiagnosticRow) => {
    try {
      await navigator.clipboard.writeText(formatDiagnosisForClipboard(row));
      setCopiedId(row.id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === row.id ? null : prev));
      }, 1800);
    } catch {
      setError('Clipboard copy failed; select and copy error text manually.');
    }
  }, []);

  return {
    rows,
    openCount,
    statusFilter,
    setStatusFilter,
    loading,
    error,
    updatingId,
    copiedId,
    reload: loadDiagnostics,
    handleSetStatus,
    handleCopyDiagnosis,
  };
}
