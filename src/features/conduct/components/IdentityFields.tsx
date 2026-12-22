import React, { useRef } from 'react';
import { FileText, Upload, X } from 'lucide-react';
import { IDENTITY_KINDS, MAX_IDENTITY_FILES } from '../conduct.constants';
import type { useConductForm } from '../conduct.controller';

/** Which document, and its photos or PDF. Asked once, with the first signature. */
export const IdentityFields: React.FC<{ form: ReturnType<typeof useConductForm> }> = ({ form }) => {
  const fileInput = useRef<HTMLInputElement | null>(null);
  return (
    <fieldset>
      <legend className="mb-3 text-[15px] font-semibold text-black">Identity document</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {IDENTITY_KINDS.map((k) => (
          <label key={k.id} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-zinc-300 px-4 text-[14px] text-black transition-colors hover:border-black has-checked:border-black has-checked:bg-black has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-black">
            <input type="radio" name="conduct-kind" value={k.id} checked={form.idKind === k.id} onChange={() => form.setIdKind(k.id)} className="h-4 w-4 shrink-0 accent-white" />
            {k.label}
          </label>
        ))}
      </div>
      {form.idFiles.length > 0 && (
        <ul className="mt-3 space-y-2">
          {form.idFiles.map((file, i) => (
            <li key={`${file.name}-${i}`} className="flex items-center gap-3 rounded-xl bg-zinc-100 py-1 pl-4 pr-1">
              <FileText className="h-4 w-4 shrink-0 text-zinc-600" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-[14px] text-black">{file.name}</span>
              <button type="button" onClick={() => form.removeFile(i)} aria-label={`Remove ${file.name}`} className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg text-zinc-600 hover:text-black">
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {form.idFiles.length < MAX_IDENTITY_FILES && (
        <button type="button" onClick={() => fileInput.current?.click()} className="mt-3 flex h-16 w-full cursor-pointer items-center justify-center gap-2.5 rounded-xl border border-dashed border-zinc-400 text-[14px] font-semibold text-black hover:border-black hover:bg-zinc-50">
          <Upload className="h-4 w-4" aria-hidden="true" />
          {form.idFiles.length ? 'Add the other side' : 'Add a photo or PDF'}
        </button>
      )}
      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        multiple
        className="hidden"
        aria-label="Identity document file"
        onChange={(e) => {
          form.addFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <p className="mt-3 text-[13px] leading-relaxed text-zinc-600">Only the Chairman and the CEO can open it, and each opening is recorded. Other members never see it.</p>
    </fieldset>
  );
};
