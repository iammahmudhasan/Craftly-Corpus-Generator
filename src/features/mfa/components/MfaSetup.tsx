import React from 'react';
import { groupSecret } from '../mfa.model';
import { useTotpSetup } from '../mfa.controller';
import { MfaCodeInput } from './MfaCodeInput';
import { MfaError, MfaFrame, MfaSubmit } from './MfaFrame';

interface MfaSetupProps {
  onVerified: () => void | Promise<void>;
  onSignOut: () => void;
}

/** Admins add an authenticator app once; after that every sign-in asks for its code. */
export const MfaSetup: React.FC<MfaSetupProps> = ({ onVerified, onSignOut }) => {
  const s = useTotpSetup(onVerified);
  return (
    <MfaFrame
      title="Set up two-step sign-in"
      intro="Admin accounts can open and change the whole corpus, so they need a second step at sign-in. Use any authenticator app, such as Google Authenticator, Microsoft Authenticator or 1Password."
      onSignOut={onSignOut}
    >
      <ol className="space-y-5 text-[13px] text-black">
        <li>
          <p className="font-medium">1. Scan this code with the app</p>
          <div className="mt-3 flex h-[184px] w-[184px] items-center justify-center rounded-xl border border-zinc-200 bg-white">
            {s.enrollment ? (
              <img src={s.enrollment.qrCode} alt="QR code for your authenticator app" className="h-[168px] w-[168px]" />
            ) : (
              <span className="text-[12px] text-zinc-400">{s.starting ? 'Loading…' : 'Not available'}</span>
            )}
          </div>
          {s.enrollment && (
            <p className="mt-2 text-[12px] text-zinc-500">
              Can't scan? Enter this key in the app:
              <code className="mt-1 block select-all font-mono text-[13px] tracking-wide text-zinc-800">{groupSecret(s.enrollment.secret)}</code>
            </p>
          )}
          {!s.enrollment && !s.starting && (
            <button type="button" onClick={() => void s.restart()} className="mt-2 text-[12px] font-medium underline cursor-pointer">
              Try again
            </button>
          )}
        </li>
        <li>
          <p className="font-medium">2. Enter the 6-digit code it shows</p>
          <form
            className="mt-3"
            onSubmit={(e) => {
              e.preventDefault();
              void s.submit();
            }}
          >
            <MfaCodeInput value={s.code} onChange={s.setCode} disabled={s.busy || !s.enrollment} />
            <MfaError message={s.error} />
            <MfaSubmit disabled={!s.ready || !s.enrollment} busy={s.busy} label="Turn on two-step sign-in" />
          </form>
        </li>
      </ol>
    </MfaFrame>
  );
};
