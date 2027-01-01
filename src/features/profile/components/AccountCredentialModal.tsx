import React from 'react';
import { Check, Copy, Download, X } from 'lucide-react';
import type { SecurityCredentialActionId } from '../../../lib/accountProfile';
import { ModalBox } from '../../../components/ModalBox';

interface AccountCredentialModalProps {
  activeModal: SecurityCredentialActionId;
  activeModalMeta: { id: SecurityCredentialActionId; title: string; subtitle: string };
  displayName: string;
  roleTitle: string;
  scopeLabel: string;
  isCeo: boolean;
  inviteUrl: string;
  copiedId: string | null;
  onClose: () => void;
  onCopy: (value: string, key: string) => void;
  onDownloadAgreement: () => void;
}

/** Modal dialog presenting the agreement download and invitation sharing. */
export const AccountCredentialModal: React.FC<AccountCredentialModalProps> = ({
  activeModal,
  activeModalMeta,
  displayName,
  roleTitle,
  scopeLabel,
  isCeo,
  inviteUrl,
  copiedId,
  onClose,
  onCopy,
  onDownloadAgreement,
}) => (
  <div
    className="fixed inset-0 z-50 bg-shade/40 backdrop-blur-[1px] flex items-center justify-center p-4"
    onClick={(e) => e.target === e.currentTarget && onClose()}
  >
    <ModalBox
      onEscape={onClose}
      aria-labelledby="account-credential-modal-title"
      className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl space-y-5"
    >
      <div className="flex items-start justify-between gap-3 border-b border-zinc-100 pb-4">
        <div>
          <h3
            id="account-credential-modal-title"
            className="text-base font-bold tracking-tight text-black"
          >
            {activeModalMeta.title}
          </h3>
          <p className="mt-1 text-xs text-zinc-500">{activeModalMeta.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="w-7 h-7 rounded-lg border border-zinc-200 flex items-center justify-center text-zinc-500 hover:text-black hover:border-black transition-colors cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {activeModal === 'legal_agreement' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-zinc-200 bg-paper p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                SIGNATORY
              </p>
              <p className="mt-0.5 font-semibold text-black">{displayName}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                POSITION
              </p>
              <p className="mt-0.5 font-semibold text-black">{roleTitle}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                {isCeo ? 'ORGANIZATION' : 'DEPARTMENT'}
              </p>
              <p className="mt-0.5 font-semibold text-black">{scopeLabel}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                AGREEMENT STATUS
              </p>
              <p className="mt-0.5 font-semibold text-black">Executed & Active</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onDownloadAgreement}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-ink text-white text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Agreement Summary (PDF)</span>
          </button>
        </div>
      )}

      {activeModal === 'invitation' && (
        <div className="space-y-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-1.5">
              PERSONAL INVITATION LINK
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={inviteUrl}
                className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-zinc-200 bg-paper text-xs text-black"
              />
              <button
                type="button"
                onClick={() => onCopy(inviteUrl, 'invite-url')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-ink text-white text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
              >
                {copiedId === 'invite-url' ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedId === 'invite-url' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </ModalBox>
  </div>
);
