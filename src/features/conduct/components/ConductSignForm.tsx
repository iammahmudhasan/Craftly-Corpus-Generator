import React from 'react';
import { Loader2 } from 'lucide-react';
import { useConductForm } from '../conduct.controller';
import { SIGN_ID } from '../conduct.reading';
import type { ConductStatus } from '../conduct.types';
import { IdentityFields } from './IdentityFields';
import { SignaturePad } from './SignaturePad';

interface ConductSignFormProps {
  userId: string;
  status: ConductStatus;
  onSigned: () => void | Promise<void>;
  /** Shown to the CEO before publishing: everything can be tried, nothing is sent. */
  preview: boolean;
}

/** The last page of the document: who signs, the signature, and the button that opens the workspace. */
export const ConductSignForm: React.FC<ConductSignFormProps> = ({ userId, status, onSigned, preview }) => {
  const form = useConductForm(userId, status, onSigned);
  return (
    <section id={SIGN_ID} tabIndex={-1} aria-labelledby="conduct-sign-title" className="scroll-mt-14 border-t-2 border-black py-10 focus:outline-none lg:scroll-mt-0 lg:py-14">
      <h2 id="conduct-sign-title" className="text-[30px] font-bold leading-tight text-black lg:text-[40px]">Your signature</h2>
      <form
        className="mt-8 space-y-9"
        onSubmit={(e) => {
          e.preventDefault();
          if (!preview) void form.submit();
        }}
      >
        <div>
          <label htmlFor="conduct-name" className="mb-3 block text-[15px] font-semibold text-black">Full name, as on your document</label>
          <input id="conduct-name" value={form.legalName} onChange={(e) => form.setLegalName(e.target.value)} maxLength={120} autoComplete="name" className="h-14 w-full rounded-xl border border-zinc-300 bg-white px-4 text-[17px] text-black focus:border-black focus:outline-none" />
        </div>

        {form.needsIdentity && <IdentityFields form={form} />}

        <div>
          <span className="mb-3 block text-[15px] font-semibold text-black">Signature</span>
          <SignaturePad onChange={form.setSignature} name={form.legalName} />
        </div>

        <label className="flex cursor-pointer items-start gap-4 text-[15px] leading-relaxed text-black">
          <input type="checkbox" checked={form.agreed} onChange={(e) => form.setAgreed(e.target.checked)} className="mt-0.5 h-6 w-6 shrink-0 accent-black" />
          I have read the whole text and accept it. I understand that breaking it can end my membership.
        </label>

        <div>
          {form.error && <p role="alert" className="mb-3 text-[14px] font-medium text-red-600">{form.error}</p>}
          <button type="submit" disabled={form.busy || preview} aria-busy={form.busy} className="flex h-14 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-black text-[16px] font-semibold text-white hover:bg-zinc-800 disabled:cursor-default disabled:bg-zinc-500">
            {form.busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {preview ? 'Preview: nothing can be signed here' : form.busy ? 'Saving your signature…' : 'Sign and enter the workspace'}
          </button>
        </div>
      </form>
    </section>
  );
};
