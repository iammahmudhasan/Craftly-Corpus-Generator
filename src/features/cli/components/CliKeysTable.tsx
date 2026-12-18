import React from 'react';
import { Loader2, Lock } from 'lucide-react';
import type { CliApiKey } from '../../../types/database';
import { CliKeyActions } from './CliKeyActions';

interface CliKeysTableProps {
  keys: CliApiKey[];
  loadingKeys: boolean;
  currentUserId: string;
  copyingKeyId: string | null;
  copiedKeyId: string | null;
  actionId: string | null;
  onCopyKey: (keyItem: CliApiKey) => void;
  onRevokeKey: (keyItem: CliApiKey) => void;
  onDeleteKey: (keyItem: CliApiKey) => void;
}

/** "Upload only" or "Admin" label for a key's scope. */
const CliScopeBadge: React.FC<{ scope?: 'admin' | 'upload' }> = ({ scope }) => (
  <span
    className={`ml-1.5 rounded px-1.5 py-0.5 font-sans text-[10px] font-semibold ${
      scope === 'upload' ? 'bg-sky-50 text-sky-700' : 'bg-zinc-900 text-white'
    }`}
  >
    {scope === 'upload' ? 'Upload only' : 'Admin'}
  </span>
);

const formatKeyCreated = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

const formatKeyLastUsed = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    : 'Never used';

/** Table listing all admin CLI keys with owner-scoped copy, revoke, and delete actions. */
export const CliKeysTable: React.FC<CliKeysTableProps> = ({
  keys,
  loadingKeys,
  currentUserId,
  copyingKeyId,
  copiedKeyId,
  actionId,
  onCopyKey,
  onRevokeKey,
  onDeleteKey,
}) => {
  const activeCount = keys.filter((k) => k.is_active).length;

  return (
    <div className="mb-6">
      <div className="flex items-center justify-between mb-2.5">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
          API keys
        </h3>
        <span className="text-[11px] text-zinc-500 tabular-nums">
          {activeCount} active · {keys.length} total
        </span>
      </div>

      <CliKeyCards
        keys={keys}
        loadingKeys={loadingKeys}
        currentUserId={currentUserId}
        copyingKeyId={copyingKeyId}
        copiedKeyId={copiedKeyId}
        actionId={actionId}
        onCopyKey={onCopyKey}
        onRevokeKey={onRevokeKey}
        onDeleteKey={onDeleteKey}
      />

      <div className="hidden md:block overflow-x-auto lg:overflow-x-visible rounded-xl border border-zinc-200/90 bg-white">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-zinc-200 bg-[#FAFAFA] text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
              <th className="py-2.5 px-3.5">Label</th>
              <th className="py-2.5 px-3.5">Owner</th>
              <th className="py-2.5 px-3.5">Key Prefix</th>
              <th className="py-2.5 px-3.5">Status</th>
              <th className="hidden lg:table-cell py-2.5 px-3.5">Created</th>
              <th className="hidden xl:table-cell py-2.5 px-3.5">Last Used</th>
              <th className="py-2.5 px-3.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 text-xs">
            {loadingKeys && keys.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-zinc-500 font-mono">
                  <div className="inline-flex items-center space-x-2">
                    <Loader2 className="w-4 h-4 animate-spin text-black" />
                    <span>Loading CLI keys...</span>
                  </div>
                </td>
              </tr>
            ) : keys.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-zinc-500">
                  No CLI keys yet. Generate one above to authorize an agent or terminal.
                </td>
              </tr>
            ) : (
              keys.map((k) => {
                const isOwner = k.is_owner ?? k.created_by === currentUserId;
                const canCopy = Boolean(isOwner && k.can_copy);
                const ownerLabel = isOwner
                  ? 'You'
                  : k.owner_name || k.owner_email || `Admin ${k.created_by.slice(0, 8)}`;

                return (
                  <tr key={k.id} className="hover:bg-[#FAFAFA] transition-colors">
                    <td className="py-3 px-3.5 font-semibold text-black max-w-[160px] truncate">
                      {k.name}
                    </td>
                    <td className="py-3 px-3.5 whitespace-nowrap">
                      {isOwner ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-zinc-100 text-black border border-zinc-200">
                          You
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center space-x-1 text-[11px] font-mono text-zinc-600"
                          title={k.owner_email || k.created_by}
                        >
                          <Lock className="w-3 h-3 text-zinc-400 shrink-0" />
                          <span className="truncate max-w-[120px]">{ownerLabel}</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3.5 font-mono text-zinc-700 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded bg-[#FAFAFA] border border-zinc-200 text-black text-[11px]">
                        {k.key_prefix}...
                      </span>
                      <CliScopeBadge scope={k.scope} />
                    </td>
                    <td className="py-3 px-3.5 whitespace-nowrap">
                      {k.is_active ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-[#09090B] text-white">
                          Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-medium bg-zinc-100 text-zinc-500 border border-zinc-300 line-through">
                          Revoked
                        </span>
                      )}
                    </td>
                    <td className="hidden lg:table-cell py-3 px-3.5 font-mono text-zinc-600 text-[11px] whitespace-nowrap">
                      {formatKeyCreated(k.created_at)}
                    </td>
                    <td className="hidden xl:table-cell py-3 px-3.5 font-mono text-zinc-500 text-[11px] whitespace-nowrap">
                      {formatKeyLastUsed(k.last_used_at)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <CliKeyActions
                        keyItem={k}
                        isOwner={isOwner}
                        canCopy={canCopy}
                        copyingKeyId={copyingKeyId}
                        copiedKeyId={copiedKeyId}
                        actionId={actionId}
                        onCopyKey={onCopyKey}
                        onRevokeKey={onRevokeKey}
                        onDeleteKey={onDeleteKey}
                      />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

/** Phone layout: one card per key instead of a wide table. */
const CliKeyCards: React.FC<CliKeysTableProps> = ({ keys, loadingKeys, currentUserId, ...actions }) => {
  if (keys.length === 0) {
    return (
      <p className="md:hidden rounded-xl border border-zinc-200 px-4 py-6 text-center text-xs text-zinc-500">
        {loadingKeys ? 'Loading CLI keys…' : 'No CLI keys yet. Generate one above to authorize an agent or terminal.'}
      </p>
    );
  }
  return (
    <ul className="md:hidden divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white">
      {keys.map((k) => {
        const isOwner = k.is_owner ?? k.created_by === currentUserId;
        const ownerLabel = isOwner ? 'You' : k.owner_name || k.owner_email || `Admin ${k.created_by.slice(0, 8)}`;
        return (
          <li key={k.id} className="space-y-2.5 px-4 py-3.5">
            <div className="flex items-center justify-between gap-3">
              <p className="truncate text-[13px] font-semibold text-black">{k.name}</p>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  k.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-zinc-100 text-zinc-500 line-through'
                }`}
              >
                {k.is_active ? 'Active' : 'Revoked'}
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-zinc-500">
              <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-zinc-800">{k.key_prefix}…</span>
              <CliScopeBadge scope={k.scope} />
              <span className="inline-flex min-w-0 items-center gap-1">
                {!isOwner && <Lock className="h-3 w-3 shrink-0 text-zinc-400" />}
                <span className="truncate">{ownerLabel}</span>
              </span>
            </div>
            <dl className="grid grid-cols-2 gap-3 rounded-lg bg-zinc-50 px-3 py-2 text-[11px]">
              <div className="min-w-0">
                <dt className="text-[10px] uppercase tracking-[0.1em] text-zinc-400">Created</dt>
                <dd className="mt-0.5 truncate tabular-nums text-zinc-700">{formatKeyCreated(k.created_at)}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[10px] uppercase tracking-[0.1em] text-zinc-400">Last used</dt>
                <dd className={`mt-0.5 truncate tabular-nums ${k.last_used_at ? 'text-zinc-700' : 'text-zinc-400'}`}>
                  {formatKeyLastUsed(k.last_used_at)}
                </dd>
              </div>
            </dl>
            {isOwner ? (
              <CliKeyActions
                keyItem={k}
                isOwner
                canCopy={Boolean(k.can_copy)}
                className="justify-start"
                {...actions}
              />
            ) : (
              <p className="text-[11px] text-zinc-400">Only the admin who created this key can manage it.</p>
            )}
          </li>
        );
      })}
    </ul>
  );
};
