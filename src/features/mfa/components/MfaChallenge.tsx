import React from 'react';
import { useTotpChallenge } from '../mfa.controller';
import { MfaCodeInput } from './MfaCodeInput';
import { MfaError, MfaFrame, MfaSubmit } from './MfaFrame';

interface MfaChallengeProps {
  factorId: string | null;
  onVerified: () => void | Promise<void>;
  onSignOut: () => void;
}

/** Second sign-in step: the current code from the authenticator app. */
export const MfaChallenge: React.FC<MfaChallengeProps> = ({ factorId, onVerified, onSignOut }) => {
  const c = useTotpChallenge(factorId, onVerified);
  return (
    <MfaFrame title="Verify Your Identity" intro="Enter the 6-digit code for Craftly from your authenticator app. It changes every 30 seconds." onSignOut={onSignOut}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          c.submit();
        }}
      >
        <MfaCodeInput value={c.code} onChange={c.setCode} busy={c.busy} />
        <MfaError message={c.error} />
        <MfaSubmit disabled={!c.ready} busy={c.busy} label="Verify Code" />
      </form>
    </MfaFrame>
  );
};
