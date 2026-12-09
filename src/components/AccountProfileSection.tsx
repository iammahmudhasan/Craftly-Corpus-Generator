import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Shield,
  UserPlus,
  X,
} from 'lucide-react';
import {
  buildLegalAgreementPdfBytes,
  buildPersonalInvitationLink,
  readDepartmentShiftCache,
  SECURITY_CREDENTIAL_ROWS,
  writeDepartmentShiftCache,
  type DepartmentShiftRequest,
  type SecurityCredentialActionId,
} from '../lib/accountProfile';
import {
  CANONICAL_DEPARTMENTS,
  getDepartmentDefinition,
  resolveDepartmentAccess,
} from '../lib/workspaceDepartments';
import { resolveAuthRedirectOrigin } from '../lib/authHelpers';
import { UserAvatar } from './UserAvatar';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { DepartmentId, UserProfile } from '../types/database';

interface AccountProfileSectionProps {
  displayName: string;
  roleTitle: string;
  avatarUrl?: string | null;
  userId?: string | null;
  userEmail?: string | null;
  isAdmin: boolean;
  profile?: UserProfile | null;
  metadataPhone?: string | null;
  onOpenProfileModal: () => void;
}

const ACTION_ICONS: Record<SecurityCredentialActionId, React.FC<{ className?: string }>> = {
  legal_agreement: FileText,
  invitation: UserPlus,
  department_shift: ArrowLeftRight,
};

export const AccountProfileSection: React.FC<AccountProfileSectionProps> = ({
  displayName,
  roleTitle,
  avatarUrl,
  userId,
  userEmail,
  isAdmin,
  profile,
  metadataPhone,
  onOpenProfileModal,
}) => {
  const access = useMemo(
    () =>
      resolveDepartmentAccess({
        profile,
        isAdmin,
        displayName,
      }),
    [profile, isAdmin, displayName]
  );

  const deptDef = useMemo(
    () => getDepartmentDefinition(access.assignedDepartment),
    [access.assignedDepartment]
  );
  const scopeLabel = access.isCeo ? 'Craftly' : deptDef.label;

  const resolvedPhone =
    (typeof profile?.phone === 'string' && profile.phone.trim()) ||
    (typeof metadataPhone === 'string' && metadataPhone.trim()) ||
    'Not registered';

  const [activeModal, setActiveModal] = useState<SecurityCredentialActionId | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Department shift state
  const shiftTargets = useMemo(
    () => CANONICAL_DEPARTMENTS.filter((d) => d.id !== access.assignedDepartment),
    [access.assignedDepartment]
  );
  const [targetShiftDept, setTargetShiftDept] = useState<DepartmentId>(
    shiftTargets[0]?.id ?? 'marketing'
  );
  const [shiftReason, setShiftReason] = useState('');
  const [shiftRequests, setShiftRequests] = useState<DepartmentShiftRequest[]>(() =>
    readDepartmentShiftCache()
  );
  const [shiftSubmitting, setShiftSubmitting] = useState(false);
  const [shiftNote, setShiftNote] = useState<string | null>(null);
  const [shiftTableMissing, setShiftTableMissing] = useState(false);

  useEffect(() => {
    setTargetShiftDept(shiftTargets[0]?.id ?? 'marketing');
  }, [shiftTargets]);

  useEffect(() => {
    if (activeModal !== 'department_shift' || !isSupabaseConfigured || !userId) return;
    let cancelled = false;

    const loadShifts = async () => {
      try {
        const { data, error } = await supabase
          .from('department_shift_requests')
          .select(
            'id, requester_id, requester_name, from_department, to_department, reason, status, reviewed_by, reviewed_at, created_at, updated_at'
          )
          .order('created_at', { ascending: false })
          .limit(30);

        if (cancelled) return;
        if (error) {
          const msg = String(error.message || '').toLowerCase();
          if (error.code === '42P01' || error.code === 'PGRST205' || msg.includes('department_shift_requests')) {
            setShiftTableMissing(true);
          }
          return;
        }
        const rows = (data ?? []) as DepartmentShiftRequest[];
        setShiftRequests(rows);
        writeDepartmentShiftCache(rows);
      } catch {
        // Keep local cache on network interruption
      }
    };

    void loadShifts();
    return () => {
      cancelled = true;
    };
  }, [activeModal, userId]);

  const copyText = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(key);
      setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownloadAgreement = () => {
    const bytes = buildLegalAgreementPdfBytes({
      fullName: displayName,
      positionTitle: roleTitle,
      departmentLabel: scopeLabel,
      email: userEmail || '',
      phone: resolvedPhone,
    });
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    const safeName = displayName.replace(/[^A-Za-z0-9._-]+/g, '-') || 'Member';
    triggerBlobDownload(
      new Blob([copy.buffer], { type: 'application/pdf' }),
      `Craftly-Legal-Agreement-${safeName}.pdf`
    );
  };

  const handleSubmitShiftRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (shiftSubmitting) return;
    setShiftSubmitting(true);
    setShiftNote(null);

    const nowIso = new Date().toISOString();
    const localId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `shift-${Date.now()}`;

    const optimistic: DepartmentShiftRequest = {
      id: localId,
      requester_id: userId || 'local-user',
      requester_name: displayName,
      from_department: access.assignedDepartment,
      to_department: targetShiftDept,
      reason: shiftReason.trim(),
      status: 'pending',
      reviewed_by: null,
      reviewed_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    try {
      let persisted = optimistic;
      if (isSupabaseConfigured && userId && !shiftTableMissing) {
        const { data, error } = await supabase
          .from('department_shift_requests')
          .insert({
            requester_id: userId,
            requester_name: displayName,
            from_department: access.assignedDepartment,
            to_department: targetShiftDept,
            reason: shiftReason.trim(),
          })
          .select(
            'id, requester_id, requester_name, from_department, to_department, reason, status, reviewed_by, reviewed_at, created_at, updated_at'
          )
          .single();

        if (error) {
          const msg = String(error.message || '').toLowerCase();
          if (error.code === '42P01' || error.code === 'PGRST205' || msg.includes('department_shift_requests')) {
            setShiftTableMissing(true);
          } else {
            throw new Error(error.message);
          }
        } else if (data) {
          persisted = data as DepartmentShiftRequest;
        }
      }

      const nextList = [persisted, ...shiftRequests];
      setShiftRequests(nextList);
      writeDepartmentShiftCache(nextList);
      setShiftReason('');
      setShiftNote('Department shift request submitted.');
    } catch (err) {
      setShiftNote(err instanceof Error ? err.message : 'Unable to submit shift request.');
    } finally {
      setShiftSubmitting(false);
    }
  };

  const handleReviewShiftRequest = async (
    req: DepartmentShiftRequest,
    nextStatus: 'approved' | 'declined' | 'cancelled'
  ) => {
    const canPerform =
      nextStatus === 'cancelled'
        ? req.requester_id === (userId || 'local-user') && req.status === 'pending'
        : access.isCeo;
    if (!canPerform) return;

    const nowIso = new Date().toISOString();
    try {
      if (isSupabaseConfigured && userId && !shiftTableMissing) {
        const updatePayload =
          nextStatus === 'cancelled'
            ? { status: nextStatus }
            : { status: nextStatus, reviewed_by: userId, reviewed_at: nowIso };
        const { error } = await supabase
          .from('department_shift_requests')
          .update(updatePayload)
          .eq('id', req.id);
        if (error) {
          throw new Error(error.message);
        }
      }

      const nextList = shiftRequests.map((item) =>
        item.id === req.id
          ? {
              ...item,
              status: nextStatus,
              reviewed_by: nextStatus === 'cancelled' ? null : userId || item.reviewed_by,
              reviewed_at: nextStatus === 'cancelled' ? null : nowIso,
              updated_at: nowIso,
            }
          : item
      );
      setShiftRequests(nextList);
      writeDepartmentShiftCache(nextList);
    } catch (err) {
      setShiftNote(err instanceof Error ? err.message : 'Unable to update shift request.');
    }
  };

  const inviteUrl = useMemo(() => {
    const origin =
      resolveAuthRedirectOrigin({
        configuredSiteUrl: import.meta.env.VITE_PUBLIC_SITE_URL,
        windowOrigin: typeof window !== 'undefined' ? window.location.origin : undefined,
      }) ?? 'https://craftly.ai';
    return buildPersonalInvitationLink(origin, userId || 'member');
  }, [userId]);

  const activeModalMeta = SECURITY_CREDENTIAL_ROWS.find((row) => row.id === activeModal) ?? null;

  return (
    <div>
      {/* Header matching reference screenshot */}
      <div>
        <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-black leading-tight">
          Account Profile
        </h1>
        <p className="mt-1 text-[13px] text-zinc-500">
          Manage your cryptographic identity, legal agreements, and workspace sessions.
        </p>
      </div>

      {/* Two-Column Monochrome Profile + Security Credentials */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-[minmax(0,390px)_1fr] gap-6 items-start">
        {/* Left Identity Summary Card */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-7 sm:p-8">
          <div className="flex flex-col items-center text-center pb-6 border-b border-zinc-100">
            <UserAvatar
              name={displayName}
              avatarUrl={avatarUrl}
              size="profile"
              tone="dark"
              priority
            />

            <h2 className="mt-4 text-lg font-bold tracking-tight text-black">{displayName}</h2>

            <span className="mt-1.5 inline-flex items-center px-2.5 py-0.5 rounded bg-zinc-100 text-[11px] font-semibold text-black">
              {roleTitle}
            </span>

            <p className="mt-1.5 text-xs text-zinc-400">{scopeLabel}</p>

            <button
              type="button"
              onClick={onOpenProfileModal}
              className="mt-3 text-[11px] font-medium text-zinc-500 hover:text-black underline underline-offset-4 transition-colors cursor-pointer"
            >
              Edit name & avatar
            </button>
          </div>

          <div className="pt-6 space-y-4 text-left">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                REGISTERED PHONE
              </p>
              <p className="mt-1 text-xs font-medium text-black tabular-nums">{resolvedPhone}</p>
            </div>

            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                WORKSPACE EMAIL
              </p>
              <p className="mt-1 text-xs font-medium text-black break-all">
                {userEmail || '—'}
              </p>
            </div>
          </div>
        </div>

        {/* Right Security & Workspace Credentials List */}
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-3.5">
            <Shield className="w-4 h-4 text-black shrink-0" />
            <h2 className="text-xs font-bold tracking-tight text-black">
              Security & Workspace Credentials
            </h2>
          </div>

          <div className="space-y-3">
            {SECURITY_CREDENTIAL_ROWS.map((item) => {
              const Icon = ACTION_ICONS[item.id];
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setShiftNote(null);
                    setActiveModal(item.id);
                  }}
                  className="w-full flex items-center justify-between gap-4 p-4 rounded-xl border border-zinc-200 bg-white hover:border-black hover:bg-[#FAFAFA] transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-9 h-9 rounded-lg border border-zinc-200 bg-[#FAFAFA] flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4 text-zinc-700" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[13px] font-bold text-black leading-snug">
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                        {item.subtitle}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Monochrome Action Modal for Credential Rows */}
      {activeModal && activeModalMeta && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setActiveModal(null)}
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
                onClick={() => setActiveModal(null)}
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
                      {access.isCeo ? 'ORGANIZATION' : 'DEPARTMENT'}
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
                  onClick={handleDownloadAgreement}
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
                      onClick={() => copyText(inviteUrl, 'invite-url')}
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
                <form onSubmit={handleSubmitShiftRequest} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                        CURRENT DEPARTMENT
                      </label>
                      <div className="px-3 py-2 rounded-lg border border-zinc-200 bg-[#FAFAFA] text-xs font-medium text-zinc-700">
                        {deptDef.label}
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
                          {access.isCeo && req.status === 'pending' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleReviewShiftRequest(req, 'approved')}
                                className="px-2.5 py-1 rounded bg-[#09090B] text-white text-[11px] font-medium cursor-pointer"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReviewShiftRequest(req, 'declined')}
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
                                onClick={() => handleReviewShiftRequest(req, 'cancelled')}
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
      )}
    </div>
  );
};
