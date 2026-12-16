import React from 'react';
import { Ban, Check, Copy, Loader2, Lock, Trash2 } from 'lucide-react';
import type { CliApiKey } from '../../../types/database';

export interface CliKeyActionsProps {
  keyItem: CliApiKey;
  isOwner: boolean;
  canCopy: boolean;
  copyingKeyId: string | null;
  copiedKeyId: string | null;
  actionId: string | null;
  onCopyKey: (keyItem: CliApiKey) => void;
  onRevokeKey: (keyItem: CliApiKey) => void;
  onDeleteKey: (keyItem: CliApiKey) => void;
  className?: string;
}

/** Copy / revoke / delete buttons for one CLI key (owner only), shared by the table and phone cards. */
export const CliKeyActions: React.FC<CliKeyActionsProps> = ({
  keyItem,
  isOwner,
  canCopy,
  copyingKeyId,
  copiedKeyId,
  actionId,
  onCopyKey,
  onRevokeKey,
  onDeleteKey,
  className = 'justify-end',
}) => (
  <div className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
    {isOwner ? (
      <>
        {canCopy ? (
          <button
            type="button"
            onClick={() => onCopyKey(keyItem)}
            disabled={copyingKeyId === keyItem.id || actionId === keyItem.id}
            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-black text-white hover:bg-zinc-800 transition-colors disabled:opacity-50 whitespace-nowrap"
            title="Copy your CLI API key to clipboard"
          >
            {copyingKeyId === keyItem.id ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin text-white" />
                <span>Copying...</span>
              </>
            ) : copiedKeyId === keyItem.id ? (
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
        {keyItem.is_active && (
          <button
            type="button"
            onClick={() => onRevokeKey(keyItem)}
            disabled={actionId === keyItem.id}
            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md text-xs font-medium bg-white text-black hover:bg-zinc-100 border border-zinc-300 transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            {actionId === keyItem.id ? (
              <Loader2 className="w-3 h-3 animate-spin text-black" />
            ) : (
              <Ban className="w-3 h-3 text-black" />
            )}
            <span>Revoke</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => onDeleteKey(keyItem)}
          disabled={actionId === keyItem.id}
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
);
