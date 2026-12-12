import React from 'react';
import { Ban, Check, Copy, Loader2, Lock, Trash2 } from 'lucide-react';
import type { CliApiKey } from '../../../types/database';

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
          CLI API Keys ({activeCount} active / {keys.length} total)
        </h3>
      </div>

      <div className="overflow-x-auto lg:overflow-x-visible rounded-xl border border-zinc-200/90 bg-white">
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
                      {new Date(k.created_at).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </td>
                    <td className="hidden xl:table-cell py-3 px-3.5 font-mono text-zinc-500 text-[11px] whitespace-nowrap">
                      {k.last_used_at
                        ? new Date(k.last_used_at).toLocaleString(undefined, {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : 'Never used'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {isOwner ? (
                          <>
                            {canCopy ? (
                              <button
                                type="button"
                                onClick={() => onCopyKey(k)}
                                disabled={copyingKeyId === k.id || actionId === k.id}
                                className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-black text-white hover:bg-zinc-800 transition-colors disabled:opacity-50 whitespace-nowrap"
                                title="Copy your CLI API key to clipboard"
                              >
                                {copyingKeyId === k.id ? (
                                  <>
                                    <Loader2 className="w-3 h-3 animate-spin text-white" />
                                    <span>Copying...</span>
                                  </>
                                ) : copiedKeyId === k.id ? (
                                  <>
                                    <Check className="w-3 h-3 text-white" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3 text-white" />
                                    <span>Copy Key</span>
                                  </>
                                )}
                              </button>
                            ) : (
                              <span
                                className="inline-flex items-center space-x-1 px-2 py-1 rounded-md text-[10px] font-mono bg-zinc-100 text-zinc-500 border border-zinc-200 whitespace-nowrap"
                                title="Legacy hash-only key created before re-copy support; generate a new key above to enable re-copy anytime."
                              >
                                <Lock className="w-2.5 h-2.5 text-zinc-400" />
                                <span>Legacy key (hash-only)</span>
                              </span>
                            )}
                            {k.is_active && (
                              <button
                                type="button"
                                onClick={() => onRevokeKey(k)}
                                disabled={actionId === k.id}
                                className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md text-xs font-medium bg-white text-black hover:bg-zinc-100 border border-zinc-300 transition-colors disabled:opacity-50 whitespace-nowrap"
                              >
                                {actionId === k.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin text-black" />
                                ) : (
                                  <Ban className="w-3 h-3 text-black" />
                                )}
                                <span>Revoke</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onDeleteKey(k)}
                              disabled={actionId === k.id}
                              className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md text-xs font-medium bg-white text-zinc-700 hover:text-black hover:bg-zinc-100 border border-zinc-300 transition-colors disabled:opacity-50 whitespace-nowrap"
                              title="Delete key permanently"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Delete</span>
                            </button>
                          </>
                        ) : (
                          <span
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md text-[10px] font-mono bg-zinc-100 text-zinc-500 border border-zinc-200 whitespace-nowrap"
                            title="Only the admin who created this key can copy, revoke, or delete it."
                          >
                            <Lock className="w-2.5 h-2.5 text-zinc-400" />
                            <span>Created by another admin</span>
                          </span>
                        )}
                      </div>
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
