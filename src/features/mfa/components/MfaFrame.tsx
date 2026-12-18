import React from 'react';

interface MfaFrameProps {
  title: string;
  intro: React.ReactNode;
  onSignOut: () => void;
  children: React.ReactNode;
}

/** Centered card shared by the code prompt and the setup screen. */
export const MfaFrame: React.FC<MfaFrameProps> = ({ title, intro, onSignOut, children }) => (
  <div className="min-h-dvh bg-white flex items-center justify-center px-4 py-10">
    <div className="w-full max-w-[400px]">
      <h1 className="text-[20px] font-semibold text-black">{title}</h1>
      <div className="mt-1.5 text-[13px] leading-relaxed text-zinc-500">{intro}</div>
      <div className="mt-6">{children}</div>
      <button type="button" onClick={onSignOut} className="mt-6 text-[12px] font-medium text-zinc-500 hover:text-black transition-colors cursor-pointer">
        Sign out
      </button>
    </div>
  </div>
);

export const MfaError: React.FC<{ message: string | null }> = ({ message }) =>
  message ? <p role="alert" className="mt-3 text-[12px] text-red-600">{message}</p> : null;

export const MfaSubmit: React.FC<{ disabled: boolean; busy: boolean; label: string }> = ({ disabled, busy, label }) => (
  <button
    type="submit"
    disabled={disabled || busy}
    className="mt-3 h-11 w-full rounded-lg bg-black text-[13px] font-semibold text-white hover:bg-zinc-800 transition-colors disabled:opacity-40 cursor-pointer"
  >
    {busy ? 'Checking…' : label}
  </button>
);
