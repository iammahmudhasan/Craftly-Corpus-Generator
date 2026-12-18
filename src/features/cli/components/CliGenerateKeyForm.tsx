import React from 'react';
import { Loader2, Plus } from 'lucide-react';
import type { CliKeyScope } from '../cli.types';

interface CliGenerateKeyFormProps {
  idPrefix: string;
  label: string;
  placeholder: string;
  buttonLabel: string;
  keyLabel: string;
  setKeyLabel: (v: string) => void;
  isGenerating: boolean;
  onGenerate: (e: React.FormEvent) => void;
  /** Admins pick the key's access; contributors always get upload-only keys. */
  scope?: CliKeyScope;
  setScope?: (scope: CliKeyScope) => void;
}

export const CliGenerateKeyForm: React.FC<CliGenerateKeyFormProps> = (p) => (
  <form onSubmit={p.onGenerate} className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3 mb-6">
    <div className="flex-1">
      <label htmlFor={`${p.idPrefix}-label`} className="block text-xs font-medium text-zinc-800 mb-1.5">
        {p.label}
      </label>
      <input
        id={`${p.idPrefix}-label`}
        type="text"
        value={p.keyLabel}
        onChange={(e) => p.setKeyLabel(e.target.value)}
        placeholder={p.placeholder}
        className="w-full bg-[#FAFAFA] border border-zinc-300 focus:border-black focus:ring-1 focus:ring-black rounded-lg px-3 h-10 sm:h-9 text-xs text-black placeholder-zinc-400 transition-colors"
      />
    </div>
    {p.scope && p.setScope && (
      <div className="sm:w-40">
        <label htmlFor={`${p.idPrefix}-scope`} className="block text-xs font-medium text-zinc-800 mb-1.5">
          Access
        </label>
        <select
          id={`${p.idPrefix}-scope`}
          value={p.scope}
          onChange={(e) => p.setScope?.(e.target.value === 'upload' ? 'upload' : 'admin')}
          className="w-full bg-[#FAFAFA] border border-zinc-300 focus:border-black rounded-lg px-2 h-10 sm:h-9 text-xs text-black"
        >
          <option value="admin">Admin (full)</option>
          <option value="upload">Upload only</option>
        </select>
      </div>
    )}
    <button
      type="submit"
      disabled={p.isGenerating}
      className="inline-flex items-center justify-center gap-1.5 px-4 h-10 sm:h-9 rounded-lg text-xs font-semibold bg-black text-white hover:bg-zinc-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
    >
      {p.isGenerating ? <Loader2 className="w-3.5 h-3.5 animate-spin text-white" /> : <Plus className="w-3.5 h-3.5 text-white" />}
      <span>{p.isGenerating ? 'Generating...' : p.buttonLabel}</span>
    </button>
  </form>
);
