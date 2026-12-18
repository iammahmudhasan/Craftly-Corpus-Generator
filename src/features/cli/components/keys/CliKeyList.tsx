import React from 'react';
import { Check, Copy } from 'lucide-react';
import type { CliApiKey } from '../../../../types/database';
import { describeExpiry, describeLastUse, formatKeyDate, isKeyExpired, sortKeys } from '../../cli.model';

interface CliKeyListProps {
  keys: CliApiKey[];
  loading: boolean;
  /** Admin view: show who owns each key and what it may do. */
  showOwnerAndScope: boolean;
  actionId: string | null;
  copyingKeyId: string | null;
  copiedKeyId: string | null;
  onCopy: (k: CliApiKey) => void;
  onRevoke: (k: CliApiKey) => void;
  onDelete: (k: CliApiKey) => void;
}

const textBtn = 'text-[12px] font-medium text-zinc-500 hover:text-black transition-colors disabled:opacity-40 cursor-pointer';
const pill = 'rounded-full px-2 py-0.5 text-[11px] font-medium';

const KeyActions: React.FC<{ k: CliApiKey } & Omit<CliKeyListProps, 'keys' | 'loading' | 'showOwnerAndScope'>> = ({ k, ...p }) => {
  if (k.is_owner === false) return <span className="text-[12px] text-zinc-400">Only the owner can change it</span>;
  const busy = p.actionId === k.id;
  if (!k.is_active) {
    return (
      <button type="button" onClick={() => p.onDelete(k)} disabled={busy} className={textBtn}>
        Delete
      </button>
    );
  }
  const copied = p.copiedKeyId === k.id;
  return (
    <>
      {k.can_copy !== false && (
        <button
          type="button"
          onClick={() => p.onCopy(k)}
          disabled={p.copyingKeyId === k.id}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[12px] font-medium text-black hover:border-zinc-400 transition-colors disabled:opacity-50 cursor-pointer"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      )}
      <button type="button" onClick={() => p.onRevoke(k)} disabled={busy} className={textBtn}>
        Revoke
      </button>
    </>
  );
};

/** Keys as plain rows: name, prefix and dates, then copy / revoke (or delete once revoked). */
export const CliKeyList: React.FC<CliKeyListProps> = ({ keys, loading, showOwnerAndScope, ...actions }) => {
  if (loading && keys.length === 0) {
    return <p className="py-8 text-center text-[13px] text-zinc-400">Loading keys…</p>;
  }
  if (keys.length === 0) {
    return <p className="py-8 text-center text-[13px] text-zinc-500">No keys yet. Create one above to get started.</p>;
  }
  return (
    <ul className="divide-y divide-zinc-100">
      {sortKeys(keys).map((k) => {
        const expired = k.is_active && isKeyExpired(k);
        const expiry = k.is_active ? describeExpiry(k.expires_at) : null;
        return (
        <li key={k.id} className={`flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5 ${k.is_active && !expired ? '' : 'opacity-60'}`}>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-[14px] font-medium text-black">{k.name}</span>
              {showOwnerAndScope && (
                <span className={`${pill} ${k.scope === 'upload' ? 'bg-zinc-100 text-zinc-600' : 'bg-black text-white'}`}>
                  {k.scope === 'upload' ? 'Upload only' : 'Admin'}
                </span>
              )}
              {!k.is_active && <span className={`${pill} bg-zinc-100 text-zinc-600`}>Revoked</span>}
              {expired && <span className={`${pill} bg-red-50 text-red-700`}>Expired</span>}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-zinc-500">
              {showOwnerAndScope && (
                <>
                  <span>{k.is_owner === false ? k.owner_name || k.owner_email || 'Another user' : 'You'}</span>
                  <span aria-hidden>·</span>
                </>
              )}
              <code className="font-mono text-zinc-600">{k.key_prefix}…</code>
              <span aria-hidden>·</span>
              <span>Created {formatKeyDate(k.created_at)}</span>
              <span aria-hidden>·</span>
              <span>{describeLastUse(k.last_used_at)}</span>
              {expiry && !expired && (
                <>
                  <span aria-hidden>·</span>
                  <span>{expiry}</span>
                </>
              )}
            </div>
          </div>
          <div className="flex items-center gap-4">
            <KeyActions k={k} {...actions} />
          </div>
        </li>
        );
      })}
    </ul>
  );
};
