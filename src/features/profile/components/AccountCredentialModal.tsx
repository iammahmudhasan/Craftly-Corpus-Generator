import React from 'react';
import { Check, Copy, Download, X } from 'lucide-react';
import type { DepartmentShiftRequest, SecurityCredentialActionId } from '../../../lib/accountProfile';
import { getDepartmentDefinition } from '../../../lib/workspaceDepartments';
import type { DepartmentId } from '../../../types/database';

interface AccountCredentialModalProps {
  activeModal: SecurityCredentialActionId;
  activeModalMeta: { id: SecurityCredentialActionId; title: string; subtitle: string };
  displayName: string;
  roleTitle: string;
  scopeLabel: string;
  isCeo: boolean;
  deptLabel: string;
  userId?: string | null;
  inviteUrl: string;
  copiedId: string | null;
  shiftTargets: readonly { id: DepartmentId; label: string }[];
  targetShiftDept: DepartmentId;
  setTargetShiftDept: (dept: DepartmentId) => void;
  shiftReason: string;
  setShiftReason: (reason: string) => void;
  shiftRequests: DepartmentShiftRequest[];
  shiftSubmitting: boolean;
  shiftNote: string | null;
  onClose: () => void;
  onCopy: (value: string, key: string) => void;
  onDownloadAgreement: () => void;
  onSubmitShift: (e: React.FormEvent) => void;
  onReviewShift: (
    req: DepartmentShiftRequest,
    nextStatus: 'approved' | 'declined' | 'cancelled'
  ) => void;
}

/** Modal dialog presenting agreement download, invitation sharing, and shift requests. */
export const AccountCredentialModal: React.FC<AccountCredentialModalProps> = ({
  activeModal,
  activeModalMeta,
  displayName,
  roleTitle,
  scopeLabel,
  isCeo,
  deptLabel,
  userId,
  inviteUrl,
  copiedId,
  shiftTargets,
  targetShiftDept,
  setTargetShiftDept,
  shiftReason,
  setShiftReason,
  shiftRequests,
  shiftSubmitting,
  shiftNote,
  onClose,
  onCopy,
  onDownloadAgreement,
  onSubmitShift,
  onReviewShift,
}) => (
  <div
    className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] flex items-center justify-center p-4"
    onClick={onClose}
  >
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-credential-modal-title"
      className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl space-y-5"
      onClick={(e) => e.stopPropagation()}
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
          <div className="rounded-xl border border-zinc-200 bg-[#FAFAFA] p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                SIGNATORY
              </p>
              <p className="mt-0.5 font-semibold text-black">{displayName}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                POSITION
              </p>
              <p className="mt-0.5 font-semibold text-black">{roleTitle}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                {isCeo ? 'ORGANIZATION' : 'DEPARTMENT'}
              </p>
              <p className="mt-0.5 font-semibold text-black">{scopeLabel}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                AGREEMENT STATUS
              </p>
              <p className="mt-0.5 font-semibold text-black">Executed & Active</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onDownloadAgreement}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Agreement Summary (PDF)</span>
          </button>
        </div>
      )}

      {activeModal === 'invitation' && (
        <div className="space-y-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
              PERSONAL INVITATION LINK
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={inviteUrl}
                className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-zinc-200 bg-[#FAFAFA] text-xs text-black"
              />
              <button
                type="button"
                onClick={() => onCopy(inviteUrl, 'invite-url')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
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

      {activeModal === 'department_shift' && (
        <div className="space-y-4">
          <form onSubmit={onSubmitShift} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                  CURRENT DEPARTMENT
                </label>
                <div className="px-3 py-2 rounded-lg border border-zinc-200 bg-[#FAFAFA] text-xs font-medium text-zinc-700">
                  {deptLabel}
                </div>
              </div>

              <div>
                <label
                  htmlFor="shift-target-dept"
                  className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1"
                >
                  TARGET DEPARTMENT
                </label>
                <select
                  id="shift-target-dept"
                  value={targetShiftDept}
                  onChange={(e) => setTargetShiftDept(e.target.value as DepartmentId)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 bg-white text-xs font-medium text-black focus:outline-none focus:border-black"
                >
                  {shiftTargets.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="shift-reason"
                className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1"
              >
                REASON / NOTES
              </label>
              <textarea
                id="shift-reason"
                rows={3}
                value={shiftReason}
                onChange={(e) => setShiftReason(e.target.value)}
                placeholder="Explain requested role transition or handoff..."
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 bg-white text-xs text-black placeholder:text-zinc-400 focus:outline-none focus:border-black"
              />
            </div>

            {shiftNote && <p className="text-xs font-medium text-black">{shiftNote}</p>}

            <button
              type="submit"
              disabled={shiftSubmitting}
              className="px-4 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-60"
            >
              {shiftSubmitting ? 'Submitting...' : 'Submit Shift Request'}
            </button>
          </form>

          {shiftRequests.length > 0 && (
            <div className="pt-3 border-t border-zinc-100 space-y-2 max-h-48 overflow-y-auto">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                REQUEST HISTORY
              </p>
              {shiftRequests.map((req) => (
                <div
                  key={req.id}
                  className="p-3 rounded-xl border border-zinc-200 bg-[#FAFAFA] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-black">
                      {getDepartmentDefinition(req.from_department).label} →{' '}
                      {getDepartmentDefinition(req.to_department).label}
                    </p>
                    <p className="text-[11px] text-zinc-500 mt-0.5 capitalize">
                      {req.requester_name} · Status: {req.status}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isCeo && req.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          onClick={() => onReviewShift(req, 'approved')}
                          className="px-2.5 py-1 rounded bg-[#09090B] text-white text-[11px] font-medium cursor-pointer"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => onReviewShift(req, 'declined')}
                          className="px-2.5 py-1 rounded border border-zinc-300 bg-white text-black text-[11px] font-medium cursor-pointer"
                        >
                          Decline
                        </button>
                      </>
                    )}
                    {req.requester_id === (userId || 'local-user') &&
                      req.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => onReviewShift(req, 'cancelled')}
                          className="px-2.5 py-1 rounded border border-zinc-300 bg-white text-zinc-700 hover:text-black text-[11px] font-medium cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  </div>
);
