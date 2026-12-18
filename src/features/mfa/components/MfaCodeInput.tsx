import React from 'react';
import { TOTP_CODE_LENGTH } from '../mfa.model';

interface MfaCodeInputProps {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}

/** One field for the six-digit code; phones get the number pad and autofill from the app. */
export const MfaCodeInput: React.FC<MfaCodeInputProps> = ({ value, onChange, disabled }) => (
  <>
    <label htmlFor="mfa-code" className="sr-only">Six-digit code</label>
    <input
      id="mfa-code"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      inputMode="numeric"
      autoComplete="one-time-code"
      autoFocus
      maxLength={TOTP_CODE_LENGTH + 2}
      placeholder="000000"
      disabled={disabled}
      className="h-12 w-full rounded-lg border border-zinc-200 bg-white text-center font-mono text-[22px] tracking-[0.4em] text-black placeholder:text-zinc-300 focus:border-black focus:outline-none disabled:bg-zinc-50"
    />
  </>
);
