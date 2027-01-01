import type { UploadViewScope } from '../../lib/bulkDelete';
import { supabase, supabaseUrl } from '../../lib/supabase';
import { createArchiveLink, createArchiveLinks } from './archiveLinks.service';
import { buildStoreZipBlob, type ZipBundleEntry } from '../../lib/zipBundle';
import type { CorpusUpload, TrainingStatus } from '../../types/database';
import { askServer } from '../../lib/askServer';

export function triggerArchiveBlobDownload(blob: Blob, filename: string): void {
  const safeFilename = (filename || 'corpus.zip')
    .replace(/[/\\]/g, '_')
    .replace(/[^a-zA-Z0-9._-]/g, '_');
  const blobUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = safeFilename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(blobUrl);
}

export async function downloadSingleCorpusArchive(params: {
  storagePath: string;
  originalFilename: string;
  corpusSeq: number | null;
  isAdmin: boolean;
  userId?: string | null;
  formatDownloadFilename: (corpusSeq: number | null, originalFilename: string) => string;
}): Promise<void> {
  const { storagePath, originalFilename, corpusSeq, isAdmin, userId, formatDownloadFilename } = params;

  if (
    !storagePath ||
    /(^|\/)\.\.(\/|$)/.test(storagePath) ||
    (!isAdmin && userId && !storagePath.toLowerCase().startsWith(`${userId.toLowerCase()}/`))
  ) {
    throw new Error('Blocked unsafe or unauthorized archive path.');
  }

  const signedUrl = await createArchiveLink(storagePath, 60);

  const response = await askServer(signedUrl);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} while downloading archive`);
  }
  const blob = await response.blob();
  const downloadName = formatDownloadFilename(corpusSeq, originalFilename);
  triggerArchiveBlobDownload(blob, downloadName);
}

export async function downloadAllMatchingCorpusArchives(params: {
  filteredTotal: number;
  currentPage: number;
  uploads: CorpusUpload[];
  effectiveViewScope: UploadViewScope;
  isAdmin: boolean;
  adminFilterMineOnly: boolean;
  canManageTraining: boolean;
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
  signal: AbortSignal;
  onProgress: (progress: { done: number; total: number }) => void;
}): Promise<string[]> {
  const {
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
    signal,
    onProgress,
  } = params;

  let allMatchingRows: CorpusUpload[];
  if (currentPage === 0 && uploads.length >= filteredTotal && uploads.length > 0) {
    allMatchingRows = uploads;
  } else {
    const pageOffsets: number[] = [];
    const fetchPageSize = 500;
    for (let off = 0; off < filteredTotal; off += fetchPageSize) {
      pageOffsets.push(off);
    }
    const fetchedChunks = await Promise.all(
      pageOffsets.map(async (off) => {
        const { data, error } = await supabase.rpc('list_corpus_uploads_page', {
          p_scope: effectiveViewScope,
          p_mine_only: !isAdmin || adminFilterMineOnly,
          p_include_all_non_trashed_in_active: !canManageTraining,
          p_contributor_id:
            canManageTraining && contributorFilter !== 'all' ? contributorFilter : null,
          p_status_filter: statusFilter,
          p_dataset_name: datasetFilter,
          p_search: deferredSearchQuery.trim(),
          p_matching_contributor_ids: matchingContributorIds,
          p_sort_order: 'asc',
          p_limit: fetchPageSize,
          p_offset: off,
        });
        if (error) throw error;
        return (data || []) as CorpusUpload[];
      })
    );
    allMatchingRows = ([] as CorpusUpload[]).concat(...fetchedChunks);
  }
  if (signal.aborted) return [];

  const targets = sortArchives(allMatchingRows, {
    sortOrder: 'asc',
    trashView: effectiveViewScope,
  });
  const downloadSerialById = computeArchiveSerialMap(targets, 'asc');
  onProgress({ done: 0, total: targets.length });

  const signedUrlByPath = new Map<string, string>();
  const signFailures: string[] = [];
  const SIGN_CHUNK = 100;

  for (let i = 0; i < targets.length; i += SIGN_CHUNK) {
    if (signal.aborted) return [];
    const chunkPaths = Array.from(
      new Set(targets.slice(i, i + SIGN_CHUNK).map((t) => t.storage_path))
    );
    const signedList = await createArchiveLinks(chunkPaths, 300);
    for (const item of signedList) {
      if (item.path && item.signedUrl) {
        signedUrlByPath.set(item.path, item.signedUrl);
      } else if (item.path) {
        signFailures.push(item.path);
      }
    }
  }

  const CONCURRENCY = 8;
  const downloadedBytes = new Array<Uint8Array | null>(targets.length).fill(null);
  const failures: string[] = [...signFailures];
  let cursor = 0;
  let done = 0;

  const worker = async () => {
    while (cursor < targets.length && !signal.aborted) {
      const idx = cursor++;
      const upload = targets[idx];
      const url = signedUrlByPath.get(upload.storage_path);
      if (!url) {
        done += 1;
        onProgress({ done, total: targets.length });
        continue;
      }
      try {
        const res = await askServer(url, { signal });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        downloadedBytes[idx] = new Uint8Array(await res.arrayBuffer());
      } catch (err) {
        if (signal.aborted) return;
        failures.push(upload.original_filename || upload.batch_id);
        console.warn(`Failed downloading ${upload.original_filename}:`, err);
      } finally {
        if (!signal.aborted) {
          done += 1;
          onProgress({ done, total: targets.length });
        }
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, targets.length) }, () => worker())
  );
  if (signal.aborted) return [];

  const usedNames = new Set<string>();
  const entries: ZipBundleEntry[] = [];
  for (let idx = 0; idx < targets.length; idx++) {
    const bytes = downloadedBytes[idx];
    if (!bytes) continue;
    const upload = targets[idx];
    const serial = canManageTraining
      ? typeof upload.corpus_seq === 'number' && upload.corpus_seq > 0
        ? upload.corpus_seq
        : downloadSerialById.get(upload.id)
      : typeof upload.contributor_seq === 'number' && upload.contributor_seq > 0
        ? upload.contributor_seq
        : downloadSerialById.get(upload.id);
    let entryName =
      typeof serial === 'number' && serial > 0
        ? `corpus_${String(serial).padStart(6, '0')}.zip`
        : `corpus_${upload.batch_id}.zip`;
    if (usedNames.has(entryName)) {
      entryName = `corpus_${String(serial ?? 0).padStart(6, '0')}_${upload.batch_id.slice(0, 8)}.zip`;
    }
    usedNames.add(entryName);
    entries.push({ name: entryName, bytes });
  }

  if (entries.length === 0) {
    throw new Error('Could not download any corpus archives.');
  }

  const zipBlob = buildStoreZipBlob(entries);
  const isFiltered = Boolean(searchQuery || statusFilter !== 'all' || datasetFilter !== 'all');
  const bundleFilename = isFiltered
    ? `craftly-corpus-filtered-${entries.length}.zip`
    : `craftly-corpus-all-${entries.length}.zip`;
  triggerArchiveBlobDownload(zipBlob, bundleFilename);

  return failures.length > 0
    ? [
        `Downloaded ${entries.length}/${targets.length} archives; ${failures.length} failed (${failures.slice(0, 3).join(', ')}).`,
      ]
    : [];
}

export async function updateSingleUploadTrainingStatus(params: {
  uploadId: string;
  newValue: 'queued' | 'in_training' | 'completed' | 'failed';
}): Promise<void> {
  const { uploadId, newValue } = params;
  if (newValue === 'failed') {
    const { error } = await supabase
      .from('corpus_uploads')
      .update({
        status: 'failed',
        training_status: 'none',
        training_queued_at: null,
        training_queued_by: null,
      })
      .eq('id', uploadId);

    if (error) throw error;
    return;
  }

  // Bring back a failed row first (also one the server's check held); the training status alone does not.
  const { error: restoreError } = await supabase
    .from('corpus_uploads')
    .update({ status: 'queued' })
    .eq('id', uploadId)
    .eq('status', 'failed');
  if (restoreError) throw restoreError;

  if (!supabaseUrl) {
    throw new Error('Supabase URL is not configured.');
  }
  const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  if (sessionErr || !accessToken) {
    throw new Error('Your session has expired. Please sign in again.');
  }
  const nextTrainingStatus: TrainingStatus =
    newValue === 'in_training'
      ? 'in_training'
      : newValue === 'completed'
        ? 'completed'
        : 'none';
  const res = await askServer(`${supabaseUrl}/functions/v1/corpus-upload?action=training_status`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      uploadIds: [uploadId],
      trainingStatus: nextTrainingStatus,
    }),
  });
  const payload = (await res.json().catch(() => ({}))) as {
    error?: string;
    errors?: { id: string; reason: string }[];
  };
  if (!res.ok) {
    throw new Error(
      payload.error ||
        payload.errors?.[0]?.reason ||
        `Request failed with HTTP ${res.status}`
    );
  }
}
