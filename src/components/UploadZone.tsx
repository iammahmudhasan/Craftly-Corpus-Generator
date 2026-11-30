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

const MAX_FILE_SIZE_BYTES = 204800; // 200 KB
const MAX_SIZE_ERROR =
  'File exceeds the 200 KB maximum limit. Please upload a corpus archive of 200 KB or less.';
const DUPLICATE_NAME_ERROR =
  'A corpus with this filename already exists. Rename your .zip file before uploading.';

interface UploadZoneProps {
  onUploadSuccess?: () => void;
}

export const UploadZone: React.FC<UploadZoneProps> = ({ onUploadSuccess }) => {
  const { user } = useAuth();
  
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showMetadata, setShowMetadata] = useState(false);
  
  // Default values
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
    corpusSeq: number | null;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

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

    if (file.size > MAX_FILE_SIZE_BYTES) {
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      setErrorMessage(MAX_SIZE_ERROR);
      return;
    }

    setSelectedFile(file);
  };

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
      validateAndSetFile(e.dataTransfer.files[0]);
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

  const handleCreateMockZip = () => {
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

    if (selectedFile.size > MAX_FILE_SIZE_BYTES) {
      setErrorMessage(MAX_SIZE_ERROR);
      return;
    }

    setIsUploading(true);
    setUploadProgress(10);
    setErrorMessage(null);
    setSuccessInfo(null);

    try {
      const userId = user.id;

      // Pre-flight duplicate filename check (case-insensitive)
      const escapedFilename = selectedFile.name.replace(/[\\%_]/g, '\\$&');
      const { data: existingRows, error: dupCheckError } = await supabase
        .from('corpus_uploads')
        .select('id, original_filename')
        .ilike('original_filename', escapedFilename)
        .limit(5);

      if (
        !dupCheckError &&
        existingRows &&
        existingRows.some(
          (row: { original_filename: string }) =>
            row.original_filename.toLowerCase() === selectedFile.name.toLowerCase()
        )
      ) {
        throw new Error(DUPLICATE_NAME_ERROR);
      }

      setUploadProgress(25);

      const timestamp = Date.now();
      const sanitizedName = selectedFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storagePath = `${userId}/${timestamp}_${sanitizedName}`;

      setUploadProgress(45);

      // Upload to private Supabase Storage bucket 'corpus-archives'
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
            `Storage bucket "${BUCKET_NAME}" does not exist in Supabase. Please ensure the bucket is created.`
          );
        } else if (storageError.message.includes('row-level security') || storageError.message.includes('violates')) {
          throw new Error(
            `Storage RLS policy rejected this upload. Ensure storage path follows "${userId}/...". Error: ${storageError.message}`
          );
        } else {
          throw new Error(`Storage upload failed: ${storageError.message}`);
        }
      }

      setUploadProgress(80);

      // Insert record into public.corpus_uploads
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

      const { data: insertedRow, error: dbError } = await supabase
        .from('corpus_uploads')
        .insert([uploadRecord])
        .select('*')
        .single();

      if (dbError) {
        const isUniqueViolation =
          dbError.code === '23505' ||
          dbError.message.includes('23505') ||
          dbError.message.toLowerCase().includes('duplicate key');

        if (isUniqueViolation) {
          // Clean up orphaned archive in storage if DB rejected due to duplicate filename
          await supabase.storage.from(BUCKET_NAME).remove([storagePath]).catch(() => {});
          throw new Error(DUPLICATE_NAME_ERROR);
        }

        throw new Error(`Database record insert failed: ${dbError.message}`);
      }

      // Resolve sequential corpus number purely from corpus_seq or chronological count (never from filename)
      let resolvedSeq: number | null =
        typeof (insertedRow as { corpus_seq?: unknown })?.corpus_seq === 'number'
          ? (insertedRow as { corpus_seq: number }).corpus_seq
          : null;

      if (resolvedSeq == null) {
        const { count } = await supabase
          .from('corpus_uploads')
          .select('id', { count: 'exact', head: true });
        if (typeof count === 'number' && count >= 1) {
          resolvedSeq = count;
        }
      }

      setUploadProgress(100);

      // Success
      setSuccessInfo({
        filename: selectedFile.name,
        batchId,
        storagePath,
        size: formatBytes(selectedFile.size),
        corpusSeq: resolvedSeq,
      });

      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }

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
    <div className="w-full bg-white border border-zinc-200 rounded-xl p-6 sm:p-7 shadow-sm">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-5 border-b border-zinc-200">
        <div>
          <h2 className="text-lg font-bold text-black flex flex-wrap items-center gap-2">
            <span>Frictionless Corpus Ingestion</span>
            <span className="text-[10px] px-2 py-0.5 rounded font-mono font-bold bg-zinc-100 text-zinc-900 border border-zinc-300 uppercase shrink-0 whitespace-nowrap">
              .ZIP ONLY • MAX 200 KB
            </span>
          </h2>
          <p className="text-xs text-zinc-600 mt-1 font-sans">
            Drop your raw or aggregated <code className="text-black font-mono bg-zinc-100 border border-zinc-200 px-1 py-0.5 rounded">corpus.zip</code> archive. Storage path & RLS folder isolation are automated.
          </p>
        </div>

        {/* Quick test generator button */}
        <button
          type="button"
          onClick={handleCreateMockZip}
          className="inline-flex items-center space-x-1.5 text-xs text-zinc-800 hover:text-black px-3 py-1.5 rounded-lg border border-zinc-300 hover:border-zinc-500 bg-white hover:bg-zinc-50 transition-colors self-start sm:self-auto font-medium shrink-0 whitespace-nowrap"
          title="Create a sample corpus.zip in memory to test"
        >
          <FileArchive className="w-3.5 h-3.5 text-black" />
          <span>Use Sample corpus.zip</span>
        </button>
      </div>

      {/* Error Banner */}
      {errorMessage && (
        <div className="mb-6 p-4 rounded-lg bg-zinc-100 border border-zinc-300 text-black text-xs flex items-start space-x-3">
          <ShieldAlert className="w-4 h-4 shrink-0 text-black mt-0.5" />
          <div className="flex-1">
            <strong className="block font-semibold text-black mb-0.5">
              Upload Blocked / Validation Check
            </strong>
            <p className="leading-relaxed text-zinc-700">{errorMessage}</p>
          </div>
          <button 
            onClick={() => setErrorMessage(null)}
            className="text-zinc-500 hover:text-black"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Success Banner */}
      {successInfo && (
        <div className="mb-6 p-4 rounded-lg bg-[#FAFAFA] border border-zinc-300 text-black text-xs">
          <div className="flex items-start justify-between">
            <div className="flex items-start space-x-3">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-black mt-0.5" />
              <div>
                <strong className="block font-semibold text-black text-sm mb-1">
                  Corpus Archive Queued Successfully
                </strong>
                <p className="text-zinc-700 mb-2 flex flex-wrap items-center gap-1.5">
                  {successInfo.corpusSeq != null && (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-mono font-bold bg-black text-white shrink-0">
                      #{successInfo.corpusSeq}
                    </span>
                  )}
                  <span className="font-mono text-black font-semibold">{successInfo.filename}</span>
                  <span>({successInfo.size}) has been verified and stored in <span className="font-mono text-zinc-800">{BUCKET_NAME}</span>.</span>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2 pt-2 border-t border-zinc-200 font-mono text-[11px] text-zinc-600">
                  <div>
                    <span className="text-zinc-500">Batch ID:</span>{' '}
                    <span className="text-black font-semibold">{successInfo.batchId}</span>
                  </div>
                  <div className="truncate">
                    <span className="text-zinc-500">Storage Path:</span>{' '}
                    <span className="text-black font-semibold" title={successInfo.storagePath}>{successInfo.storagePath}</span>
                  </div>
                </div>
              </div>
            </div>
            <button 
              onClick={() => setSuccessInfo(null)}
              className="text-zinc-500 hover:text-black"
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
        className={`relative border border-dashed rounded-xl p-8 sm:p-12 text-center transition-all ${
          isDragging
            ? 'border-black bg-zinc-100'
            : selectedFile
            ? 'border-zinc-400 bg-white cursor-default'
            : 'border-zinc-300 hover:border-zinc-500 bg-[#FAFAFA] hover:bg-zinc-100/70 cursor-pointer'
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
          <div className="flex flex-col items-center justify-center space-y-3">
            <div className={`p-3.5 rounded-xl transition-all ${
              isDragging ? 'bg-black text-white' : 'bg-white text-black border border-zinc-200 shadow-xs'
            }`}>
              <UploadCloud className="w-8 h-8" />
            </div>

            <div className="space-y-1">
              <p className="text-sm font-semibold text-black">
                Drag & drop your <span className="font-mono bg-zinc-200/70 px-1.5 py-0.5 rounded text-black">corpus.zip</span> here
              </p>
              <p className="text-xs text-zinc-600">
                or click to browse your local file system • <span className="font-mono font-medium text-zinc-800">.ZIP ONLY • MAX 200 KB</span>
              </p>
            </div>

            <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full text-[11px] font-mono text-zinc-600 bg-white border border-zinc-200">
              <FolderLock className="w-3.5 h-3.5 text-black" />
              <span>Strict RLS Path: <code className="text-black font-semibold">{user?.id?.slice(0, 8)}.../timestamp_corpus.zip</code></span>
            </div>
          </div>
        ) : (
          /* Selected File View */
          <div className="flex flex-col items-center justify-center space-y-4 py-2">
            <div className="p-3.5 rounded-xl bg-black text-white">
              <FileArchive className="w-8 h-8" />
            </div>

            <div className="text-center">
              <div className="flex items-center justify-center space-x-2">
                <span className="text-base font-bold text-black font-mono">
                  {selectedFile.name}
                </span>
                <span className="text-[11px] px-2 py-0.5 rounded bg-zinc-100 text-zinc-800 border border-zinc-200 font-mono">
                  {formatBytes(selectedFile.size)}
                </span>
              </div>
              <p className="text-xs text-zinc-700 mt-1 flex items-center justify-center space-x-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-black" />
                <span>Archive verified & ready for ingest</span>
              </p>
            </div>

            {/* Upload progress bar if uploading */}
            {isUploading && (
              <div className="w-full max-w-xs mt-3 space-y-1.5">
                <div className="flex justify-between text-xs text-zinc-600 font-mono">
                  <span>Uploading to corpus-archives...</span>
                  <span className="text-black font-semibold">{uploadProgress}%</span>
                </div>
                <div className="w-full h-1.5 bg-zinc-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-black transition-all duration-300"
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
                className="px-4 py-2 rounded-lg text-xs font-medium text-zinc-700 hover:text-black bg-white hover:bg-zinc-50 border border-zinc-300 transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                Change File
              </button>

              <button
                type="button"
                onClick={handleUpload}
                disabled={isUploading}
                className="px-6 py-2 rounded-lg text-xs font-semibold bg-black text-white hover:bg-zinc-800 shadow-sm flex items-center space-x-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
              >
                {isUploading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                    <span>Ingesting Archive...</span>
                  </>
                ) : (
                  <>
                    <span>Upload Corpus</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Subtle Metadata Accordion (Collapsed by default) */}
      <div className="mt-5 pt-4 border-t border-zinc-200">
        <button
          type="button"
          onClick={() => setShowMetadata(!showMetadata)}
          className="inline-flex items-center space-x-2 text-xs font-medium text-zinc-600 hover:text-black transition-colors"
        >
          <Sliders className="w-3.5 h-3.5 text-zinc-600" />
          <span>{showMetadata ? 'Hide' : 'Show'} Optional Dataset Metadata</span>
          <span className="text-[10px] text-zinc-500 font-mono">
            ({datasetName} • {modelVersion})
          </span>
        </button>

        {showMetadata && (
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-lg bg-[#FAFAFA] border border-zinc-200">
            <div>
              <label className="block text-xs font-medium text-zinc-800 mb-1">
                Dataset Name
              </label>
              <input
                type="text"
                value={datasetName}
                onChange={(e) => setDatasetName(e.target.value)}
                placeholder="default-corpus"
                className="w-full bg-white border border-zinc-300 focus:border-black focus:ring-1 focus:ring-black rounded-lg px-3 py-2 text-xs text-black font-mono transition-colors"
              />
              <p className="text-[10px] text-zinc-500 mt-1">
                Logical partition for your training or evaluation set.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-800 mb-1">
                Model Version
              </label>
              <input
                type="text"
                value={modelVersion}
                onChange={(e) => setModelVersion(e.target.value)}
                placeholder="v1.0"
                className="w-full bg-white border border-zinc-300 focus:border-black focus:ring-1 focus:ring-black rounded-lg px-3 py-2 text-xs text-black font-mono transition-colors"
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
