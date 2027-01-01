import React from 'react';
import { UserRoundKey } from 'lucide-react';
import { BigButton, Notice, SignInPage, SmallLine } from './SignInPage';

interface WelcomeBackProps {
  name: string;
  busy: boolean;
  /** What went wrong, or why the workspace was closed. */
  notice: { kind: 'error' | 'info'; text: string } | null;
  onContinue: () => void;
  onPassword: () => void;
  onOther: () => void;
}

/** The sign-in page on a device where somebody used a passkey last (docs/decisions/0076). */
export const WelcomeBack: React.FC<WelcomeBackProps> = ({ name, busy, notice, onContinue, onPassword, onOther }) => (
  <SignInPage title="Welcome back" intro="Last time on this device you used a passkey.">
    <div className="space-y-3">
      <p className="break-words pb-1 text-[16px] font-semibold">{name}</p>
      {notice && <div className="pb-1"><Notice kind={notice.kind}>{notice.text}</Notice></div>}
      <BigButton primary icon={UserRoundKey} busy={busy} label={busy ? 'Waiting for your passkey' : 'Continue with your passkey'} onClick={onContinue} />
      <BigButton disabled={busy} label="Use your password" onClick={onPassword} />
      <SmallLine text="Not you?" label="Use another account" disabled={busy} onClick={onOther} />
    </div>
  </SignInPage>
);
