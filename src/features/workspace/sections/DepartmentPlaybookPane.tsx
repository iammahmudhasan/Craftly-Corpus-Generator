import React from 'react';
import { Upload } from 'lucide-react';
import type { DepartmentPlaybookPaneProps } from '../departmentSection.types';

export const DepartmentPlaybookPane: React.FC<DepartmentPlaybookPaneProps> = ({
  playbookView,
  downloadPdfLabel,
  getPlaybookPageSubtitle,
  canManageResources,
  playbookDownloading,
  playbookUploading,
  playbookStatusNote,
  playbookInputRef,
  onDownload,
  onUploadFile,
}) => (
  <div>
    <h2 className="text-xl sm:text-[22px] font-bold tracking-tight text-black leading-tight">
      {playbookView.departmentLabel}
    </h2>
    <p className="mt-1 text-xs text-zinc-500">{getPlaybookPageSubtitle(playbookView)}</p>

    <div className="mt-5 rounded-xl border border-zinc-200 bg-white p-6">
      <h3 className="text-base sm:text-[17px] font-bold tracking-tight text-black">
        {playbookView.handbookTitle}
      </h3>
      <p className="mt-1 text-xs text-zinc-500">{playbookView.handbookSubtitle}</p>

      <div className="mt-6 flex items-center justify-between gap-4 text-[11px] text-zinc-500">
        <span className="font-medium text-zinc-600 truncate">{playbookView.filename}</span>
        <span className="tabular-nums shrink-0">{playbookView.fileSizeLabel}</span>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onDownload}
          disabled={playbookDownloading}
          className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-60"
        >
          {playbookDownloading ? 'Preparing PDF...' : downloadPdfLabel}
        </button>

        {canManageResources && (
          <div className="flex items-center gap-2">
            <input
              ref={playbookInputRef}
              type="file"
              accept="application/pdf,.pdf"
              onChange={onUploadFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => playbookInputRef.current?.click()}
              disabled={playbookUploading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-200 bg-white hover:border-black text-xs font-medium text-black transition-colors cursor-pointer disabled:opacity-60"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>
                {playbookUploading
                  ? 'Uploading...'
                  : playbookView.isCustomUploaded
                  ? 'Replace PDF'
                  : 'Upload PDF'}
              </span>
            </button>
          </div>
        )}
      </div>

      {playbookStatusNote && <p className="mt-3 text-xs text-zinc-600">{playbookStatusNote}</p>}
    </div>
  </div>
);
