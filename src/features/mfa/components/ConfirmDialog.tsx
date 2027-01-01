import React, { useEffect, useState } from 'react';
import { UserRoundKey } from 'lucide-react';
import { ModalBox } from '../../../components/ModalBox';
import { useHoldReload } from '../../appUpdate';
import { useTotpChallenge } from '../mfa.controller';
import { currentToken, ownFactorId } from '../mfa.service';
import { useAction } from '../verification.controller';
import { signInWithPasskey } from '../verification.service';
import { MfaCodeInput } from './MfaCodeInput';
import { MfaButton, MfaError, MfaLink, MfaSubmit } from './MfaFrame';

/** The second step once more, before an action that is hard to take back. `onDone` gets the new token, or null. */
export const ConfirmDialog: React.FC<{ onDone: (token: string | null) => void }> = ({ onDone }) => {
  const [factorId, setFactorId] = useState<string | null>(null);
  const passkey = useAction();
  const { setError } = passkey;
  const confirmed = async () => onDone(await currentToken());
  const c = useTotpChallenge(factorId, confirmed);
  const passkeyBusy = passkey.busy !== null;
  const busy = c.busy || passkeyBusy;
  useHoldReload(true);
  useEffect(() => {
    let on = true;
    ownFactorId().then(
      (id) => on && setFactorId(id),
      () => on && setError('No connection to the server. Check your internet and try again.')
    );
    return () => {
      on = false;
    };
  }, [setError]);

  return (
    <div className="fixed inset-0 z-[110] flex items-end justify-center bg-shade/50 sm:items-center sm:p-6">
      <ModalBox onEscape={() => !busy && onDone(null)} aria-labelledby="confirm-title" aria-describedby="confirm-text" className="max-h-dvh w-full max-w-[420px] overflow-y-auto rounded-t-2xl bg-white p-6 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] text-black sm:rounded-2xl">
        <h2 id="confirm-title" className="text-[20px]">Confirm that it is you</h2>
        <p id="confirm-text" className="mb-5 mt-2 text-[15px] leading-relaxed text-zinc-600">Before this step, Craftly asks for the code from your authenticator app once more. It then counts for 15 minutes.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            c.submit();
          }}
        >
          <MfaCodeInput value={c.code} onChange={c.setCode} busy={busy} disabled={!factorId} />
          <MfaError message={c.error ?? passkey.error} />
          <MfaSubmit disabled={!c.ready || passkeyBusy} busy={c.busy} label="Confirm" />
        </form>
        <div className="mt-3">
          <MfaButton
            icon={UserRoundKey}
            label="Use a passkey instead"
            busy={passkeyBusy}
            disabled={c.busy}
            onClick={() => {
              c.setError(null);
              void passkey.run('passkey', async () => {
                await signInWithPasskey();
                await confirmed();
              });
            }}
          />
        </div>
        <MfaLink label="Cancel" quiet disabled={busy} onClick={() => onDone(null)} />
      </ModalBox>
    </div>
  );
};
