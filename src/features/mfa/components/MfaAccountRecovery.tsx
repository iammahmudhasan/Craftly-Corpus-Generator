import React, { useCallback, useEffect, useState } from 'react';
import { LifeBuoy } from 'lucide-react';
import type { AccountRecovery } from '../mfa.types';
import { useAction } from '../verification.controller';
import { finishAccountRecovery, loadAccountRecovery, sendRecoveryMail, startAccountRecovery, stopAccountRecovery } from '../verification.service';
import { MfaButton, MfaError, MfaFrame, MfaSubmit } from './MfaFrame';

interface MfaAccountRecoveryProps {
  /** The verification was reset: the setup screen comes next. */
  onReset: () => void | Promise<void>;
  onOther: () => void;
  onSignOut: () => void;
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });

/** Lost phone, passkeys and recovery codes: emailed code, waiting time, emailed code, new setup. */
export const MfaAccountRecovery: React.FC<MfaAccountRecoveryProps> = ({ onReset, onOther, onSignOut }) => {
  const [state, setState] = useState<AccountRecovery | null>(null);
  const [mailed, setMailed] = useState(false);
  const [code, setCode] = useState('');
  const { busy, error, run } = useAction();
  const load = useCallback(() => run('load', async () => setState(await loadAccountRecovery())), [run]);
  useEffect(() => {
    void load();
  }, [load]);

  const recovery = state?.recovery ?? null;
  const waiting = recovery !== null && !recovery.ready;
  const stop = () => void run('stop', async () => {
    setState(await stopAccountRecovery());
    setMailed(false);
    setCode('');
  });
  const mail = () => void run('mail', async () => {
    await sendRecoveryMail();
    setCode('');
    setMailed(true);
  });
  const submit = () => void run('code', async () => {
    if (recovery) {
      await finishAccountRecovery(code);
      await onReset();
      return;
    }
    setState(await startAccountRecovery(code));
    setMailed(false);
    setCode('');
  });

  const title = waiting ? 'Recovery Started' : recovery ? 'Finish Account Recovery' : 'Account Recovery';
  const intro = !state
    ? 'Checking your account…'
    : waiting
      ? <>You can finish on <span className="text-white">{when(recovery.ready_at)}</span>. Sign in with your password then and open this page again. The wait lets the account&rsquo;s owner stop a recovery they did not start.</>
      : mailed
        ? <>Enter the code we sent to <span className="text-white">{state.email}</span>. Check your spam folder too.</>
        : recovery
          ? <>The wait is over. We send one more code to <span className="text-white">{state.email}</span>, then you set up a new authenticator app.</>
          : <>For when you have lost your phone, your passkeys and your recovery codes. We send a code to <span className="text-white">{state.email}</span>. After a wait of 24 hours, or 72 for admins, you can set up verification again.</>;

  return (
    <MfaFrame title={title} intro={intro} icon={LifeBuoy} onSignOut={onSignOut}>
      {!state && error && <MfaButton primary label="Try again" busy={busy !== null} onClick={() => void load()} />}
      {state && !waiting && !mailed && <MfaButton primary label="Email me a code" busy={busy === 'mail'} disabled={busy !== null} onClick={mail} />}
      {state && !waiting && mailed && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (code.length >= 6) submit();
          }}
        >
          <label htmlFor="mfa-mail-code" className="sr-only">Code from your email</label>
          <input
            id="mfa-mail-code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 10))}
            readOnly={busy !== null}
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="Code from your email"
            className="h-12 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-4 text-center text-[18px] tracking-[0.2em] text-white outline-none transition-shadow placeholder:text-[15px] placeholder:tracking-normal placeholder:text-zinc-500 focus:border-zinc-300 focus:ring-[3px] focus:ring-zinc-700"
          />
          <MfaSubmit disabled={code.length < 6 || busy !== null} busy={busy === 'code'} label={recovery ? 'Reset My Verification' : 'Start Recovery'} />
        </form>
      )}
      <MfaError message={error} />
      <div className="mt-2 space-y-2">
        {mailed && <MfaButton label="Send a new code" busy={busy === 'mail'} disabled={busy !== null} onClick={mail} />}
        {recovery && <MfaButton label="Stop this recovery" busy={busy === 'stop'} disabled={busy !== null} onClick={stop} />}
        <MfaButton label="Use another method" disabled={busy !== null && busy !== 'load'} onClick={onOther} />
      </div>
    </MfaFrame>
  );
};
