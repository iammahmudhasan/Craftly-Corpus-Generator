import React, { useEffect, useRef, useState } from 'react';
import { TOTP_CODE_LENGTH } from '../mfa.model';

interface MfaCodeInputProps {
  value: string;
  onChange: (v: string) => void;
  /** Checking the code: the field keeps focus (and the phone its keyboard) but takes no input. */
  busy?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
}

/**
 * Six boxes drawn over one real field, so paste, autofill from the authenticator, the number pad
 * and screen readers work as they do for any text field.
 */
export const MfaCodeInput: React.FC<MfaCodeInputProps> = ({ value, onChange, busy = false, disabled = false, autoFocus = true }) => {
  const ref = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  // A refused code is cleared; the cursor goes back to the first box.
  useEffect(() => {
    if (autoFocus && !busy && !disabled && value === '') ref.current?.focus();
  }, [autoFocus, busy, disabled, value]);

  return (
    <div className="relative">
      <label htmlFor="mfa-code" className="sr-only">Six-digit code</label>
      <div className="flex gap-2" aria-hidden="true">
        {Array.from({ length: TOTP_CODE_LENGTH }, (_, i) => {
          const active = focused && !busy && !disabled && i === Math.min(value.length, TOTP_CODE_LENGTH - 1);
          return (
            <span
              key={i}
              className={`flex h-[60px] min-w-0 flex-1 items-center justify-center rounded-xl border bg-white text-[24px] font-semibold tabular-nums text-black ${i === TOTP_CODE_LENGTH / 2 ? 'ml-3' : ''} ${active ? 'border-black ring-1 ring-black' : value[i] ? 'border-black' : 'border-zinc-500/75'} ${disabled ? 'opacity-50' : ''}`}
            >
              {value[i] ?? (active ? <span className="h-5 w-px animate-pulse bg-black" /> : null)}
            </span>
          );
        })}
      </div>
      <input
        ref={ref}
        id="mfa-code"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onSelect={(e) => {
          const el = e.currentTarget;
          if (el.selectionStart === el.selectionEnd && el.selectionEnd !== el.value.length) el.setSelectionRange(el.value.length, el.value.length);
        }}
        inputMode="numeric"
        autoComplete="one-time-code"
        readOnly={busy}
        disabled={disabled}
        className="absolute inset-0 h-full w-full cursor-text bg-transparent text-[16px] text-transparent caret-transparent outline-none selection:bg-transparent"
      />
    </div>
  );
};
