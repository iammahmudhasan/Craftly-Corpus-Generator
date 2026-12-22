import React, { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { RECOVERY_CODES_FILE } from '../mfa.constants';
import { formatRecoveryCode, isCompleteRecoveryCode } from '../mfa.model';
import { useAction } from '../verification.controller';
import { signInWithRecoveryCode } from '../verification.service';
import { MfaButton, MfaError, MfaFrame, MfaSubmit } from './MfaFrame';
import { MfaSetup } from './MfaSetup';

interface MfaRecoveryLoginProps {
  onVerified: () => void | Promise<void>;
  onOther: () => void;
  onSignOut: () => void;
}

/** Signs in with a recovery code, then offers to set up the app again, because the old phone may be gone. */
export const MfaRecoveryLogin: React.FC<MfaRecoveryLoginProps> = ({ onVerified, onOther, onSignOut }) => {
  const [code, setCode] = useState('');
  const [codesLeft, setCodesLeft] = useState<number | null>(null);
  const [replacing, setReplacing] = useState(false);
  const { busy, error, run } = useAction();

  if (replacing) return <MfaSetup replacing onVerified={onVerified} onCancel={() => setReplacing(false)} />;

  if (codesLeft !== null) {
    return (
      <MfaFrame title="You Are Signed In" intro={`That code is used up. ${codesLeft === 1 ? '1 recovery code is' : `${codesLeft} recovery codes are`} left. If you lost your phone, set up your authenticator app again now.`} icon={KeyRound}>
        <div className="space-y-2">
          <MfaButton primary label="Continue to Craftly" busy={busy !== null} onClick={() => void run('done', async () => onVerified())} />
          <MfaButton label="Set up authenticator app again" onClick={() => setReplacing(true)} />
        </div>
      </MfaFrame>
    );
  }

  return (
    <MfaFrame
      title="Enter a Recovery Code"
      intro={<>Enter an unused recovery code. Check your password manager or the <code className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 font-mono text-[13px] text-white">{RECOVERY_CODES_FILE}</code> file you downloaded. Each code works once.</>}
      icon={KeyRound}
      onSignOut={onSignOut}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (isCompleteRecoveryCode(code)) void run('code', async () => setCodesLeft(await signInWithRecoveryCode(code)));
        }}
      >
        <label htmlFor="mfa-recovery" className="sr-only">Recovery code</label>
        <input
          id="mfa-recovery"
          value={code}
          onChange={(e) => setCode(formatRecoveryCode(e.target.value))}
          readOnly={busy !== null}
          autoFocus
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="e.g. a1b2c3d4-e5f6a7b8"
          className="h-12 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-4 text-[16px] text-white outline-none transition-shadow placeholder:text-zinc-500 focus:border-zinc-300 focus:ring-[3px] focus:ring-zinc-700"
        />
        <MfaError message={error} />
        <MfaSubmit disabled={!isCompleteRecoveryCode(code)} busy={busy !== null} label="Verify Recovery Code" />
      </form>
      <div className="mt-2">
        <MfaButton label="Use another method" disabled={busy !== null} onClick={onOther} />
      </div>
    </MfaFrame>
  );
};
