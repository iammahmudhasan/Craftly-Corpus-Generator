import React, { useState } from 'react';
import { KeyRound, Shield, UserRoundKey } from 'lucide-react';
import { useTotpChallenge } from '../mfa.controller';
import { useAction } from '../verification.controller';
import { signInWithPasskey } from '../verification.service';
import { MfaCodeInput } from './MfaCodeInput';
import { MfaAccountRecovery } from './MfaAccountRecovery';
import { MfaButton, MfaError, MfaFrame, MfaOr, MfaSubmit } from './MfaFrame';
import { MfaRecoveryLogin } from './MfaRecoveryLogin';

interface MfaChallengeProps {
  factorId: string | null;
  onVerified: () => void | Promise<void>;
  onSignOut: () => void;
}

/** Second sign-in step: the authenticator code, a passkey or a recovery code. */
export const MfaChallenge: React.FC<MfaChallengeProps> = ({ factorId, onVerified, onSignOut }) => {
  const [screen, setScreen] = useState<'code' | 'methods' | 'recovery' | 'account'>('code');
  const c = useTotpChallenge(factorId, onVerified);
  const passkey = useAction();
  const go = (next: typeof screen) => {
    c.setError(null);
    passkey.setError(null);
    setScreen(next);
  };
  const passkeyBusy = passkey.busy !== null;
  const startPasskey = () => {
    c.setError(null);
    void passkey.run('passkey', async () => {
      await signInWithPasskey();
      await onVerified();
    });
  };

  if (screen === 'recovery') return <MfaRecoveryLogin onVerified={onVerified} onOther={() => go('methods')} onSignOut={onSignOut} />;

  if (screen === 'account') return <MfaAccountRecovery onReset={onVerified} onOther={() => go('methods')} onSignOut={onSignOut} />;

  if (screen === 'methods') {
    return (
      <MfaFrame title="Verify Your Identity" intro="Choose another verification method." icon={Shield} onSignOut={onSignOut}>
        <div className="space-y-2">
          <MfaButton icon={UserRoundKey} label="Use a passkey" busy={passkeyBusy} onClick={startPasskey} />
          <MfaButton icon={KeyRound} label="Use a recovery code" disabled={passkeyBusy} onClick={() => go('recovery')} />
          <MfaButton label="Back to Verification" disabled={passkeyBusy} onClick={() => go('code')} />
        </div>
        <MfaError message={passkey.error} />
        <p className="mt-7 text-center text-[13px] text-zinc-500">
          Can&rsquo;t use any of these methods?{' '}
          <button type="button" disabled={passkeyBusy} onClick={() => go('account')} className="cursor-pointer font-medium text-white underline underline-offset-4">
            Start account recovery
          </button>
        </p>
      </MfaFrame>
    );
  }

  return (
    <MfaFrame title="Verify Your Identity" intro="Enter the 6-digit code from your authenticator app. It changes every 30 seconds." onSignOut={onSignOut}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          c.submit();
        }}
      >
        <MfaCodeInput value={c.code} onChange={c.setCode} busy={c.busy || passkeyBusy} />
        <MfaError message={c.error ?? passkey.error} />
        <MfaSubmit disabled={!c.ready || passkeyBusy} busy={c.busy} label="Verify Code" />
      </form>
      <MfaOr />
      <div className="space-y-2">
        <MfaButton icon={UserRoundKey} label="Use Passkey" busy={passkeyBusy} disabled={c.busy} onClick={startPasskey} />
        <MfaButton label="Use another method" disabled={c.busy || passkeyBusy} onClick={() => go('methods')} />
      </div>
    </MfaFrame>
  );
};
