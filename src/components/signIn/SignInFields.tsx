import React, { useState } from 'react';

/** Fields that belong together, in one box. */
export const FieldBox: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="divide-y divide-zinc-500/75 rounded-xl border border-zinc-500/75 bg-white">{children}</div>
);

type FieldProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'className'> & {
  id: string;
  label: string;
  value: string;
  onValue: (value: string) => void;
};

/** A row of the box: the label stays above what is typed. A password has Show, and says when Caps Lock is on. */
export const Field: React.FC<FieldProps & { shown?: boolean; onShown?: (shown: boolean) => void }> = ({ id, label, value, onValue, type = 'text', shown, onShown, ...rest }) => {
  const [caps, setCaps] = useState(false);
  const secret = type === 'password';
  const look = (e: React.KeyboardEvent) => secret && setCaps(e.getModifierState?.('CapsLock') ?? false);
  return (
    <div className="relative first:rounded-t-[11px] last:rounded-b-[11px] focus-within:z-10 focus-within:shadow-[0_0_0_2px_var(--color-black)]">
      <label htmlFor={id} className="pointer-events-none absolute left-4 top-[11px] text-[13px] font-semibold leading-[18px] text-zinc-600">{label}</label>
      <input
        {...rest}
        id={id}
        type={secret && shown ? 'text' : type}
        value={value}
        onChange={(e) => onValue(e.target.value)}
        onKeyDown={look}
        onKeyUp={look}
        onBlur={() => setCaps(false)}
        aria-describedby={caps ? `${id}-caps` : undefined}
        className={`block h-[66px] w-full rounded-[inherit] bg-transparent pb-1 pl-4 pt-[26px] text-[16px] font-medium text-black outline-none placeholder:text-zinc-500 ${onShown ? 'pr-20' : 'pr-4'}`}
      />
      {onShown && (
        <button type="button" aria-label={shown ? 'Hide password' : 'Show password'} onClick={() => onShown(!shown)} className="absolute right-1.5 top-[11px] h-11 min-w-[60px] cursor-pointer rounded-lg text-[14px] font-semibold text-black">
          {shown ? 'Hide' : 'Show'}
        </button>
      )}
      {caps && <p id={`${id}-caps`} role="status" className="px-4 pb-2.5 text-[13px] font-semibold text-amber-800">Caps Lock is on</p>}
    </div>
  );
};

/** How long a new password is. Length is what counts; whether it was ever leaked is checked on sending. */
export const PasswordMeter: React.FC<{ length: number; needed: number }> = ({ length, needed }) => {
  const left = needed - length;
  return (
    <div className="space-y-2">
      <div className="h-1.5 overflow-hidden rounded-full bg-zinc-200" aria-hidden="true">
        <div className={`h-full rounded-full transition-[width] ${left > 0 ? 'bg-zinc-500' : 'bg-ink'}`} style={{ width: `${Math.min(100, (length / needed) * 100)}%` }} />
      </div>
      <p className="text-[14px] text-zinc-600">
        {length === 0 ? `Use ${needed} characters or more. A short sentence is easy to remember.` : left > 0 ? `${left} more ${left === 1 ? 'character' : 'characters'}.` : 'Long enough.'}
      </p>
    </div>
  );
};
