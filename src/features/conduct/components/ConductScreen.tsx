import React, { useRef } from 'react';
import { FileText, Loader2, Upload, X } from 'lucide-react';
import { IDENTITY_KINDS, MAX_IDENTITY_FILES } from '../conduct.constants';
import { useConductForm } from '../conduct.controller';
import type { ConductStatus, IdentityKind } from '../conduct.types';
import { ConductText } from './ConductText';
import { SignaturePad } from './SignaturePad';

const fieldClass = 'h-12 w-full rounded-xl border border-zinc-300 bg-white px-4 text-[14px] text-black placeholder:text-zinc-500 focus:border-black focus:outline-none';
const labelClass = 'mb-1.5 block text-[13px] font-semibold text-black';

interface ConductScreenProps {
  userId: string;
  status: ConductStatus;
  onSigned: () => void | Promise<void>;
  onSignOut: () => void;
}

/** Stands before the workspace until the member has read and signed the current Code of Conduct. */
export const ConductScreen: React.FC<ConductScreenProps> = ({ userId, status, onSigned, onSignOut }) => {
  const form = useConductForm(userId, status, onSigned);
  const fileInput = useRef<HTMLInputElement | null>(null);
  return (
    <div className="min-h-dvh bg-zinc-50 px-4 pb-16 pt-8 sm:pt-12">
      <main className="mx-auto w-full max-w-[680px]">
        <img src="/craftly-logo.png" alt="Craftly" className="h-11 w-11 rounded-xl bg-black object-contain" />
        <h1 className="mt-5 text-[26px] font-bold leading-tight tracking-tight text-black">{status.title}</h1>
        <p className="mt-1.5 text-[14px] leading-relaxed text-zinc-600">
          {status.signed_version ? 'The text has changed since you signed. Read it and sign again to go on.' : 'Read this, tell us who you are, and sign. The workspace opens right after.'}
        </p>

        <section aria-label="Text" className="mt-6 max-h-[60dvh] overflow-y-auto rounded-2xl border border-zinc-200 bg-white px-5 py-5 sm:px-7">
          <ConductText body={status.body ?? ''} />
        </section>

        <form
          className="mt-6 space-y-6"
          onSubmit={(e) => {
            e.preventDefault();
            void form.submit();
          }}
        >
          <label className="flex cursor-pointer items-start gap-3 text-[14px] leading-relaxed text-black">
            <input type="checkbox" checked={form.agreed} onChange={(e) => form.setAgreed(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-black" />
            I have read the whole text and accept it. I understand that breaking it can end my membership.
          </label>

          <div>
            <label htmlFor="conduct-name" className={labelClass}>Full name, as on your document</label>
            <input id="conduct-name" value={form.legalName} onChange={(e) => form.setLegalName(e.target.value)} maxLength={120} autoComplete="name" className={fieldClass} />
          </div>

          {form.needsIdentity && (
            <div>
              <label htmlFor="conduct-kind" className={labelClass}>Identity document</label>
              <select id="conduct-kind" value={form.idKind ?? ''} onChange={(e) => form.setIdKind((e.target.value || null) as IdentityKind | null)} className={fieldClass}>
                <option value="">Choose a document</option>
                {IDENTITY_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
              </select>
              {form.idFiles.length > 0 && (
                <ul className="mt-3 space-y-2">
                  {form.idFiles.map((file, i) => (
                    <li key={`${file.name}-${i}`} className="flex items-center gap-3 rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5">
                      <FileText className="h-4 w-4 shrink-0 text-zinc-600" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate text-[13px] text-black">{file.name}</span>
                      <button type="button" onClick={() => form.removeFile(i)} aria-label={`Remove ${file.name}`} className="cursor-pointer rounded-md p-1 text-zinc-500 hover:bg-zinc-100 hover:text-black">
                        <X className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {form.idFiles.length < MAX_IDENTITY_FILES && (
                <button type="button" onClick={() => fileInput.current?.click()} className="mt-3 flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-400 bg-white text-[13px] font-medium text-black hover:border-black">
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
              <p className="mt-2 text-[12px] leading-relaxed text-zinc-600">Only the CEO's office can open it, and each opening is recorded. Other members never see it.</p>
            </div>
          )}

          <div>
            <span className={labelClass}>Signature</span>
            <SignaturePad onChange={form.setSignature} />
          </div>

          {form.error && <p role="alert" className="text-[13px] font-medium text-red-600">{form.error}</p>}
          <button type="submit" disabled={form.busy} aria-busy={form.busy} className="flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-black text-[14px] font-semibold text-white hover:bg-zinc-800 disabled:cursor-default disabled:bg-zinc-500">
            {form.busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {form.busy ? 'Saving your signature…' : 'Sign and enter the workspace'}
          </button>
        </form>
        <button type="button" onClick={onSignOut} className="mx-auto mt-6 block cursor-pointer text-[13px] text-zinc-600 hover:text-black">Sign out</button>
      </main>
    </div>
  );
};
