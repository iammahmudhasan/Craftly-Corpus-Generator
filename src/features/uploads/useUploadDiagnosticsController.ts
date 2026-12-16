import { useCallback, useEffect, useRef, useState } from 'react';
import type { QueueItem } from './uploadZone.types';
import {
  formatDiagnosisForClipboard,
  groupFailedQueueItems,
} from './uploadDiagnostics.model';
import {
  fetchUploadDiagnostics,
  resolveUploadDiagnosticsBatch,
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
  clearEpoch: number;
  userId: string | null;
  ensureAccessToken: () => Promise<{ userId: string; accessToken: string } | { error: string }>;
}) {
  const { queue, clearEpoch, userId, ensureAccessToken } = params;
  const reportedKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (clearEpoch > 0) {
      reportedKeysRef.current.clear();
    }
  }, [clearEpoch]);

  useEffect(() => {
    if (!userId) return;
    const groups = groupFailedQueueItems(queue, reportedKeysRef.current, String(clearEpoch));
    if (groups.length === 0) return;

    let cancelled = false;
    // Debounce 350ms so simultaneous failures collapse into 1 grouped report immediately,
    // without blocking on slow duplicate checks or remaining upload items.
    const timer = setTimeout(() => {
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
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [queue, clearEpoch, userId, ensureAccessToken]);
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
  const [resolvingAll, setResolvingAll] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const recentlyUpdatedRef = useRef<Map<string, { status: UploadDiagnosticStatus; ts: number }>>(new Map());

  // Only the newest request may write rows: tab switches and realtime reloads overlap.
  const loadSeqRef = useRef(0);
  const loadDiagnostics = useCallback(async (silent = false) => {
    if (!isAdmin) return;
    const seq = ++loadSeqRef.current;
    if (!silent) setLoading(true);
    const res = await fetchUploadDiagnostics({ status: statusFilter, limit: 40 });
    if (seq !== loadSeqRef.current) return;
    const now = Date.now();
    for (const [k, v] of recentlyUpdatedRef.current.entries()) {
      if (now - v.ts > 10_000) recentlyUpdatedRef.current.delete(k);
    }
    const filteredRows = res.rows
      .map((r) => {
        const pending = recentlyUpdatedRef.current.get(r.id);
        return pending ? { ...r, status: pending.status } : r;
      })
      .filter((r) => statusFilter === 'all' || r.status === statusFilter);
    setRows(filteredRows);
    setOpenCount(res.openCount);
    setError(res.error);
    // The newest request always clears the spinner, even when an older one started it.
    setLoading(false);
  }, [isAdmin, statusFilter]);

  useEffect(() => {
    if (!isAdmin) return;
    void loadDiagnostics(false);
  }, [isAdmin, loadDiagnostics, refreshTrigger]);

  useEffect(() => {
    if (!isAdmin) return;
    return subscribeToUploadDiagnostics(() => {
      void loadDiagnostics(true);
    });
  }, [isAdmin, loadDiagnostics]);

  const handleSetStatus = useCallback(
    async (id: string, nextStatus: UploadDiagnosticStatus, note?: string) => {
      if (!isAdmin || !userId) return;
      const targetRow = rows.find((r) => r.id === id);
      const prevStatus = targetRow?.status ?? 'open';
      recentlyUpdatedRef.current.set(id, { status: nextStatus, ts: Date.now() });
      setError(null);
      setRows((prev) => {
        if (statusFilter === 'all') {
          return prev.map((r) => (r.id === id ? { ...r, status: nextStatus } : r));
        }
        return statusFilter === nextStatus ? prev : prev.filter((r) => r.id !== id);
      });
      if (prevStatus === 'open' && nextStatus !== 'open') {
        setOpenCount((c) => Math.max(0, c - 1));
      } else if (prevStatus !== 'open' && nextStatus === 'open') {
        setOpenCount((c) => c + 1);
      }

      setUpdatingId(id);
      const res = await updateUploadDiagnosticStatus({
        id,
        status: nextStatus,
        resolvedBy: userId,
        resolutionNote: note,
      });
      setUpdatingId(null);
      if (res.error) {
        recentlyUpdatedRef.current.delete(id);
        setError(res.error);
        await loadDiagnostics(true);
      }
    },
    [isAdmin, userId, rows, statusFilter, loadDiagnostics]
  );

  const handleResolveAllOpen = useCallback(async () => {
    if (!isAdmin || !userId) return;
    const openIds = rows.filter((r) => r.status === 'open').map((r) => r.id);
    if (openIds.length === 0) return;

    const now = Date.now();
    for (const id of openIds) {
      recentlyUpdatedRef.current.set(id, { status: 'resolved', ts: now });
    }
    setError(null);
    setRows((prev) =>
      statusFilter === 'all'
        ? prev.map((r) => (openIds.includes(r.id) ? { ...r, status: 'resolved' } : r))
        : prev.filter((r) => !openIds.includes(r.id))
    );
    setOpenCount((c) => Math.max(0, c - openIds.length));

    setResolvingAll(true);
    const res = await resolveUploadDiagnosticsBatch({ ids: openIds, resolvedBy: userId });
    setResolvingAll(false);
    if (res.error) {
      for (const id of openIds) recentlyUpdatedRef.current.delete(id);
      setError(res.error);
      await loadDiagnostics(true);
    }
  }, [isAdmin, userId, rows, statusFilter, loadDiagnostics]);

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
    resolvingAll,
    copiedId,
    reload: () => loadDiagnostics(false),
    handleSetStatus,
    handleResolveAllOpen,
    handleCopyDiagnosis,
  };
}
