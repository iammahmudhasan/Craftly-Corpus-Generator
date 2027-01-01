import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { KeyRound, Mail, Smartphone, UserRoundKey } from 'lucide-react';
import { useVerificationMethods } from '../verification.controller';
import { MfaSetup } from './MfaSetup';
import { RecoveryCodesList } from './RecoveryCodesList';

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const BUTTON = 'h-9 shrink-0 cursor-pointer rounded-lg border border-zinc-200 bg-white px-3 text-[12px] font-semibold text-black transition-colors hover:border-black disabled:cursor-default disabled:opacity-40';

const Row: React.FC<{ icon: typeof KeyRound; title: string; text: string; action: React.ReactNode; children?: React.ReactNode }> = ({ icon: Icon, title, text, action, children }) => (
  <div className="p-4">
    <div className="flex items-center gap-3.5">
      <Icon className="h-4 w-4 shrink-0 text-zinc-700" />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-bold text-black">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-zinc-500">{text}</p>
      </div>
      {action}
    </div>
    {children}
  </div>
);

/** Account Profile: passkeys, recovery codes and moving the authenticator app to a new phone. */
export const VerificationMethodsCard: React.FC<{ email: string | null }> = ({ email }) => {
  const v = useVerificationMethods();
  const [replacing, setReplacing] = useState(false);
  const [emailCode, setEmailCode] = useState('');
  const passkeys = v.methods?.passkeys ?? [];
  const locked = v.busy !== null || !v.methods;
  const left = v.methods?.codesLeft;

  return (
    <section aria-label="Sign-in verification" className="mt-6">
      <h2 className="mb-3.5 text-xs font-bold tracking-tight text-black">Sign-in Verification</h2>
      <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200 bg-white">
        <Row
          icon={UserRoundKey}
          title="Passkeys"
          text="Sign in with your fingerprint, face or screen lock, without a password or a code."
          action={<button type="button" className={BUTTON} disabled={locked} onClick={() => void v.addPasskey()}>{v.busy === 'passkey' ? 'Waiting…' : 'Add passkey'}</button>}
        >
          {passkeys.length > 0 && (
            <ul className="mt-3 space-y-2 pl-[30px]">
              {passkeys.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 text-xs">
                  <span className="min-w-0 text-black">
                    {p.name}
                    <span className="block text-zinc-500">Added {day(p.created_at)}{p.last_used_at ? `, last used ${day(p.last_used_at)}` : ''}</span>
                  </span>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => {
                      if (window.confirm(`Remove the passkey "${p.name}"?`)) void v.removePasskey(p.id);
                    }}
                    className="cursor-pointer font-medium text-zinc-500 underline underline-offset-4 hover:text-black disabled:opacity-40"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Row>
        <Row
          icon={KeyRound}
          title="Recovery codes"
          text={left === undefined ? 'For signing in without your phone.' : left === 0 ? 'You have none. Create them now, in case you lose your phone.' : `${left} unused. New codes replace the old ones.`}
          action={
            <button
              type="button"
              className={BUTTON}
              disabled={locked}
              onClick={() => {
                if (!left || window.confirm('Create new codes? Your old codes stop working.')) void v.createCodes();
              }}
            >
              {v.busy === 'codes' ? 'Creating…' : left ? 'New codes' : 'Create codes'}
            </button>
          }
        >
          {v.codes && (
            <div className="mt-3">
              <RecoveryCodesList codes={v.codes} email={email} />
              <button type="button" onClick={v.closeCodes} className="mt-3 cursor-pointer text-xs font-medium text-black underline underline-offset-4">I have saved my codes</button>
            </div>
          )}
        </Row>
        <Row
          icon={Smartphone}
          title="Authenticator app"
          text="New phone? Set it up again; the old one stops working."
          action={<button type="button" className={BUTTON} disabled={v.busy !== null} onClick={() => setReplacing(true)}>Replace</button>}
        />
        <Row
          icon={Mail}
          title="Email"
          text={v.methods?.emailVerified ? 'Verified. Password resets and account recovery go here.' : 'Not verified. Password resets and account recovery go to this address, so make sure it is yours.'}
          action={
            v.methods && !v.methods.emailVerified ? (
              <button type="button" className={BUTTON} disabled={locked} onClick={() => void v.sendEmailCode()}>
                {v.busy === 'email' && !v.emailSent ? 'Sending…' : v.emailSent ? 'Send again' : 'Verify'}
              </button>
            ) : null
          }
        >
          {v.emailSent && (
            <form
              className="mt-3 flex gap-2 pl-[30px]"
              onSubmit={(e) => {
                e.preventDefault();
                if (emailCode.length >= 6) void v.verifyEmailCode(emailCode);
              }}
            >
              <input
                value={emailCode}
                onChange={(e) => setEmailCode(e.target.value.replace(/\D/g, '').slice(0, 10))}
                inputMode="numeric"
                autoComplete="one-time-code"
                aria-label="Code from your email"
                placeholder="Code from your email"
                className="h-9 min-w-0 flex-1 rounded-lg border border-zinc-200 px-3 text-[13px] text-black outline-none focus:border-black"
              />
              <button type="submit" className={BUTTON} disabled={locked || emailCode.length < 6}>Confirm</button>
            </form>
          )}
        </Row>
      </div>
      {v.error && (
        <p role="alert" className="mt-2 text-xs text-red-600">
          {v.error}{' '}
          {!v.methods && <button type="button" onClick={() => void v.load()} className="cursor-pointer font-medium underline">Try again</button>}
        </p>
      )}
      {replacing && createPortal(
        <div className="fixed inset-0 z-[100] overflow-y-auto bg-white">
          <MfaSetup replacing onVerified={() => setReplacing(false)} onCancel={() => setReplacing(false)} />
        </div>,
        document.body
      )}
    </section>
  );
};
