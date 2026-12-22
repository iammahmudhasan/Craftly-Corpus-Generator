import React from 'react';
import { Download } from 'lucide-react';
import { formatWorkAttachmentBytes } from '../workSection.model';
import type { WorkAttachmentMeta } from '../workspace.types';

export { Banner, Empty, FIELD, PRIMARY, SMALL_DARK, SMALL_LIGHT } from '../../../components/formControls';

const TONES: Record<string, string> = {
  accepted: 'bg-emerald-50 text-emerald-800',
  approved: 'bg-emerald-50 text-emerald-800',
  needs_revision: 'bg-amber-50 text-amber-900',
  declined: 'bg-red-50 text-red-700',
  in_review: 'bg-blue-50 text-blue-800',
};

export const StatusBadge: React.FC<{ status: string; label: string }> = ({ status, label }) => (
  <span className={`shrink-0 rounded-md px-2 py-1 text-[12px] font-medium leading-none ${TONES[status] ?? 'bg-zinc-100 text-zinc-700'}`}>{label}</span>
);

export const Attachments: React.FC<{ files: WorkAttachmentMeta[]; onOpen: (file: WorkAttachmentMeta) => void }> = ({ files, onOpen }) =>
  Array.isArray(files) && files.length > 0 ? (
    <ul className="mt-3 flex flex-wrap gap-2">
      {files.map((file, i) => (
        <li key={`${file.name}-${i}`} className="max-w-full">
          <button
            type="button"
            onClick={() => onOpen(file)}
            className="flex h-9 max-w-full cursor-pointer items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-[12px] font-medium text-black hover:border-black"
          >
            <Download className="h-3.5 w-3.5 shrink-0 text-zinc-600" aria-hidden="true" />
            <span className="truncate">{file.name}</span>
            <span className="shrink-0 font-normal tabular-nums text-zinc-500">{formatWorkAttachmentBytes(file.size_bytes)}</span>
          </button>
        </li>
      ))}
    </ul>
  ) : null;

export const sentAt = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
