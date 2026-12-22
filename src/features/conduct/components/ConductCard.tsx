import React, { useEffect, useState } from 'react';
import { ChevronDown, ScrollText } from 'lucide-react';
import { lastChanged } from '../conduct.model';
import { fetchMyConduct } from '../conduct.service';
import type { ConductStatus } from '../conduct.types';
import { ConductText } from './ConductText';

/** Account page: the text the member signed, and when. Hidden until a Code of Conduct is published. */
export const ConductCard: React.FC = () => {
  const [status, setStatus] = useState<ConductStatus | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let live = true;
    fetchMyConduct(true).then((s) => live && setStatus(s), () => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (!status?.version) return null;
  return (
    <section aria-label="Code of Conduct" className="mt-6 rounded-2xl border border-zinc-200 bg-white">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full cursor-pointer items-center gap-3.5 p-4 text-left">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-[#FAFAFA]"><ScrollText className="h-4 w-4 text-zinc-700" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-bold text-black">{status.title}</span>
          <span className="mt-0.5 block text-xs text-zinc-600">
            {status.signed_at ? `Signed by ${status.legal_name} on ${new Date(status.signed_at).toLocaleDateString()}` : 'Not signed yet'}
          </span>
          {status.published_at && <span className="mt-0.5 block text-xs text-zinc-600">{lastChanged(status.published_at)}</span>}
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-zinc-500 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && <div className="border-t border-zinc-100 px-5 pb-5 pt-3"><ConductText body={status.body ?? ''} /></div>}
    </section>
  );
};
