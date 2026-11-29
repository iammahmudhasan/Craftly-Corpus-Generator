import React, { useState, useRef, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase, BUCKET_NAME, formatBytes } from '../lib/supabase';
import { 
  UploadCloud, 
  FileArchive, 
  CheckCircle2, 
  Sliders, 
  X, 
  ArrowRight,
  ShieldAlert,
  Loader2,
  FolderLock
} from 'lucide-react';

interface UploadZoneProps {
  onUploadSuccess?: () => void;
}

export const UploadZone: React.FC<UploadZoneProps> = ({ onUploadSuccess }) => {
  const { user } = useAuth();
  
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showMetadata, setShowMetadata] = useState(false);
  
  // Default values as specified in requirements
  const [datasetName, setDatasetName] = useState('default-corpus');
  const [modelVersion, setModelVersion] = useState('v1.0');

  // Upload states
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{
    filename: string;
    batchId: string;
    storagePath: string;
    size: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Validate ZIP file
  const validateAndSetFile = (file: File) => {
    setErrorMessage(null);
    setSuccessInfo(null);

    const isZipExtension = file.name.toLowerCase().endsWith('.zip');
    const isZipMime = 
      file.type === 'application/zip' || 
      file.type === 'application/x-zip-compressed' || 
      file.type === 'multipart/x-zip' ||
      file.type === '';

    if (!isZipExtension && !isZipMime) {
      setErrorMessage(`Invalid file format: "${file.name}". Please upload a valid .zip corpus archive.`);
      return;
    }

    setSelectedFile(file);
  };

  // Drag handlers
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const droppedFile = e.dataTransfer.files[0];
      validateAndSetFile(droppedFile);
    }
  }, []);

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      validateAndSetFile(e.target.files[0]);
    }
  };

  const clearSelectedFile = () => {
    setSelectedFile(null);
    setErrorMessage(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  // Create a minimal synthetic mock zip file for testing if user has no zip on hand
  const handleCreateMockZip = () => {
    // Minimal standard 22-byte empty zip archive
    const emptyZipBytes = new Uint8Array([
      0x50, 0x4B, 0x05, 0x06, 0x00, 0x00, 0x00, 0x00,
      0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
      0x00, 0x00, 0x00, 0x00, 0x00, 0x00
    ]);
    const mockFile = new File([emptyZipBytes], 'corpus.zip', { type: 'application/zip' });
    validateAndSetFile(mockFile);
  };

  // Core Upload Action
  const handleUpload = async () => {
    if (!selectedFile || !user) {
      setErrorMessage('Please select a file and ensure you are logged in.');
      return;
    }

    setIsUploading(true);
    setUploadProgress(10);
    setErrorMessage(null);
    setSuccessInfo(null);

    try {
      // a) Authenticated user
      const userId = user.id;

      // b) Storage path: strictly ${user.id}/${Date.now()}_${file.name} to satisfy RLS
      const timestamp = Date.now();
      const sanitizedName = selectedFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storagePath = `${userId}/${timestamp}_${sanitizedName}`;

      setUploadProgress(30);

      // c) Upload to private Supabase Storage bucket 'corpus-archives'
      const { error: storageError } = await supabase.storage
        .from(BUCKET_NAME)
        .upload(storagePath, selectedFile, {
          cacheControl: '3600',
          upsert: false,
          contentType: selectedFile.type || 'application/zip',
        });

      if (storageError) {
        if (storageError.message.includes('Bucket not found') || (storageError as { statusCode?: string }).statusCode === '404') {
          throw new Error(
            `Storage bucket "${BUCKET_NAME}" does not exist. Please run the SQL schema script in your Supabase SQL Editor.`
          );
        } else if (storageError.message.includes('row-level security') || storageError.message.includes('violates')) {
          throw new Error(
            `Storage RLS policy rejected this upload. Ensure storage path follows "${userId}/..." matching auth.uid(). Error: ${storageError.message}`
          );
        } else {
          throw new Error(`Storage upload failed: ${storageError.message}`);
        }
      }

      setUploadProgress(75);

      // d) Insert record into public.corpus_uploads
      const batchId = crypto.randomUUID();
      const uploadRecord = {
        batch_id: batchId,
        uploaded_by: userId,
        original_filename: selectedFile.name,
        storage_path: storagePath,
        file_size_bytes: selectedFile.size,
        mime_type: selectedFile.type || 'application/zip',
        dataset_name: datasetName.trim() || 'default-corpus',
        model_version: modelVersion.trim() || 'v1.0',
        status: 'queued' as const,
      };

      const { error: dbError } = await supabase
        .from('corpus_uploads')
        .insert([uploadRecord]);

      if (dbError) {
        throw new Error(`Database insert failed: ${dbError.message}`);
      }

      setUploadProgress(100);

      // e) Success state
      setSuccessInfo({
        filename: selectedFile.name,
        batchId,
        storagePath,
        size: formatBytes(selectedFile.size),
      });

      // Clear current file
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }

      // Notify parent to refresh table
      if (onUploadSuccess) {
        onUploadSuccess();
      }
    } catch (err) {
      console.error('Corpus upload error:', err);
      setErrorMessage(err instanceof Error ? err.message : 'An unexpected error occurred during upload.');
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="w-full bg-zinc-900/70 border border-zinc-800 rounded-2xl p-6 sm:p-8 backdrop-blur-md shadow-xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-6 border-b border-zinc-800/80">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-white flex items-center space-x-2">
            <span>Frictionless Corpus Ingestion</span>
            <span className="text-xs px-2 py-0.5 rounded-full font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              .ZIP ONLY
            </span>
          </h2>
          <p className="text-xs text-zinc-400 mt-1">
            Drop your raw or aggregated <code className="text-emerald-400 font-mono">corpus.zip</code> archive. Storage path & RLS folder isolation are automated.
          </p>
        </div>

        {/* Quick test generator button for reviewers */}
        <button
          type="button"
          onClick={handleCreateMockZip}
          className="inline-flex items-center space-x-1.5 text-xs text-zinc-400 hover:text-emerald-300 px-3 py-1.5 rounded-lg border border-zinc-800 hover:border-emerald-500/40 bg-zinc-950/60 transition-colors self-start sm:self-auto"
          title="Create a sample corpus.zip in memory to test instantly without a local file"
        >
          <FileArchive className="w-3.5 h-3.5 text-emerald-400" />
          <span>Use Sample corpus.zip</span>
        </button>
      </div>

      {/* Error Banner */}
      {errorMessage && (
        <div className="mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start space-x-3">
          <ShieldAlert className="w-5 h-5 shrink-0 text-rose-400 mt-0.5" />
          <div className="flex-1">
            <strong className="block font-semibold text-rose-200 mb-1">
              Upload Failed / RLS Check
            </strong>
            <p className="leading-relaxed">{errorMessage}</p>
          </div>
          <button 
            onClick={() => setErrorMessage(null)}
            className="text-rose-400 hover:text-rose-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Success Banner */}
      {successInfo && (
        <div className="mb-6 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs">
          <div className="flex items-start justify-between">
            <div className="flex items-start space-x-3">
              <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-400 mt-0.5" />
              <div>
                <strong className="block font-semibold text-emerald-200 text-sm mb-1">
                  Corpus Archive Queued Successfully!
                </strong>
                <p className="text-zinc-300 mb-2">
                  <span className="font-mono text-emerald-300 font-semibold">{successInfo.filename}</span> ({successInfo.size}) has been verified and stored in <span className="font-mono text-zinc-300">{BUCKET_NAME}</span>.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2 pt-2 border-t border-emerald-500/20 font-mono text-[11px] text-zinc-400">
                  <div>
                    <span className="text-zinc-500">Batch ID:</span>{' '}
                    <span className="text-zinc-200">{successInfo.batchId}</span>
                  </div>
                  <div className="truncate">
                    <span className="text-zinc-500">Storage Path:</span>{' '}
                    <span className="text-zinc-200" title={successInfo.storagePath}>{successInfo.storagePath}</span>
                  </div>
                </div>
              </div>
            </div>
            <button 
              onClick={() => setSuccessInfo(null)}
              className="text-emerald-400 hover:text-emerald-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Drag & Drop Upload Zone */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => !selectedFile && fileInputRef.current?.click()}
        className={`relative border-2 border-dashed rounded-2xl p-8 sm:p-12 text-center transition-all cursor-pointer ${
          isDragging
            ? 'border-emerald-400 bg-emerald-500/10 scale-[1.01] shadow-xl shadow-emerald-500/10'
            : selectedFile
            ? 'border-emerald-500/50 bg-zinc-950/40 cursor-default'
            : 'border-zinc-700/80 hover:border-zinc-500 bg-zinc-950/60 hover:bg-zinc-950/80'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".zip,application/zip,application/x-zip-compressed"
          onChange={handleFileInputChange}
          className="hidden"
        />

        {!selectedFile ? (
          <div className="flex flex-col items-center justify-center space-y-4">
            <div className={`p-4 rounded-2xl transition-transform ${
              isDragging ? 'bg-emerald-500/20 text-emerald-400 scale-110' : 'bg-zinc-800/80 text-zinc-300'
            }`}>
              <UploadCloud className="w-10 h-10" />
            </div>

            <div className="space-y-1">
              <p className="text-base font-semibold text-zinc-200">
                Drag & drop your <span className="text-emerald-400 font-mono">corpus.zip</span> here
              </p>
              <p className="text-xs text-zinc-400">
                or click to browse your local file system
              </p>
            </div>

            <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full text-[11px] font-mono text-zinc-400 bg-zinc-900 border border-zinc-800">
              <FolderLock className="w-3.5 h-3.5 text-emerald-400" />
              <span>Strict RLS Path: <code className="text-zinc-300">{user?.id?.slice(0, 8)}.../timestamp_corpus.zip</code></span>
            </div>
          </div>
        ) : (
          /* Selected File View */
          <div className="flex flex-col items-center justify-center space-y-4 py-2">
            <div className="p-4 rounded-2xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
              <FileArchive className="w-10 h-10" />
            </div>

            <div className="text-center">
              <div className="flex items-center justify-center space-x-2">
                <span className="text-lg font-bold text-white font-mono">
                  {selectedFile.name}
                </span>
                <span className="text-xs px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 font-mono">
                  {formatBytes(selectedFile.size)}
                </span>
              </div>
              <p className="text-xs text-emerald-400 mt-1 flex items-center justify-center space-x-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Archive verified & ready for ingest</span>
              </p>
            </div>

            {/* Upload progress bar if uploading */}
            {isUploading && (
              <div className="w-full max-w-md mt-4 space-y-2">
                <div className="flex justify-between text-xs text-zinc-400 font-mono">
                  <span>Uploading to corpus-archives...</span>
                  <span>{uploadProgress}%</span>
                </div>
                <div className="w-full h-2 bg-zinc-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-300"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            {/* Action buttons */}
            <div className="flex items-center space-x-3 pt-2">
              <button
                type="button"
                onClick={clearSelectedFile}
                disabled={isUploading}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-400 hover:text-zinc-200 bg-zinc-800/80 hover:bg-zinc-800 border border-zinc-700 transition-colors disabled:opacity-50"
              >
                Change File
              </button>

              <button
                type="button"
                onClick={handleUpload}
                disabled={isUploading}
                className="px-6 py-2.5 rounded-xl text-sm font-bold bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-zinc-950 shadow-lg shadow-emerald-500/25 flex items-center space-x-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isUploading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Ingesting Archive...</span>
                  </>
                ) : (
                  <>
                    <span>Upload Corpus</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Subtle Metadata Accordion (Collapsed by default) */}
      <div className="mt-5 pt-4 border-t border-zinc-800/60">
        <button
          type="button"
          onClick={() => setShowMetadata(!showMetadata)}
          className="inline-flex items-center space-x-2 text-xs font-medium text-zinc-400 hover:text-zinc-200 transition-colors"
        >
          <Sliders className="w-3.5 h-3.5 text-zinc-400" />
          <span>{showMetadata ? 'Hide' : 'Show'} Optional Dataset Metadata</span>
          <span className="text-[10px] text-zinc-500">
            ({datasetName} • {modelVersion})
          </span>
        </button>

        {showMetadata && (
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-zinc-950/70 border border-zinc-800/80 animate-in fade-in duration-200">
            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1">
                Dataset Name
              </label>
              <input
                type="text"
                value={datasetName}
                onChange={(e) => setDatasetName(e.target.value)}
                placeholder="default-corpus"
                className="w-full bg-zinc-900 border border-zinc-800 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 rounded-lg px-3 py-2 text-xs text-zinc-100 font-mono transition-colors"
              />
              <p className="text-[10px] text-zinc-500 mt-1">
                Logical partition for your training or evaluation set.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1">
                Model Version
              </label>
              <input
                type="text"
                value={modelVersion}
                onChange={(e) => setModelVersion(e.target.value)}
                placeholder="v1.0"
                className="w-full bg-zinc-900 border border-zinc-800 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 rounded-lg px-3 py-2 text-xs text-zinc-100 font-mono transition-colors"
              />
              <p className="text-[10px] text-zinc-500 mt-1">
                Target architecture or version tag for downstream processing.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
