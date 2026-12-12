import React from 'react';
import { UploadCloud } from 'lucide-react';

interface UploadDropAreaProps {
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  hasItems: boolean;
  isDragging: boolean;
  isUploading: boolean;
  subtitle?: string;
  onDragOver: (e: React.DragEvent) => void;
  onDragLeave: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  onFileInputChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

/** Drag-and-drop and click target for selecting .zip corpus archives. */
export const UploadDropArea: React.FC<UploadDropAreaProps> = ({
  fileInputRef,
  hasItems,
  isDragging,
  isUploading,
  subtitle = 'or click to select files',
  onDragOver,
  onDragLeave,
  onDrop,
  onFileInputChange,
}) => (
  <div
    onDragOver={onDragOver}
    onDragLeave={onDragLeave}
    onDrop={onDrop}
    onClick={() => !isUploading && fileInputRef.current?.click()}
    className={`group relative border-2 border-dashed rounded-xl text-center transition-all duration-150 ${
      hasItems ? 'px-5 py-6' : 'px-6 py-12 sm:py-14'
    } ${
      isDragging
        ? 'border-black bg-zinc-100/90 ring-2 ring-black/10 scale-[0.998]'
        : isUploading
          ? 'border-zinc-200 bg-zinc-50/70 cursor-not-allowed opacity-75'
          : 'border-zinc-300 bg-[#FAFAFA] hover:border-zinc-900 hover:bg-zinc-50 cursor-pointer'
    }`}
  >
    <input
      ref={fileInputRef}
      type="file"
      accept=".zip,application/zip,application/x-zip-compressed"
      multiple
      onChange={onFileInputChange}
      className="hidden"
    />

    <div className="flex flex-col items-center justify-center gap-3.5">
      <div
        className={`p-3.5 rounded-2xl transition-all duration-150 ${
          isDragging
            ? 'bg-black text-white shadow-sm ring-4 ring-black/10'
            : 'bg-white text-black border border-zinc-200 shadow-xs group-hover:border-zinc-400 group-hover:shadow-sm'
        }`}
      >
        <UploadCloud className={hasItems ? 'w-6 h-6' : 'w-7 h-7'} />
      </div>

      <div className="space-y-1">
        <p className="text-sm font-semibold text-zinc-950 tracking-tight">
          {hasItems ? (
            <>
              Drop more{' '}
              <span className="font-mono bg-zinc-200/75 text-black px-1.5 py-0.5 rounded border border-zinc-300/60">
                .zip
              </span>{' '}
              files to add to the queue
            </>
          ) : (
            <>
              Drag &amp; drop one or hundreds of{' '}
              <span className="font-mono bg-zinc-200/75 text-black px-1.5 py-0.5 rounded border border-zinc-300/60">
                .zip
              </span>{' '}
              archives here
            </>
          )}
        </p>
        <p className="text-xs font-medium text-zinc-500">
          {subtitle}
        </p>
      </div>
    </div>
  </div>
);
