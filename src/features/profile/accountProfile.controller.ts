import { useEffect, useMemo, useState } from 'react';
import {
  buildLegalAgreementPdfBytes,
  buildPersonalInvitationLink,
  readDepartmentShiftCache,
  SECURITY_CREDENTIAL_ROWS,
  writeDepartmentShiftCache,
  type DepartmentShiftRequest,
  type SecurityCredentialActionId,
} from '../../lib/accountProfile';
import {
  CANONICAL_DEPARTMENTS,
  getDepartmentDefinition,
  resolveDepartmentAccess,
} from '../../lib/workspaceDepartments';
import { resolveAuthRedirectOrigin } from '../../lib/authHelpers';
import { isSupabaseConfigured } from '../../lib/supabase';
import type { DepartmentId, UserProfile } from '../../types/database';
import {
  fetchDepartmentShiftRequests,
  insertDepartmentShiftRequest,
  updateDepartmentShiftStatus,
} from './accountProfile.service';

interface UseAccountProfileControllerParams {
  displayName: string;
  roleTitle: string;
  userId?: string | null;
  userEmail?: string | null;
  isAdmin: boolean;
  profile?: UserProfile | null;
  metadataPhone?: string | null;
}

/** Controller hook managing account credentials modals, agreement downloads, and department shifts. */
export function useAccountProfileController({
  displayName,
  roleTitle,
  userId,
  userEmail,
  isAdmin,
  profile,
  metadataPhone,
}: UseAccountProfileControllerParams) {
  const access = useMemo(
    () => resolveDepartmentAccess({ profile, isAdmin, displayName }),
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

    const load = async () => {
      try {
        const res = await fetchDepartmentShiftRequests();
        if (cancelled) return;
        if (res.tableMissing) {
          setShiftTableMissing(true);
          return;
        }
        if (res.rows) {
          setShiftRequests(res.rows);
          writeDepartmentShiftCache(res.rows);
        }
      } catch {
        // Keep local cache on network interruption
      }
    };

    void load();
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
    const blob = new Blob([copy.buffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Craftly-Legal-Agreement-${safeName}.pdf`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleSubmitShiftRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (shiftSubmitting) return;
    setShiftSubmitting(true);
    setShiftNote(null);

    try {
      const res = await insertDepartmentShiftRequest({
        userId,
        displayName,
        fromDepartment: access.assignedDepartment,
        toDepartment: targetShiftDept,
        reason: shiftReason,
        tableMissing: shiftTableMissing,
      });
      if (res.tableMissing) {
        setShiftTableMissing(true);
      }
      const nextList = [res.row, ...shiftRequests];
      setShiftRequests(nextList);
      writeDepartmentShiftCache(nextList);
      setShiftReason('');
      setShiftNote('Department shift request submitted.');
    } catch (err) {
      setShiftNote(
        err instanceof Error ? err.message : 'Unable to submit shift request.'
      );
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
      await updateDepartmentShiftStatus({
        requestId: req.id,
        userId,
        nextStatus,
        nowIso,
        tableMissing: shiftTableMissing,
      });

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
      setShiftNote(
        err instanceof Error ? err.message : 'Unable to update shift request.'
      );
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

  const activeModalMeta =
    SECURITY_CREDENTIAL_ROWS.find((row) => row.id === activeModal) ?? null;

  return {
    access,
    deptDef,
    scopeLabel,
    resolvedPhone,
    activeModal,
    setActiveModal,
    activeModalMeta,
    copiedId,
    shiftTargets,
    targetShiftDept,
    setTargetShiftDept,
    shiftReason,
    setShiftReason,
    shiftRequests,
    shiftSubmitting,
    shiftNote,
    setShiftNote,
    inviteUrl,
    copyText,
    handleDownloadAgreement,
    handleSubmitShiftRequest,
    handleReviewShiftRequest,
  };
}
