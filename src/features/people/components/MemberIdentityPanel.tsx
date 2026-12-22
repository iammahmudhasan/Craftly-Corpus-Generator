import React, { useEffect, useState } from 'react';
import { FileText, Loader2 } from 'lucide-react';
import { IDENTITY_KINDS, openMemberIdentity } from '../../conduct';
import { useAction } from '../people.controller';

type OpenRecord = Awaited<ReturnType<typeof openMemberIdentity>>;

/** The member's signature and document. They are fetched only on request, and each opening is recorded. */
export const MemberIdentityPanel: React.FC<{ userId: string }> = ({ userId }) => {
  const [record, setRecord] = useState<OpenRecord | null>(null);
  const action = useAction();
  useEffect(
    () => () => {
      if (record) [record.signatureUrl, ...record.documents.map((d) => d.url)].forEach((url) => URL.revokeObjectURL(url));
    },
    [record]
  );

  if (!record) {
    return (
      <div>
        <button
          type="button"
          disabled={action.busy}
          onClick={() => void action.run(async () => setRecord(await openMemberIdentity(userId)))}
          className="flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-zinc-300 px-4 text-[13px] font-medium text-black hover:border-black disabled:opacity-50"
        >
          {action.busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          Open signature and document
        </button>
        <p className="mt-2 text-[12px] text-zinc-600">Each opening is recorded with your name.</p>
        {action.error && <p role="alert" className="mt-2 text-[13px] text-red-600">{action.error}</p>}
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-zinc-700">
        <strong className="font-semibold text-black">{record.legal_name}</strong> · {IDENTITY_KINDS.find((k) => k.id === record.id_kind)?.label} · version {record.version}, {new Date(record.signed_at).toLocaleString()}
      </p>
      <img src={record.signatureUrl} alt="Signature" className="h-28 w-full rounded-xl border border-zinc-200 bg-white object-contain" />
      {record.documents.map((d, i) => (
        <a key={d.url} href={d.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl border border-zinc-200 text-[13px] font-medium text-black hover:border-black">
          {d.isPdf ? (
            <span className="flex items-center gap-2 px-4 py-3"><FileText className="h-4 w-4" aria-hidden="true" />Open the PDF</span>
          ) : (
            <img src={d.url} alt={`Document, page ${i + 1}`} className="max-h-72 w-full bg-zinc-50 object-contain" />
          )}
        </a>
      ))}
    </div>
  );
};
