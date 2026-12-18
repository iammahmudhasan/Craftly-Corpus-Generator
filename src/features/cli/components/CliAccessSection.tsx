import React from 'react';
import { Code2, FileArchive, KeyRound, ShieldCheck } from 'lucide-react';

interface CliAccessSectionProps {
  isAdmin: boolean;
  /** The key manager (admin or upload-only card), composed by the app. */
  children: React.ReactNode;
}

const CONTRIBUTOR_POINTS = [
  { icon: FileArchive, title: 'Upload R12 archives', detail: 'The same checks as the website upload.' },
  { icon: Code2, title: 'Upload coding tasks', detail: 'craftly-task/1 packages, up to 300 a day.' },
  { icon: ShieldCheck, title: 'Upload only', detail: 'Your keys cannot list, read or download any data.' },
] as const;

/** API & CLI page: key management and command-line guides, apart from the Training page. */
export const CliAccessSection: React.FC<CliAccessSectionProps> = ({ isAdmin, children }) => (
  <div className="space-y-6 min-w-0">
    <div className="flex items-start gap-3.5 border-b border-zinc-200 pb-5">
      <span className="hidden sm:flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#09090B] text-white">
        <KeyRound className="h-5 w-5" strokeWidth={1.75} />
      </span>
      <div className="min-w-0">
        <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-black">API &amp; CLI access</h1>
        <p className="mt-1 text-[13px] text-zinc-500">
          {isAdmin
            ? 'Admin and upload-only keys, agent setup and command-line runbooks.'
            : 'Create a personal upload key and upload your corpus from the command line.'}
        </p>
      </div>
    </div>

    {!isAdmin && (
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {CONTRIBUTOR_POINTS.map(({ icon: Icon, title, detail }) => (
          <li key={title} className="flex items-start gap-3 rounded-2xl border border-zinc-200 bg-white px-4 py-3.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-black">
              <Icon className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-black">{title}</span>
              <span className="block text-[12px] leading-snug text-zinc-500">{detail}</span>
            </span>
          </li>
        ))}
      </ul>
    )}

    {children}
  </div>
);
