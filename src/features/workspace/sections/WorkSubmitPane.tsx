import React, { useState } from 'react';
import { FileText, Paperclip, X } from 'lucide-react';
import type { WorkSectionController } from '../workSection.controller';
import { formatWorkAttachmentBytes } from '../workSection.model';
import { MAX_WORK_ATTACHMENT_COUNT } from '../workspace.constants';
import { Banner, FIELD, PRIMARY } from './workUi';

export const WorkSubmitPane: React.FC<{ ctrl: WorkSectionController }> = ({ ctrl }) => {
  const [over, setOver] = useState(false);
  const files = ctrl.selectedFiles;
  const busy = ctrl.submittingTask;
  const full = files.length >= MAX_WORK_ATTACHMENT_COUNT;
  const empty = !ctrl.taskNotes.trim() && files.length === 0;

  const drop = (e: React.DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (!busy && e.dataTransfer.files.length) ctrl.addFiles(Array.from(e.dataTransfer.files));
  };

  return (
    <form onSubmit={(e) => void ctrl.handleSubmitTask(e)} className="space-y-4">
      {ctrl.positions && (
        <div>
          <p id="work-for" className="text-sm font-semibold text-black">Which work is this?</p>
          <div role="radiogroup" aria-labelledby="work-for" className="mt-2 grid gap-2 sm:grid-cols-2">
            {[false, true].map((intern) => (
              <button key={String(intern)} type="button" role="radio" aria-checked={ctrl.asIntern === intern} disabled={busy} onClick={() => ctrl.setAsIntern(intern)} className={`min-h-[46px] cursor-pointer rounded-xl border px-4 py-2.5 text-left text-sm font-medium ${ctrl.asIntern === intern ? 'border-black bg-black text-white' : 'border-zinc-300 bg-white text-black hover:border-black'}`}>
                {intern ? ctrl.positions!.intern : ctrl.positions!.own}
              </button>
            ))}
          </div>
        </div>
      )}
      <div>
        <label htmlFor="work-task-notes" className="text-sm font-semibold text-black">What did you finish?</label>
        <textarea
          id="work-task-notes"
          rows={5}
          maxLength={5000}
          value={ctrl.taskNotes}
          onChange={(e) => ctrl.setTaskNotes(e.target.value)}
          placeholder="What you did, and a link if there is one"
          className={`${FIELD} mt-2 min-h-[132px] resize-y py-3 leading-relaxed`}
        />
        {ctrl.taskNotes.length > 4500 && <p className="mt-1 text-right text-[12px] tabular-nums text-zinc-600">{ctrl.taskNotes.length} / 5000</p>}
      </div>

      <input ref={ctrl.fileInputRef} type="file" multiple onChange={ctrl.handleTaskFilesSelected} className="hidden" aria-label="Upload task files" />

      {files.length > 0 && (
        <ul className="divide-y divide-zinc-100 rounded-xl border border-zinc-200 bg-white">
          {files.map((file, i) => (
            <li key={`${file.name}-${i}`} className="flex items-center gap-3 py-1.5 pl-4 pr-1.5">
              <FileText className="h-4 w-4 shrink-0 text-zinc-500" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-[13px] text-black">{file.name}</span>
              <span className="shrink-0 text-[12px] tabular-nums text-zinc-600">{formatWorkAttachmentBytes(file.size)}</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => ctrl.removeSelectedFile(i)}
                aria-label={`Remove ${file.name}`}
                className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-black disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {!full && (
        <button
          type="button"
          disabled={busy}
          onClick={() => ctrl.fileInputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={drop}
          className={`flex w-full cursor-pointer items-center gap-3 rounded-xl border border-dashed px-4 py-3.5 text-left transition-colors disabled:opacity-50 ${over ? 'border-black bg-zinc-100' : 'border-zinc-300 hover:border-black'}`}
        >
          <Paperclip className="h-5 w-5 shrink-0 text-zinc-600" aria-hidden="true" />
          <span>
            <span className="block text-sm font-medium text-black">{files.length ? 'Add another file' : 'Attach files'}</span>
            <span className="block text-[12px] text-zinc-600">Up to {MAX_WORK_ATTACHMENT_COUNT} files, 15 MB each: documents, pictures, videos, code or a ZIP</span>
          </span>
        </button>
      )}

      <button type="submit" disabled={busy || empty} className={PRIMARY}>
        {!busy ? 'Submit work' : files.length > ctrl.filesSent ? `Uploading file ${ctrl.filesSent + 1} of ${files.length}…` : 'Submitting…'}
      </button>

      <Banner banner={ctrl.taskBanner}>
        {ctrl.taskBanner?.kind === 'ok' && (
          <button type="button" onClick={() => ctrl.setActiveTab('my-work')} className="cursor-pointer font-semibold underline underline-offset-4">See it in My work</button>
        )}
      </Banner>
    </form>
  );
};
