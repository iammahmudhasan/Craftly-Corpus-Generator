import React from 'react';
import { useTotpSetup } from '../mfa.controller';
import { MfaCodeInput } from './MfaCodeInput';
import { MfaManualKey } from './MfaManualKey';
import { MfaButton, MfaError, MfaFrame, MfaLink, MfaSubmit } from './MfaFrame';

interface MfaSetupProps {
  onVerified: () => void | Promise<void>;
  onSignOut?: () => void;
  /** Moving to a new phone instead of the first setup. */
  replacing?: boolean;
  onCancel?: () => void;
}

/** Every member adds an authenticator app once; after that a new sign-in asks only for its code. */
export const MfaSetup: React.FC<MfaSetupProps> = ({ onVerified, onSignOut, replacing = false, onCancel }) => {
  const s = useTotpSetup(onVerified);
  return (
    <MfaFrame
      title={replacing ? 'Move to a new phone' : 'Set up your code'}
      intro={
        replacing
          ? 'Add Craftly to the authenticator app on your new phone. Codes from the old one stop working once you verify.'
          : 'A code from your phone protects every Craftly account. Install Google Authenticator, then add Craftly to it. You do this only once.'
      }
      onSignOut={onSignOut}
    >
      <ol className="space-y-7 text-[16px]">
        <li>
          <p className="font-semibold">1. Add Craftly to the app</p>
          {s.enrollment && (
            <a
              href={s.enrollment.uri}
              className="mt-3 flex min-h-[52px] w-full items-center justify-center rounded-xl bg-ink px-5 text-[16px] font-semibold text-white transition-colors hover:bg-zinc-800 sm:hidden"
            >
              Open in authenticator app
            </a>
          )}
          <p className="mt-2 text-[15px] text-zinc-600">
            <span className="sm:hidden">On another device? Scan this with the app instead.</span>
            <span className="hidden sm:inline">In the app, tap + and scan this code.</span>
          </p>
          <div className="theme-fixed mt-3 flex h-[196px] w-[196px] items-center justify-center rounded-xl border border-zinc-200 bg-white">
            {s.enrollment ? (
              <img src={s.enrollment.qrCode} alt="QR code for your authenticator app" className="h-[176px] w-[176px]" />
            ) : (
              <span className="text-[14px] text-zinc-500">{s.starting ? 'Loading…' : 'Not available'}</span>
            )}
          </div>
          {s.enrollment && <MfaManualKey secret={s.enrollment.secret} />}
          {!s.enrollment && !s.starting && (
            <>
              <MfaError message={s.error} />
              <MfaLink label="Try again" onClick={() => void s.restart()} />
            </>
          )}
        </li>
        <li>
          <p className="font-semibold">2. Enter the 6-digit code it shows</p>
          <form
            className="mt-3"
            onSubmit={(e) => {
              e.preventDefault();
              s.submit();
            }}
          >
            {/* No autofocus: on a phone the keyboard would cover step 1. */}
            <MfaCodeInput value={s.code} onChange={s.setCode} busy={s.busy} disabled={!s.enrollment} autoFocus={false} />
            {s.enrollment && <MfaError message={s.error} />}
            <MfaSubmit disabled={!s.ready || !s.enrollment} busy={s.busy} label="Verify" />
          </form>
        </li>
      </ol>
      {onCancel && (
        <div className="mt-2">
          <MfaButton label="Cancel" disabled={s.busy} onClick={onCancel} />
        </div>
      )}
    </MfaFrame>
  );
};
