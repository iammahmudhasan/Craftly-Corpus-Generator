import React, { useEffect, useState, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase, BUCKET_NAME, formatBytes } from '../lib/supabase';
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
  Check
} from 'lucide-react';

interface UploadsTableProps {
  adminFilterMineOnly?: boolean;
  refreshTrigger?: number;
}

export const UploadsTable: React.FC<UploadsTableProps> = ({
  adminFilterMineOnly = false,
  refreshTrigger = 0,
}) => {
  const { user, role } = useAuth();
  const isAdmin = role === 'admin';

  const [uploads, setUploads] = useState<CorpusUpload[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  
  // Filtering & search states
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [datasetFilter, setDatasetFilter] = useState<string>('all');

  // Fetch uploads & associated profile information
  const fetchUploads = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setErrorMessage(null);

    try {
      let query = supabase
        .from('corpus_uploads')
        .select('*')
        .order('created_at', { ascending: false });

      // If contributor or if admin chose "My Uploads Only", filter to own uploads
      if (!isAdmin || adminFilterMineOnly) {
        query = query.eq('uploaded_by', user.id);
      }

      const { data, error } = await query;

      if (error) {
        throw error;
      }

      const uploadRows = (data || []) as CorpusUpload[];

      // If admin, fetch profiles to enrich uploader info
      if (isAdmin && uploadRows.length > 0) {
        const uniqueUserIds = Array.from(new Set(uploadRows.map((r) => r.uploaded_by)));
        const { data: profilesData } = await supabase
          .from('profiles')
          .select('*')
          .in('id', uniqueUserIds);

        const profileMap = new Map<string, UserProfile>();
        if (profilesData) {
          (profilesData as UserProfile[]).forEach((p) => profileMap.set(p.id, p));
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
  }, [user, isAdmin, adminFilterMineOnly]);

  useEffect(() => {
    fetchUploads();

    // Real-time subscription to corpus_uploads table
    const channel = supabase
      .channel('corpus_uploads_realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'corpus_uploads' },
        () => {
          fetchUploads();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchUploads, refreshTrigger]);

  // Download ZIP using Supabase createSignedUrl(storage_path, 60)
  const handleDownload = async (upload: CorpusUpload) => {
    setDownloadingId(upload.id);
    setErrorMessage(null);

    try {
      // Create a 60-second temporary signed download URL
      const { data, error } = await supabase.storage
        .from(BUCKET_NAME)
        .createSignedUrl(upload.storage_path, 60);

      if (error || !data?.signedUrl) {
        throw new Error(error?.message || 'Failed to generate signed download URL');
      }

      // Trigger automatic file download
      const response = await fetch(data.signedUrl);
      const blob = await response.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = upload.original_filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(blobUrl);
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

  // Admin status update action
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

  // Copy helper
  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Unique dataset names for filter dropdown
  const uniqueDatasets = Array.from(new Set(uploads.map((u) => u.dataset_name)));

  // Client-side filtering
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

  const getStatusBadge = (status: UploadStatus) => {
    switch (status) {
      case 'queued':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full text-xs font-mono font-medium bg-amber-500/10 text-amber-300 border border-amber-500/25">
            <Clock className="w-3 h-3 text-amber-400" />
            <span>Queued</span>
          </span>
        );
      case 'processing':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full text-xs font-mono font-medium bg-sky-500/10 text-sky-300 border border-sky-500/25 animate-pulse">
            <Loader2 className="w-3 h-3 text-sky-400 animate-spin" />
            <span>Processing</span>
          </span>
        );
      case 'completed':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full text-xs font-mono font-medium bg-emerald-500/10 text-emerald-300 border border-emerald-500/25">
            <CheckCircle2 className="w-3 h-3 text-emerald-400" />
            <span>Completed</span>
          </span>
        );
      case 'failed':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full text-xs font-mono font-medium bg-rose-500/10 text-rose-300 border border-rose-500/25">
            <AlertCircle className="w-3 h-3 text-rose-400" />
            <span>Failed</span>
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className="w-full bg-zinc-900/70 border border-zinc-800 rounded-2xl p-6 sm:p-8 backdrop-blur-md shadow-xl">
      {/* Top Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6 pb-6 border-b border-zinc-800/80">
        <div>
          <div className="flex items-center space-x-2">
            <h2 className="text-xl font-bold tracking-tight text-white">
              {isAdmin && !adminFilterMineOnly ? 'Corpus Archives — Admin Oversight' : 'My Upload History'}
            </h2>
            <span className="text-xs px-2.5 py-0.5 rounded-full font-mono bg-zinc-800 text-zinc-300 border border-zinc-700">
              {filteredUploads.length} {filteredUploads.length === 1 ? 'archive' : 'archives'}
            </span>
          </div>
          <p className="text-xs text-zinc-400 mt-1">
            {isAdmin && !adminFilterMineOnly
              ? 'Showing all team contributor uploads across the organization with signed download links.'
              : 'All archives you uploaded to Supabase Storage with cryptographic batch IDs.'}
          </p>
        </div>

        {/* Search & Actions Bar */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Search Box */}
          <div className="relative min-w-[200px] flex-1 sm:flex-initial">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by name, ID..."
              className="w-full sm:w-56 bg-zinc-950 border border-zinc-800 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 rounded-xl pl-8 pr-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 transition-colors"
            />
          </div>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-zinc-950 border border-zinc-800 text-zinc-300 rounded-xl px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none transition-colors"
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
              className="bg-zinc-950 border border-zinc-800 text-zinc-300 rounded-xl px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none transition-colors"
            >
              <option value="all">All Datasets</option>
              {uniqueDatasets.map((ds) => (
                <option key={ds} value={ds}>{ds}</option>
              ))}
            </select>
          )}

          {/* Refresh Button */}
          <button
            onClick={fetchUploads}
            disabled={loading}
            className="p-2 rounded-xl border border-zinc-800 hover:border-zinc-700 bg-zinc-950 text-zinc-400 hover:text-zinc-200 transition-colors disabled:opacity-50"
            title="Refresh uploads"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-emerald-400' : ''}`} />
          </button>
        </div>
      </div>

      {/* Error alert */}
      {errorMessage && (
        <div className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center space-x-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Table Container */}
      <div className="overflow-x-auto rounded-xl border border-zinc-800/80 bg-zinc-950/40">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-zinc-800 bg-zinc-950/80 text-[11px] font-mono uppercase tracking-wider text-zinc-400">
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
          <tbody className="divide-y divide-zinc-800/60 text-xs">
            {loading && uploads.length === 0 ? (
              <tr>
                <td colSpan={isAdmin ? 7 : 6} className="py-12 text-center text-zinc-500">
                  <div className="flex flex-col items-center justify-center space-y-2">
                    <Loader2 className="w-6 h-6 text-emerald-400 animate-spin" />
                    <span>Loading archive records...</span>
                  </div>
                </td>
              </tr>
            ) : filteredUploads.length === 0 ? (
              <tr>
                <td colSpan={isAdmin ? 7 : 6} className="py-12 text-center text-zinc-500">
                  <div className="flex flex-col items-center justify-center space-y-2">
                    <FileArchive className="w-8 h-8 text-zinc-600" />
                    <p className="font-medium text-zinc-400">No corpus archives found</p>
                    <p className="text-[11px] text-zinc-600">
                      Upload your first <code className="text-zinc-400 font-mono">corpus.zip</code> using the zone above.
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

                return (
                  <tr 
                    key={upload.id} 
                    className="hover:bg-zinc-900/50 transition-colors group"
                  >
                    {/* Archive / Filename & Batch */}
                    <td className="py-3.5 px-4">
                      <div className="flex items-start space-x-2.5">
                        <div className="p-1.5 rounded-lg bg-zinc-800/80 text-emerald-400 shrink-0 mt-0.5">
                          <FileArchive className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-zinc-100 font-mono flex items-center space-x-2">
                            <span className="truncate max-w-[200px] sm:max-w-[260px]" title={upload.original_filename}>
                              {upload.original_filename}
                            </span>
                          </div>
                          <div className="flex items-center space-x-2 mt-0.5">
                            <span 
                              className="text-[10px] font-mono text-zinc-500 truncate max-w-[140px]"
                              title={upload.batch_id}
                            >
                              id: {upload.batch_id.slice(0, 8)}...
                            </span>
                            <button
                              onClick={() => handleCopy(upload.batch_id, `batch-${upload.id}`)}
                              className="text-zinc-600 hover:text-zinc-300 transition-colors"
                              title="Copy full batch ID"
                            >
                              {copiedId === `batch-${upload.id}` ? (
                                <Check className="w-3 h-3 text-emerald-400" />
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
                      <td className="py-3.5 px-4">
                        <div className="flex items-center space-x-2">
                          <div className="w-6 h-6 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-700 flex items-center justify-center text-[10px] font-bold">
                            {uploaderName.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="font-medium text-zinc-200 truncate max-w-[130px]">
                              {uploaderName}
                            </div>
                            {isMine && (
                              <span className="text-[10px] text-emerald-400 font-mono">
                                (You)
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                    )}

                    {/* Dataset & Version */}
                    <td className="py-3.5 px-4">
                      <div className="space-y-0.5 font-mono">
                        <span className="inline-block px-2 py-0.5 rounded text-[11px] font-semibold bg-zinc-800/80 text-zinc-200 border border-zinc-700/60">
                          {upload.dataset_name}
                        </span>
                        <div className="text-[10px] text-zinc-500">
                          ver: {upload.model_version}
                        </div>
                      </div>
                    </td>

                    {/* Size */}
                    <td className="py-3.5 px-4 font-mono text-zinc-300">
                      {formatBytes(upload.file_size_bytes)}
                    </td>

                    {/* Status */}
                    <td className="py-3.5 px-4">
                      {getStatusBadge(upload.status)}

                      {/* Admin Quick Status Toggle */}
                      {isAdmin && (
                        <div className="mt-1">
                          <select
                            value={upload.status}
                            onChange={(e) => handleUpdateStatus(upload.id, e.target.value as UploadStatus)}
                            className="bg-zinc-950 border border-zinc-800 text-[10px] text-zinc-400 rounded px-1.5 py-0.5 hover:border-zinc-700 focus:outline-none"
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
                    <td className="py-3.5 px-4 font-mono text-zinc-400 text-[11px] whitespace-nowrap">
                      {new Date(upload.created_at).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                      })}{' '}
                      <span className="text-zinc-600">
                        {new Date(upload.created_at).toLocaleTimeString(undefined, {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </td>

                    {/* Actions: Download ZIP */}
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center space-x-2">
                        <button
                          onClick={() => handleDownload(upload)}
                          disabled={downloadingId === upload.id}
                          className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/10 hover:bg-emerald-500 text-emerald-400 hover:text-zinc-950 border border-emerald-500/30 hover:border-emerald-500 transition-all shadow-sm disabled:opacity-50"
                          title="Generate 60-second signed URL and download"
                        >
                          {downloadingId === upload.id ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Signing...</span>
                            </>
                          ) : (
                            <>
                              <Download className="w-3.5 h-3.5" />
                              <span>Download ZIP</span>
                            </>
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Footer Info */}
      <div className="mt-4 flex flex-col sm:flex-row items-center justify-between text-[11px] text-zinc-500 gap-2">
        <span>
          Downloads are secured with short-lived 60-second cryptographic signed URLs.
        </span>
        <div className="flex items-center space-x-1">
          <span className="w-2 h-2 rounded-full bg-emerald-400" />
          <span>Realtime Supabase Sync Active</span>
        </div>
      </div>
    </div>
  );
};
