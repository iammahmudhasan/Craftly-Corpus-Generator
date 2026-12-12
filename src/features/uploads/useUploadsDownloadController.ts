import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MAX_DOWNLOAD_ALL_ARCHIVES,
  type UploadViewScope,
} from '../../lib/bulkDelete';
import type { CorpusUpload } from '../../types/database';
import {
  downloadAllMatchingCorpusArchives,
  downloadSingleCorpusArchive,
  updateSingleUploadTrainingStatus,
} from './uploadsDownload.service';

export interface UseUploadsDownloadControllerParams {
  isAdmin: boolean;
  userId?: string | null;
  canManageTraining: boolean;
  filteredTotal: number;
  currentPage: number;
  uploads: CorpusUpload[];
  effectiveViewScope: UploadViewScope;
  adminFilterMineOnly: boolean;
  contributorFilter: string;
  statusFilter: string;
  datasetFilter: string;
  deferredSearchQuery: string;
  searchQuery: string;
  matchingContributorIds: string[] | null;
  sortArchives: (
    rows: CorpusUpload[],
    options: { sortOrder: 'asc' | 'desc'; trashView: UploadViewScope }
  ) => CorpusUpload[];
  computeArchiveSerialMap: (
    rows: CorpusUpload[],
    sortOrder: 'asc' | 'desc'
  ) => Map<string, number>;
  formatDownloadFilename: (corpusSeq: number | null, originalFilename: string) => string;
  fetchUploads: () => Promise<void>;
  onError: (msg: string | null) => void;
}

export function useUploadsDownloadController({
  isAdmin,
  userId,
  canManageTraining,
  filteredTotal,
  currentPage,
  uploads,
  effectiveViewScope,
  adminFilterMineOnly,
  contributorFilter,
  statusFilter,
  datasetFilter,
  deferredSearchQuery,
  searchQuery,
  matchingContributorIds,
  sortArchives,
  computeArchiveSerialMap,
  formatDownloadFilename,
  fetchUploads,
  onError,
}: UseUploadsDownloadControllerParams) {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadAllProgress, setDownloadAllProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const downloadAllAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      downloadAllAbortRef.current?.abort();
    };
  }, []);

  const handleDownloadRow = useCallback(
    async (
      uploadId: string,
      storagePath: string,
      originalFilename: string,
      corpusSeq: number | null = null
    ) => {
      setDownloadingId(uploadId);
      onError(null);

      try {
        await downloadSingleCorpusArchive({
          storagePath,
          originalFilename,
          corpusSeq,
          isAdmin,
          userId,
          formatDownloadFilename,
        });
      } catch (err) {
        console.error('Download error:', err);
        onError(
          err instanceof Error
            ? `Download failed: ${err.message}`
            : 'Failed to download corpus archive.'
        );
      } finally {
        setDownloadingId(null);
      }
    },
    [isAdmin, userId, formatDownloadFilename, onError]
  );

  const handleCancelDownloadAll = () => {
    downloadAllAbortRef.current?.abort();
  };

  const handleDownloadAll = async () => {
    if (filteredTotal === 0 || downloadAllProgress) return;
    if (filteredTotal > MAX_DOWNLOAD_ALL_ARCHIVES) {
      onError(
        `Download All is capped at ${MAX_DOWNLOAD_ALL_ARCHIVES.toLocaleString()} archives in the browser. Filter by contributor, dataset, or use the CLI to pull large datasets.`
      );
      return;
    }

    const controller = new AbortController();
    downloadAllAbortRef.current = controller;
    onError(null);
    setDownloadAllProgress({ done: 0, total: filteredTotal });

    try {
      const warnings = await downloadAllMatchingCorpusArchives({
        filteredTotal,
        currentPage,
        uploads,
        effectiveViewScope,
        isAdmin,
        adminFilterMineOnly,
        canManageTraining,
        contributorFilter,
        statusFilter,
        datasetFilter,
        deferredSearchQuery,
        searchQuery,
        matchingContributorIds,
        sortArchives,
        computeArchiveSerialMap,
        signal: controller.signal,
        onProgress: setDownloadAllProgress,
      });
      if (warnings.length > 0) {
        onError(warnings[0]);
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error('Download all error:', err);
      onError(
        err instanceof Error
          ? `Bulk download failed: ${err.message}`
          : 'Failed to download all corpus archives.'
      );
    } finally {
      if (downloadAllAbortRef.current === controller) {
        downloadAllAbortRef.current = null;
      }
      setDownloadAllProgress(null);
    }
  };

  const handleUpdateStatus = useCallback(
    async (uploadId: string, newValue: 'queued' | 'in_training' | 'completed' | 'failed') => {
      if (!canManageTraining) return;
      try {
        onError(null);
        await updateSingleUploadTrainingStatus({ uploadId, newValue });
        await fetchUploads();
      } catch (err) {
        console.error('Status update error:', err);
        onError(err instanceof Error ? err.message : 'Could not update status');
      }
    },
    [canManageTraining, fetchUploads, onError]
  );

  return {
    downloadingId,
    downloadAllProgress,
    downloadAllAbortRef,
    handleDownloadRow,
    handleCancelDownloadAll,
    handleDownloadAll,
    handleUpdateStatus,
  };
}
