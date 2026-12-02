import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase, BUCKET_NAME, formatBytes } from '../lib/supabase';
import { buildStoreZipBlob, type ZipBundleEntry } from '../lib/zipBundle';
import type { CorpusUpload, UploadStatus, UserProfile } from '../types/database';
import { 
  Download, 
  Search, 
  RefreshCw, 
  Clock, 
  CheckCircle2, 
  AlertCircle, 
  Loader2, 
  FileArchive, 
  Copy, 
  Check,
  ArrowUp,
  ArrowDown,
  X
} from 'lucide-react';

interface UploadsTableProps {
  adminFilterMineOnly?: boolean;
  refreshTrigger?: number;
}

export const UploadsTable: React.FC<UploadsTableProps> = ({
  adminFilterMineOnly = false,
  refreshTrigger = 0,
}) => {
  const { user, profile, isProfileLoading } = useAuth();
  const isResolvingProfile = isProfileLoading && !profile;
  const isAdmin = !isResolvingProfile && String(profile?.role || '').trim().toLowerCase() === 'admin';

  const [uploads, setUploads] = useState<CorpusUpload[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadAllProgress, setDownloadAllProgress] = useState<{ done: number; total: number } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  
  // Filtering & search states
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [datasetFilter, setDatasetFilter] = useState<string>('all');

  const tableContainerRef = useRef<HTMLDivElement>(null);
  const downloadAllAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      downloadAllAbortRef.current?.abort();
    };
  }, []);

  const handleScrollTop = () => {
    tableContainerRef.current?.scrollTo({
      top: 0,
      behavior: 'smooth',
    });
  };

  const handleScrollBottom = () => {
    if (!tableContainerRef.current) return;
    tableContainerRef.current.scrollTo({
      top: tableContainerRef.current.scrollHeight,
      behavior: 'smooth',
    });
  };

  // Fetch all uploads cleanly in paginated batches & enrich profile information
  const fetchUploads = useCallback(async () => {
    if (!user || isResolvingProfile) return;
    setLoading(true);
    setErrorMessage(null);

    try {
      const PAGE_SIZE = 1000;
      let uploadRows: CorpusUpload[] = [];
      let from = 0;

      while (true) {
        let query = supabase
          .from('corpus_uploads')
          .select('*')
          .order('created_at', { ascending: false })
          .range(from, from + PAGE_SIZE - 1);

        if (!isAdmin || adminFilterMineOnly) {
          query = query.eq('uploaded_by', user.id);
        }

        const { data, error } = await query;

        if (error) {
          throw error;
        }

        const batch = (data || []) as CorpusUpload[];
        uploadRows = uploadRows.concat(batch);

        if (batch.length < PAGE_SIZE) {
          break;
        }
        from += PAGE_SIZE;
      }

      if (isAdmin && uploadRows.length > 0) {
        const uniqueUserIds = Array.from(new Set(uploadRows.map((r) => r.uploaded_by)));
        const profileMap = new Map<string, UserProfile>();

        for (let i = 0; i < uniqueUserIds.length; i += 200) {
          const idChunk = uniqueUserIds.slice(i, i + 200);
          const { data: profilesData } = await supabase
            .from('profiles')
            .select('*')
            .in('id', idChunk);

          if (profilesData) {
            (profilesData as UserProfile[]).forEach((p) => profileMap.set(p.id, p));
          }
        }

        const enriched = uploadRows.map((upload) => ({
          ...upload,
          uploader_profile: profileMap.get(upload.uploaded_by) || null,
        }));

        setUploads(enriched);
      } else {
        setUploads(uploadRows);
      }
    } catch (err) {
      console.error('Error fetching corpus uploads:', err);
      setErrorMessage(err instanceof Error ? err.message : 'Failed to fetch uploads.');
    } finally {
      setLoading(false);
    }
  }, [user, isAdmin, isResolvingProfile, adminFilterMineOnly]);

  useEffect(() => {
    fetchUploads();

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel('corpus_uploads_realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'corpus_uploads' },
        () => {
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => {
            fetchUploads();
          }, 400);
        }
      )
      .subscribe();

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
    };
  }, [fetchUploads, refreshTrigger]);

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const blobUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(blobUrl);
  };

  // Download ZIP using Supabase createSignedUrl(storage_path, 60)
  const handleDownload = async (upload: CorpusUpload) => {
    setDownloadingId(upload.id);
    setErrorMessage(null);

    try {
      const { data, error } = await supabase.storage
        .from(BUCKET_NAME)
        .createSignedUrl(upload.storage_path, 60);

      if (error || !data?.signedUrl) {
        throw new Error(error?.message || 'Failed to generate signed download URL');
      }

      const response = await fetch(data.signedUrl);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} while downloading archive`);
      }
      const blob = await response.blob();
      triggerBlobDownload(blob, upload.original_filename);
    } catch (err) {
      console.error('Download error:', err);
      setErrorMessage(
        err instanceof Error
          ? `Download failed: ${err.message}`
          : 'Failed to download corpus archive.'
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const handleCancelDownloadAll = () => {
    downloadAllAbortRef.current?.abort();
  };

  const handleDownloadAll = async () => {
    if (filteredUploads.length === 0 || downloadAllProgress) return;

    const controller = new AbortController();
    downloadAllAbortRef.current = controller;
    setErrorMessage(null);

    // Order chronologically (#1..#N) inside the combined archive
    const targets = [...filteredUploads].sort(
      (a, b) => (serialById.get(a.id) ?? 0) - (serialById.get(b.id) ?? 0)
    );
    setDownloadAllProgress({ done: 0, total: targets.length });

    try {
      // 1. Batch-sign URLs in chunks of 100 with a 5-minute TTL
      const signedUrlByPath = new Map<string, string>();
      const signFailures: string[] = [];
      const SIGN_CHUNK = 100;

      for (let i = 0; i < targets.length; i += SIGN_CHUNK) {
        if (controller.signal.aborted) return;
        const chunkPaths = Array.from(new Set(targets.slice(i, i + SIGN_CHUNK).map((t) => t.storage_path)));
        const { data: signedList, error: signErr } = await supabase.storage
          .from(BUCKET_NAME)
          .createSignedUrls(chunkPaths, 300);

        if (signErr) {
          throw new Error(signErr.message || 'Failed to generate signed download URLs');
        }
        for (const item of signedList || []) {
          if (item.path && item.signedUrl) {
            signedUrlByPath.set(item.path, item.signedUrl);
          } else if (item.path) {
            signFailures.push(item.path);
          }
        }
      }

      // 2. Download all archives concurrently (bounded pool of 8)
      const CONCURRENCY = 8;
      const downloadedBytes = new Array<Uint8Array | null>(targets.length).fill(null);
      const failures: string[] = [...signFailures];
      let cursor = 0;
      let done = 0;

      const worker = async () => {
        while (cursor < targets.length && !controller.signal.aborted) {
          const idx = cursor++;
          const upload = targets[idx];
          const url = signedUrlByPath.get(upload.storage_path);
          if (!url) {
            done += 1;
            setDownloadAllProgress({ done, total: targets.length });
            continue;
          }
          try {
            const res = await fetch(url, { signal: controller.signal });
            if (!res.ok) {
              throw new Error(`HTTP ${res.status}`);
            }
            downloadedBytes[idx] = new Uint8Array(await res.arrayBuffer());
          } catch (err) {
            if (controller.signal.aborted) return;
            failures.push(upload.original_filename || upload.batch_id);
            console.warn(`Failed downloading ${upload.original_filename}:`, err);
          } finally {
            if (!controller.signal.aborted) {
              done += 1;
              setDownloadAllProgress({ done, total: targets.length });
            }
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, targets.length) }, () => worker())
      );
      if (controller.signal.aborted) return;

      // 3. Assemble combined ZIP with unique corpus_XXXXXX.zip filenames
      const usedNames = new Set<string>();
      const entries: ZipBundleEntry[] = [];
      for (let idx = 0; idx < targets.length; idx++) {
        const bytes = downloadedBytes[idx];
        if (!bytes) continue;
        const upload = targets[idx];
        const serial = serialById.get(upload.id);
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
      triggerBlobDownload(zipBlob, bundleFilename);

      if (failures.length > 0) {
        setErrorMessage(
          `Downloaded ${entries.length}/${targets.length} archives; ${failures.length} failed (${failures.slice(0, 3).join(', ')}).`
        );
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error('Download all error:', err);
      setErrorMessage(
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

  const handleUpdateStatus = async (uploadId: string, newStatus: UploadStatus) => {
    try {
      const { error } = await supabase
        .from('corpus_uploads')
        .update({ status: newStatus, updated_at: new Date().toISOString() })
        .eq('id', uploadId);

      if (error) throw error;
      fetchUploads();
    } catch (err) {
      console.error('Status update error:', err);
      setErrorMessage(err instanceof Error ? err.message : 'Could not update status');
    }
  };

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const uniqueDatasets = Array.from(new Set(uploads.map((u) => u.dataset_name)));

  // Compute sequential 1-based serial number per upload from corpus_seq or created_at order (never from filename)
  const serialById = new Map<string, number>();
  const chronological = [...uploads].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );
  chronological.forEach((item, idx) => {
    const seq = typeof item.corpus_seq === 'number' && item.corpus_seq > 0 ? item.corpus_seq : idx + 1;
    serialById.set(item.id, seq);
  });

  const filteredUploads = uploads.filter((u) => {
    const matchesSearch =
      !searchQuery ||
      u.original_filename.toLowerCase().includes(searchQuery.toLowerCase()) ||
      u.batch_id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      u.dataset_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (u.uploader_profile?.email &&
        u.uploader_profile.email.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (u.uploader_profile?.full_name &&
        u.uploader_profile.full_name.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesStatus = statusFilter === 'all' || u.status === statusFilter;
    const matchesDataset = datasetFilter === 'all' || u.dataset_name === datasetFilter;

    return matchesSearch && matchesStatus && matchesDataset;
  });

  // Strict Monochrome Light-Mode Status Badges
  const getStatusBadge = (status: UploadStatus) => {
    switch (status) {
      case 'queued':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded text-[11px] font-mono font-medium bg-zinc-100 text-zinc-800 border border-zinc-300 whitespace-nowrap shrink-0">
            <Clock className="w-3 h-3 text-zinc-600" />
            <span>Queued</span>
          </span>
        );
      case 'processing':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded text-[11px] font-mono font-medium bg-zinc-200 text-black border border-zinc-400 animate-pulse whitespace-nowrap shrink-0">
            <Loader2 className="w-3 h-3 text-black animate-spin" />
            <span>Processing</span>
          </span>
        );
      case 'completed':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded text-[11px] font-mono font-bold bg-black text-white whitespace-nowrap shrink-0">
            <CheckCircle2 className="w-3 h-3 text-white" />
            <span>Completed</span>
          </span>
        );
      case 'failed':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded text-[11px] font-mono font-medium bg-white text-zinc-500 border border-zinc-300 line-through whitespace-nowrap shrink-0">
            <AlertCircle className="w-3 h-3 text-zinc-500" />
            <span>Failed</span>
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className="w-full bg-white border border-zinc-200 rounded-xl p-6 sm:p-7 shadow-sm">
      {/* Top Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6 pb-5 border-b border-zinc-200">
        <div>
          <div className="flex items-center space-x-2">
            <h2 className="text-lg font-bold text-black tracking-tight">
              {isAdmin && !adminFilterMineOnly ? 'Corpus Archives — Admin Oversight' : 'My Upload History'}
            </h2>
            <span className="text-[10px] px-2 py-0.5 rounded font-mono font-bold bg-zinc-100 text-zinc-800 border border-zinc-200">
              {filteredUploads.length} {filteredUploads.length === 1 ? 'archive' : 'archives'}
            </span>
          </div>
          <p className="text-xs text-zinc-600 mt-1">
            {isAdmin && !adminFilterMineOnly
              ? 'Showing all team contributor uploads across the organization with signed download links.'
              : 'All archives you uploaded to Supabase Storage with cryptographic batch IDs.'}
          </p>
        </div>

        {/* Search & Actions Bar */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Search Box */}
          <div className="relative min-w-[180px] flex-1 sm:flex-initial">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by name, ID..."
              className="w-full sm:w-52 bg-[#FAFAFA] border border-zinc-300 focus:border-black focus:ring-1 focus:ring-black rounded-lg pl-8 pr-3 py-1.5 text-xs text-black placeholder-zinc-400 transition-colors"
            />
          </div>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-[#FAFAFA] border border-zinc-300 text-zinc-800 rounded-lg px-2.5 py-1.5 text-xs focus:border-black focus:outline-none transition-colors"
          >
            <option value="all">All Statuses</option>
            <option value="queued">Queued</option>
            <option value="processing">Processing</option>
            <option value="completed">Completed</option>
            <option value="failed">Failed</option>
          </select>

          {/* Dataset Filter */}
          {uniqueDatasets.length > 1 && (
            <select
              value={datasetFilter}
              onChange={(e) => setDatasetFilter(e.target.value)}
              className="bg-[#FAFAFA] border border-zinc-300 text-zinc-800 rounded-lg px-2.5 py-1.5 text-xs focus:border-black focus:outline-none transition-colors"
            >
              <option value="all">All Datasets</option>
              {uniqueDatasets.map((ds) => (
                <option key={ds} value={ds}>{ds}</option>
              ))}
            </select>
          )}

          {/* Refresh Button */}
          <button
            type="button"
            onClick={fetchUploads}
            disabled={loading}
            className="p-2 rounded-lg border border-zinc-300 hover:border-zinc-500 bg-white text-zinc-700 hover:text-black transition-colors disabled:opacity-50"
            title="Refresh uploads"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-black' : ''}`} />
          </button>

          {/* Quick Scroll Controls */}
          <div className="inline-flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleScrollTop}
              className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border border-zinc-300 hover:border-zinc-500 bg-white hover:bg-zinc-50 text-xs font-medium text-zinc-800 hover:text-black transition-colors whitespace-nowrap"
              title="Scroll to top (newest uploads)"
            >
              <ArrowUp className="w-3 h-3 text-black" />
              <span>Top</span>
            </button>
            <button
              type="button"
              onClick={handleScrollBottom}
              className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border border-zinc-300 hover:border-zinc-500 bg-white hover:bg-zinc-50 text-xs font-medium text-zinc-800 hover:text-black transition-colors whitespace-nowrap"
              title="Scroll to bottom (oldest uploads)"
            >
              <ArrowDown className="w-3 h-3 text-black" />
              <span>Bottom</span>
            </button>
          </div>

          {/* Download All Filtered Archives */}
          {downloadAllProgress ? (
            <div className="inline-flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-black text-white text-xs font-semibold opacity-90 whitespace-nowrap"
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                <span className="font-mono">
                  Bundling {downloadAllProgress.done}/{downloadAllProgress.total}
                </span>
              </button>
              <button
                type="button"
                onClick={handleCancelDownloadAll}
                className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border border-zinc-300 hover:border-black bg-white hover:bg-zinc-50 text-xs font-medium text-black transition-colors whitespace-nowrap"
                title="Cancel bulk download"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleDownloadAll}
              disabled={loading || filteredUploads.length === 0}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-black hover:bg-zinc-800 text-white text-xs font-semibold shadow-sm transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              title="Bundle and download all listed corpus ZIPs in one .zip archive"
            >
              <Download className="w-3.5 h-3.5 text-white shrink-0" />
              <span>Download All ({filteredUploads.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* Bulk download progress bar */}
      {downloadAllProgress && (
        <div className="mb-4 p-3 rounded-lg bg-[#FAFAFA] border border-zinc-200 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-mono text-zinc-700">
            <span>Downloading &amp; bundling {downloadAllProgress.total} corpus ZIPs into a single archive...</span>
            <span className="font-bold text-black">
              {downloadAllProgress.done}/{downloadAllProgress.total} (
              {Math.round((downloadAllProgress.done / Math.max(downloadAllProgress.total, 1)) * 100)}%)
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-zinc-200 overflow-hidden">
            <div
              className="h-full bg-black transition-all duration-150"
              style={{
                width: `${Math.round((downloadAllProgress.done / Math.max(downloadAllProgress.total, 1)) * 100)}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Error alert */}
      {errorMessage && (
        <div className="mb-4 p-3 rounded-lg bg-zinc-100 border border-zinc-300 text-black text-xs flex items-center space-x-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-black" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Scrollable Table Container with Sticky Header */}
      <div
        ref={tableContainerRef}
        className="max-h-[500px] overflow-y-auto overflow-x-auto rounded-lg border border-zinc-200 bg-white"
      >
        <table className="w-full text-left border-collapse">
          <thead className="sticky top-0 z-10 bg-zinc-50 shadow-[0_1px_0_0_#e4e4e7]">
            <tr className="bg-zinc-50 text-[10px] font-mono uppercase tracking-wider text-zinc-600">
              <th className="py-3 px-4">Archive / Filename</th>
              {isAdmin && !adminFilterMineOnly && (
                <th className="py-3 px-4">Contributor</th>
              )}
              <th className="py-3 px-4">Dataset & Version</th>
              <th className="py-3 px-4">Size</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4">Timestamp</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 text-xs">
            {loading && uploads.length === 0 ? (
              <tr>
                <td colSpan={isAdmin ? 7 : 6} className="py-12 text-center text-zinc-500">
                  <div className="flex flex-col items-center justify-center space-y-2">
                    <Loader2 className="w-5 h-5 text-black animate-spin" />
                    <span className="font-mono text-xs text-zinc-600">Loading archive records...</span>
                  </div>
                </td>
              </tr>
            ) : filteredUploads.length === 0 ? (
              <tr>
                <td colSpan={isAdmin ? 7 : 6} className="py-12 text-center text-zinc-500">
                  <div className="flex flex-col items-center justify-center space-y-2">
                    <FileArchive className="w-8 h-8 text-zinc-300" />
                    <p className="font-medium text-zinc-700">No corpus archives found</p>
                    <p className="text-[11px] text-zinc-500">
                      Upload your first <code className="text-black font-mono bg-zinc-100 px-1 rounded">corpus.zip</code> using the zone above.
                    </p>
                  </div>
                </td>
              </tr>
            ) : (
              filteredUploads.map((upload) => {
                const uploaderName =
                  upload.uploader_profile?.full_name ||
                  upload.uploader_profile?.email ||
                  `User ${upload.uploaded_by.slice(0, 8)}`;

                const isMine = upload.uploaded_by === user?.id;
                const serialNumber = serialById.get(upload.id) ?? 1;

                return (
                  <tr 
                    key={upload.id} 
                    className="hover:bg-zinc-50 transition-colors"
                  >
                    {/* Archive / Filename & Batch */}
                    <td className="py-3 px-4">
                      <div className="flex items-start space-x-2.5">
                        <div className="p-1.5 rounded bg-zinc-100 text-black shrink-0 mt-0.5 border border-zinc-200">
                          <FileArchive className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-zinc-100 text-black border border-zinc-300 shrink-0 whitespace-nowrap">
                              #{serialNumber}
                            </span>
                            <span className="font-semibold text-black font-mono truncate max-w-[180px] sm:max-w-[240px]" title={upload.original_filename}>
                              {upload.original_filename}
                            </span>
                          </div>
                          <div className="flex items-center space-x-1.5 mt-0.5">
                            <span 
                              className="text-[10px] font-mono text-zinc-500 truncate max-w-[130px]"
                              title={upload.batch_id}
                            >
                              id: {upload.batch_id.slice(0, 8)}...
                            </span>
                            <button
                              onClick={() => handleCopy(upload.batch_id, `batch-${upload.id}`)}
                              className="text-zinc-400 hover:text-black transition-colors"
                              title="Copy batch ID"
                            >
                              {copiedId === `batch-${upload.id}` ? (
                                <Check className="w-3 h-3 text-black" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Contributor (Admin view only) */}
                    {isAdmin && !adminFilterMineOnly && (
                      <td className="py-3 px-4">
                        <div className="flex items-center space-x-2">
                          <div className="w-6 h-6 rounded-full bg-zinc-100 text-black border border-zinc-300 flex items-center justify-center text-[10px] font-bold shrink-0">
                            {uploaderName.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="font-medium text-zinc-900 truncate max-w-[120px]">
                              {uploaderName}
                            </div>
                            {isMine && (
                              <span className="text-[10px] text-zinc-500 font-mono">
                                (You)
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                    )}

                    {/* Dataset & Version */}
                    <td className="py-3 px-4">
                      <div className="space-y-0.5 font-mono">
                        <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold bg-zinc-100 text-zinc-900 border border-zinc-200 whitespace-nowrap">
                          {upload.dataset_name}
                        </span>
                        <div className="text-[10px] text-zinc-500">
                          ver: {upload.model_version}
                        </div>
                      </div>
                    </td>

                    {/* Size */}
                    <td className="py-3 px-4 font-mono text-zinc-800 whitespace-nowrap">
                      {formatBytes(upload.file_size_bytes)}
                    </td>

                    {/* Status */}
                    <td className="py-3 px-4">
                      {getStatusBadge(upload.status)}

                      {/* Admin Quick Status Toggle */}
                      {isAdmin && (
                        <div className="mt-1">
                          <select
                            value={upload.status}
                            onChange={(e) => handleUpdateStatus(upload.id, e.target.value as UploadStatus)}
                            className="bg-white border border-zinc-300 text-[10px] text-zinc-700 rounded px-1.5 py-0.5 hover:border-zinc-500 focus:outline-none"
                            title="Admin: override pipeline status"
                          >
                            <option value="queued">Set: Queued</option>
                            <option value="processing">Set: Processing</option>
                            <option value="completed">Set: Completed</option>
                            <option value="failed">Set: Failed</option>
                          </select>
                        </div>
                      )}
                    </td>

                    {/* Timestamp */}
                    <td className="py-3 px-4 font-mono text-zinc-700 text-[11px] whitespace-nowrap">
                      {new Date(upload.created_at).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                      })}{' '}
                      <span className="text-zinc-500">
                        {new Date(upload.created_at).toLocaleTimeString(undefined, {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </td>

                    {/* Actions: Download ZIP */}
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => handleDownload(upload)}
                        disabled={downloadingId === upload.id}
                        className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-black text-white hover:bg-zinc-800 shadow-sm transition-all disabled:opacity-50 whitespace-nowrap shrink-0"
                        title="Generate 60-second signed URL and download"
                      >
                        {downloadingId === upload.id ? (
                          <>
                            <Loader2 className="w-3 h-3 animate-spin text-white" />
                            <span>Signing...</span>
                          </>
                        ) : (
                          <>
                            <Download className="w-3 h-3 text-white" />
                            <span>Download ZIP</span>
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Footer Info */}
      <div className="mt-4 flex flex-col sm:flex-row items-center justify-between text-[11px] text-zinc-500 font-mono gap-2">
        <span>
          60-second cryptographic signed URLs for all archive downloads.
        </span>
        <div className="flex items-center space-x-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-black" />
          <span className="text-zinc-700">Realtime Sync Active</span>
        </div>
      </div>
    </div>
  );
};
