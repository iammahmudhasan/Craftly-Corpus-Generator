import React from 'react';
import { FileText, Upload, X } from 'lucide-react';
import { formatWorkAttachmentBytes } from '../workSection.model';
import type { WorkSubmitTaskPaneProps } from '../workSection.types';

export const WorkSubmitTaskPane: React.FC<WorkSubmitTaskPaneProps> = ({
  heading,
  uploadFilesLabel,
  taskNotes,
  selectedFiles,
  submittingTask,
  taskBanner,
  fileInputRef,
  onNotesChange,
  onFilesSelected,
  onRemoveFile,
  onSubmit,
  onDismissBanner,
}) => (
  <form onSubmit={onSubmit} className="max-w-[660px] min-w-0">
    <h2 className="text-lg font-bold tracking-tight text-black">{heading}</h2>

    <label htmlFor="work-task-notes" className="mt-4 block text-xs font-medium text-black">
      Notes
    </label>
    <textarea
      id="work-task-notes"
      rows={4}
      value={taskNotes}
      onChange={(e) => onNotesChange(e.target.value)}
      placeholder="Write a concise update on completed work or attach deliverables below..."
      className="mt-2 w-full min-h-[126px] rounded-xl border border-zinc-200 bg-[#FAFAFA] px-4 py-3 text-sm text-black placeholder:text-zinc-400 focus:outline-none focus:border-black transition-colors resize-y"
    />

    <input
      ref={fileInputRef}
      type="file"
      multiple
      onChange={onFilesSelected}
      className="hidden"
      aria-label="Upload task files"
    />

    <button
      type="button"
      onClick={() => fileInputRef.current?.click()}
      disabled={submittingTask}
      className="mt-3 w-full h-11 rounded-xl border border-zinc-200 bg-white hover:border-black hover:bg-[#FAFAFA] flex items-center justify-center gap-2 text-xs font-medium text-zinc-700 transition-colors cursor-pointer disabled:opacity-50"
    >
      <Upload className="w-4 h-4 text-zinc-700 shrink-0" />
      <span>
        {selectedFiles.length > 0
          ? `${uploadFilesLabel} (${selectedFiles.length} selected)`
          : uploadFilesLabel}
      </span>
    </button>

    {selectedFiles.length > 0 && (
      <div className="mt-2.5 flex flex-wrap gap-2">
        {selectedFiles.map((file, idx) => (
          <span
            key={`${file.name}-${idx}`}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-zinc-200 bg-[#FAFAFA] text-[11px] font-medium text-black"
          >
            <FileText className="w-3 h-3 text-zinc-500 shrink-0" />
            <span className="max-w-[180px] truncate">{file.name}</span>
            <span className="text-zinc-400 tabular-nums">
              {formatWorkAttachmentBytes(file.size)}
            </span>
            <button
              type="button"
              onClick={() => onRemoveFile(idx)}
              className="text-zinc-400 hover:text-black cursor-pointer"
              aria-label={`Remove ${file.name}`}
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
      </div>
    )}

    <button
      type="submit"
      disabled={submittingTask}
      className="mt-3 w-full h-11 rounded-xl bg-[#09090B] hover:bg-zinc-800 text-white text-xs font-semibold flex items-center justify-center transition-colors cursor-pointer disabled:opacity-60"
    >
      {submittingTask ? 'Submitting...' : 'Submit'}
    </button>

    {taskBanner && (
      <div className="mt-3 rounded-xl border border-zinc-200 bg-[#FAFAFA] px-4 py-2.5 text-xs text-black flex items-center justify-between gap-2">
        <span>{taskBanner.text}</span>
        <button
          type="button"
          onClick={onDismissBanner}
          className="text-zinc-400 hover:text-black cursor-pointer"
          aria-label="Dismiss message"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    )}
  </form>
);
