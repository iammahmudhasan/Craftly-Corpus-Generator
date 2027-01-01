import React, { useState } from 'react';
import { KeyRound, UserRoundKey } from 'lucide-react';
import { SmallLine } from '../../../components/signIn/SignInPage';
import { useTotpChallenge } from '../mfa.controller';
import { useAction } from '../verification.controller';
import { signInWithPasskey } from '../verification.service';
import { MfaCodeInput } from './MfaCodeInput';
import { MfaAccountRecovery } from './MfaAccountRecovery';
import { MfaButton, MfaError, MfaFrame, MfaSubmit } from './MfaFrame';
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
      <MfaFrame title="Another way" intro="Show that it is you with one of these." onSignOut={onSignOut}>
        <div className="space-y-3">
          <MfaButton icon={UserRoundKey} label="Use a passkey" busy={passkeyBusy} onClick={startPasskey} />
          <MfaButton icon={KeyRound} label="Use a recovery code" disabled={passkeyBusy} onClick={() => go('recovery')} />
          <MfaButton label="Back to the code" disabled={passkeyBusy} onClick={() => go('code')} />
        </div>
        <MfaError message={passkey.error} />
        <div className="mt-4">
          <SmallLine text="None of these work?" label="Recover your account" disabled={passkeyBusy} onClick={() => go('account')} />
        </div>
      </MfaFrame>
    );
  }

  return (
    <MfaFrame title="Enter your code" intro="Open your authenticator app and type the six digits it shows for Craftly." onSignOut={onSignOut}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          c.submit();
        }}
      >
        <MfaCodeInput value={c.code} onChange={c.setCode} busy={c.busy || passkeyBusy} />
        <MfaError message={c.error ?? passkey.error} />
        <MfaSubmit disabled={!c.ready || passkeyBusy} busy={c.busy} label="Verify" />
      </form>
      <div className="mt-3">
        <MfaButton icon={UserRoundKey} label="Use a passkey instead" busy={passkeyBusy} disabled={c.busy} onClick={startPasskey} />
      </div>
      <p className="mt-5 text-[15px] leading-relaxed text-zinc-600">Craftly never asks for this code in chat, by phone or by email.</p>
      <div className="mt-2">
        <SmallLine text="No phone with you?" label="Use another way" disabled={c.busy || passkeyBusy} onClick={() => go('methods')} />
      </div>
    </MfaFrame>
  );
};
