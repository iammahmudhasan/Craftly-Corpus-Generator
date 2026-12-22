import React from 'react';
import {
  ArrowLeftRight,
  ChevronRight,
  FileText,
  Shield,
  UserPlus,
} from 'lucide-react';
import {
  SECURITY_CREDENTIAL_ROWS,
  type SecurityCredentialActionId,
} from '../lib/accountProfile';
import { SignOutCard } from './SignOutCard';
import { UserAvatar } from './UserAvatar';
import { useAccountProfileController } from '../features/profile/accountProfile.controller';
import { VerificationMethodsCard } from '../features/mfa';
import { AccountCredentialModal } from '../features/profile/components/AccountCredentialModal';
import type { UserProfile } from '../types/database';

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
  onSignOut: () => void;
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
  onSignOut,
}) => {
  const {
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
  } = useAccountProfileController({
    displayName,
    roleTitle,
    userId,
    userEmail,
    isAdmin,
    profile,
    metadataPhone,
  });

  return (
    <div>
      {/* Header matching workspace layout */}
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
        <div>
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
          {/* Phones sign out on the Profile tab. */}
          <div className="mt-3 hidden lg:block"><SignOutCard onSignOut={onSignOut} /></div>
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
          <VerificationMethodsCard email={userEmail ?? null} />
        </div>
      </div>

      {activeModal && activeModalMeta && (
        <AccountCredentialModal
          activeModal={activeModal}
          activeModalMeta={activeModalMeta}
          displayName={displayName}
          roleTitle={roleTitle}
          scopeLabel={scopeLabel}
          isCeo={access.isCeo}
          deptLabel={deptDef.label}
          userId={userId}
          inviteUrl={inviteUrl}
          copiedId={copiedId}
          shiftTargets={shiftTargets}
          targetShiftDept={targetShiftDept}
          setTargetShiftDept={setTargetShiftDept}
          shiftReason={shiftReason}
          setShiftReason={setShiftReason}
          shiftRequests={shiftRequests}
          shiftSubmitting={shiftSubmitting}
          shiftNote={shiftNote}
          onClose={() => setActiveModal(null)}
          onCopy={(value, key) => void copyText(value, key)}
          onDownloadAgreement={handleDownloadAgreement}
          onSubmitShift={(e) => void handleSubmitShiftRequest(e)}
          onReviewShift={(req, status) => void handleReviewShiftRequest(req, status)}
        />
      )}
    </div>
  );
};
