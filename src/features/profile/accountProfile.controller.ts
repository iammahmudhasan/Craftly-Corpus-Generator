import { useMemo, useState } from 'react';
import {
  buildLegalAgreementPdfBytes,
  buildPersonalInvitationLink,
  SECURITY_CREDENTIAL_ROWS,
  type SecurityCredentialActionId,
} from '../../lib/accountProfile';
import {
  getDepartmentDefinition,
  resolveDepartmentAccess,
} from '../../lib/workspaceDepartments';
import { resolveAuthRedirectOrigin } from '../../lib/authHelpers';
import type { UserProfile } from '../../types/database';
interface UseAccountProfileControllerParams {
  displayName: string;
  roleTitle: string;
  userId?: string | null;
  userEmail?: string | null;
  profile?: UserProfile | null;
  metadataPhone?: string | null;
}

/** Controller hook managing account credentials modals, and agreement downloads. */
export function useAccountProfileController({
  displayName,
  roleTitle,
  userId,
  userEmail,
  profile,
  metadataPhone,
}: UseAccountProfileControllerParams) {
  const access = useMemo(
    () => resolveDepartmentAccess({ profile }),
    [profile]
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
    scopeLabel,
    resolvedPhone,
    activeModal,
    setActiveModal,
    activeModalMeta,
    copiedId,
    inviteUrl,
    copyText,
    handleDownloadAgreement,
  };
}
