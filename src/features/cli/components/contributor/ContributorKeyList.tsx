import React from 'react';
import { Check, Copy } from 'lucide-react';
import type { CliApiKey } from '../../../../types/database';
import { describeLastUse, formatKeyDate, sortKeys } from '../../cli.model';

interface ContributorKeyListProps {
  keys: CliApiKey[];
  loading: boolean;
  actionId: string | null;
  copyingKeyId: string | null;
  copiedKeyId: string | null;
  onCopy: (k: CliApiKey) => void;
  onRevoke: (k: CliApiKey) => void;
  onDelete: (k: CliApiKey) => void;
}

const textBtn = 'text-[12px] font-medium text-zinc-500 hover:text-black transition-colors disabled:opacity-40 cursor-pointer';

/** The contributor's own keys: name, prefix, dates, and copy / revoke / delete. */
export const ContributorKeyList: React.FC<ContributorKeyListProps> = (p) => {
  if (p.loading && p.keys.length === 0) {
    return <p className="py-8 text-center text-[13px] text-zinc-400">Loading keys…</p>;
  }
  if (p.keys.length === 0) {
    return <p className="py-8 text-center text-[13px] text-zinc-500">No keys yet. Create one above to get started.</p>;
  }
  return (
    <ul className="divide-y divide-zinc-100">
      {sortKeys(p.keys).map((k) => {
        const busy = p.actionId === k.id;
        return (
          <li key={k.id} className={`flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5 ${k.is_active ? '' : 'opacity-60'}`}>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-[14px] font-medium text-black">{k.name}</span>
                {!k.is_active && (
                  <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600">Revoked</span>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-zinc-500">
                <code className="font-mono text-zinc-600">{k.key_prefix}…</code>
                <span aria-hidden>·</span>
                <span>Created {formatKeyDate(k.created_at)}</span>
                <span aria-hidden>·</span>
                <span>{describeLastUse(k.last_used_at)}</span>
              </div>
            </div>
            <div className="flex items-center gap-4">
              {k.is_active ? (
                <>
                  {k.can_copy !== false && (
                    <button
                      type="button"
                      onClick={() => p.onCopy(k)}
                      disabled={p.copyingKeyId === k.id}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[12px] font-medium text-black hover:border-zinc-400 transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      {p.copiedKeyId === k.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {p.copiedKeyId === k.id ? 'Copied' : 'Copy'}
                    </button>
                  )}
                  <button type="button" onClick={() => p.onRevoke(k)} disabled={busy} className={textBtn}>
                    Revoke
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => p.onDelete(k)} disabled={busy} className={textBtn}>
                  Delete
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
};
