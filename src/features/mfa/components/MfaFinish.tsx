import React, { useEffect, useState } from 'react';
import { UserRoundKey } from 'lucide-react';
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
      <MfaFrame title="Add a passkey" intro="Next time, your fingerprint, face or screen lock signs you in, without your password or a code. You can also do this later under Account Profile.">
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
    <MfaFrame title="Save your recovery codes" intro="If you lose your phone, one of these codes signs you in. Each works once. They are shown only now.">
      {codes ? (
        <RecoveryCodesList codes={codes} email={email} />
      ) : (
        <p className="py-6 text-[15px] text-zinc-600">{busy ? 'Creating your codes…' : 'The codes could not be created.'}</p>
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
