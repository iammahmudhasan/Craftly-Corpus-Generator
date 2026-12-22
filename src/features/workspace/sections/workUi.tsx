import React from 'react';
import { Download, type LucideIcon } from 'lucide-react';
import { formatWorkAttachmentBytes } from '../workSection.model';
import type { WorkSectionBanner } from '../workSection.types';
import type { WorkAttachmentMeta } from '../workspace.types';

export const FIELD =
  'w-full rounded-xl border border-zinc-300 bg-white px-4 text-base text-black placeholder:text-zinc-500 transition-colors focus:border-black focus:outline-none sm:text-sm';
export const PRIMARY =
  'inline-flex h-12 w-full cursor-pointer items-center justify-center rounded-xl bg-[#09090B] px-5 text-sm font-semibold text-white transition-colors hover:bg-zinc-800 disabled:cursor-default disabled:opacity-50';
export const SMALL_DARK =
  'inline-flex h-10 cursor-pointer items-center justify-center rounded-lg bg-[#09090B] px-4 text-[13px] font-semibold text-white hover:bg-zinc-800 disabled:cursor-default disabled:opacity-50';
export const SMALL_LIGHT =
  'inline-flex h-10 cursor-pointer items-center justify-center rounded-lg border border-zinc-300 bg-white px-4 text-[13px] font-medium text-black hover:border-black disabled:cursor-default disabled:opacity-50';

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

export const Banner: React.FC<{ banner: WorkSectionBanner | null; children?: React.ReactNode }> = ({ banner, children }) =>
  banner && (
    <div
      role={banner.kind === 'err' ? 'alert' : 'status'}
      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl px-4 py-3 text-[13px] leading-relaxed ${
        banner.kind === 'err' ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-900'
      }`}
    >
      <span>{banner.text}</span>
      {children}
    </div>
  );

export const Empty: React.FC<{ icon: LucideIcon; title: string; text: string; children?: React.ReactNode }> = ({ icon: Icon, title, text, children }) => (
  <div className="flex flex-col items-center rounded-2xl border border-dashed border-zinc-300 px-6 py-10 text-center">
    <Icon className="h-6 w-6 text-zinc-500" aria-hidden="true" />
    <p className="mt-3 text-sm font-semibold text-black">{title}</p>
    <p className="mt-1 max-w-[320px] text-[13px] leading-relaxed text-zinc-600">{text}</p>
    {children && <div className="mt-4">{children}</div>}
  </div>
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
