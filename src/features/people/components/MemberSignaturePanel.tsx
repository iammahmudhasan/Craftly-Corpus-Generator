import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { openMemberSignature } from '../../conduct';
import { useAction } from '../people.controller';

type OpenRecord = Awaited<ReturnType<typeof openMemberSignature>>;

/** The member's signature. It is fetched only on request, and each opening is recorded. */
export const MemberSignaturePanel: React.FC<{ userId: string }> = ({ userId }) => {
  const [record, setRecord] = useState<OpenRecord | null>(null);
  const action = useAction();
  useEffect(
    () => () => {
      if (record) URL.revokeObjectURL(record.signatureUrl);
    },
    [record]
  );

  if (!record) {
    return (
      <div>
        <button
          type="button"
          disabled={action.busy}
          onClick={() => void action.run(async () => setRecord(await openMemberSignature(userId)))}
          className="flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-zinc-300 px-4 text-[13px] font-medium text-black hover:border-black disabled:opacity-50"
        >
          {action.busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          Open signature
        </button>
        <p className="mt-2 text-[12px] text-zinc-600">Each opening is recorded with your name.</p>
        {action.error && <p role="alert" className="mt-2 text-[13px] text-red-600">{action.error}</p>}
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-zinc-700">
        <strong className="font-semibold text-black">{record.legal_name}</strong> · version {record.version}, {new Date(record.signed_at).toLocaleString()}
      </p>
      <img src={record.signatureUrl} alt="Signature" className="h-28 w-full rounded-xl border border-zinc-200 bg-white object-contain" />
    </div>
  );
};
