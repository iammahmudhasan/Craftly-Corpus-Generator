import React, { useEffect, useState } from 'react';
import { KeyRound, UserRoundKey } from 'lucide-react';
import { useAction } from '../verification.controller';
import { addPasskey, createRecoveryCodes } from '../verification.service';
import { MfaButton, MfaError, MfaFrame } from './MfaFrame';
import { RecoveryCodesList } from './RecoveryCodesList';

/** After the app is set up: save the recovery codes, then add a passkey if wanted. */
export const MfaFinish: React.FC<{ email: string | null; onDone: () => void | Promise<void> }> = ({ email, onDone }) => {
  const [codes, setCodes] = useState<string[] | null>(null);
  const [step, setStep] = useState<'codes' | 'passkey'>('codes');
  const { busy, error, setError, run } = useAction();
  const create = () => void run('codes', async () => setCodes(await createRecoveryCodes()));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(create, []);
  const finish = () => void run('done', async () => onDone());

  if (step === 'passkey') {
    return (
      <MfaFrame title="Add a Passkey" intro="Next time, verify with your fingerprint, face or screen lock instead of a code. You can also do this later under Account Profile." icon={UserRoundKey}>
        <div className="space-y-2">
          <MfaButton
            primary
            icon={UserRoundKey}
            label="Add a passkey"
            busy={busy === 'passkey'}
            disabled={busy !== null}
            onClick={() => void run('passkey', async () => {
              await addPasskey();
              await onDone();
            })}
          />
          <MfaButton label="Skip for now" disabled={busy !== null} onClick={finish} />
        </div>
        <MfaError message={error} />
      </MfaFrame>
    );
  }
  return (
    <MfaFrame title="Save Your Recovery Codes" intro="If you lose your phone, one of these codes signs you in. Each works once. They are shown only now." icon={KeyRound}>
      {codes ? (
        <RecoveryCodesList codes={codes} email={email} dark />
      ) : (
        <p className="py-8 text-center text-[13px] text-zinc-500">{busy ? 'Creating your codes…' : 'The codes could not be created.'}</p>
      )}
      <MfaError message={error} />
      <div className="mt-5 space-y-2">
        {codes ? (
          <MfaButton primary label="I have saved my codes" onClick={() => setStep('passkey')} />
        ) : (
          <>
            <MfaButton primary label="Try again" busy={busy !== null} onClick={create} />
            <MfaButton
              label="Do this later"
              disabled={busy !== null}
              onClick={() => {
                setError(null);
                setStep('passkey');
              }}
            />
          </>
        )}
      </div>
    </MfaFrame>
  );
};
