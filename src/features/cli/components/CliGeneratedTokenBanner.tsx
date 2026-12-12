import React from 'react';
import { Check, Copy, Key, X } from 'lucide-react';

interface CliGeneratedTokenBannerProps {
  token: string;
  userEmail?: string | null;
  copiedToken: boolean;
  onCopy: () => void;
  onDismiss: () => void;
}

/** One-time callout displaying a newly minted CLI bearer key. */
export const CliGeneratedTokenBanner: React.FC<CliGeneratedTokenBannerProps> = ({
  token,
  userEmail,
  copiedToken,
  onCopy,
  onDismiss,
}) => (
  <div className="mb-6 p-4 rounded-xl bg-[#FAFAFA] border-2 border-black text-black">
    <div className="flex items-start justify-between gap-3 mb-2">
      <div className="flex items-center space-x-2">
        <Key className="w-4 h-4 text-black shrink-0" />
        <span className="text-xs font-bold uppercase tracking-wider">
          New CLI Key Generated — Copy Now
        </span>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        className="text-zinc-500 hover:text-black"
        aria-label="Dismiss generated key"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
    <p className="text-xs text-zinc-600 mb-3 leading-relaxed">
      Saved securely with SHA-256 verification. Only your account (
      {userEmail || 'the creating admin'}) can re-copy this key later.
    </p>
    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
      <code className="flex-1 bg-white border border-zinc-300 rounded-lg px-3 py-2 text-xs font-mono text-black select-all break-all">
        {token}
      </code>
      <button
        type="button"
        onClick={onCopy}
        className="inline-flex items-center justify-center space-x-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-black text-white hover:bg-zinc-800 transition-colors shrink-0 whitespace-nowrap"
      >
        {copiedToken ? (
          <>
            <Check className="w-3.5 h-3.5 text-white" />
            <span>Copied!</span>
          </>
        ) : (
          <>
            <Copy className="w-3.5 h-3.5 text-white" />
            <span>Copy Key</span>
          </>
        )}
      </button>
    </div>
  </div>
);
