import React from 'react';
import { CircleAlert, CircleCheck, Loader2, Lock, type LucideIcon } from 'lucide-react';

/** The look of every screen before the workspace opens: signing in, a new account, the code (docs/decisions/0075). */
export const SignInPage: React.FC<{ title: React.ReactNode; intro?: React.ReactNode; children: React.ReactNode }> = ({ title, intro, children }) => (
  <div className="flex min-h-dvh w-full flex-col items-center justify-between gap-10 bg-white px-6 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] pt-[calc(env(safe-area-inset-top)+1.75rem)] text-black sm:pt-10">
    <main className="w-full max-w-[400px] sm:my-auto">
      <p className="select-none font-pacifico text-[40px] leading-[1.35] sm:text-[44px]">Craftly</p>
      <h1 className="mt-6 text-[28px] leading-[1.15] tracking-[-0.025em] [text-wrap:balance] sm:mt-7 sm:text-[32px]">{title}</h1>
      {intro && <div className="mt-2.5 text-[16px] leading-relaxed text-zinc-600 [text-wrap:pretty]">{intro}</div>}
      <div className="mt-5">{children}</div>
    </main>
    {/* The real address, so that somebody on a copy of this page can see it. */}
    <p className="flex items-center gap-2 text-[14px] text-zinc-600"><Lock className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />{window.location.host}</p>
  </div>
);

export const Notice: React.FC<{ kind: 'error' | 'info'; children: React.ReactNode }> = ({ kind, children }) => {
  const Icon = kind === 'error' ? CircleAlert : CircleCheck;
  return (
    <p role={kind === 'error' ? 'alert' : 'status'} className={`flex items-start gap-2.5 text-[15px] font-semibold leading-snug ${kind === 'error' ? 'text-red-700' : 'text-black'}`}>
      <Icon className="mt-px h-[18px] w-[18px] shrink-0" strokeWidth={2} aria-hidden="true" />
      <span className="min-w-0">{children}</span>
    </p>
  );
};

interface BigButtonProps {
  label: string;
  onClick?: () => void;
  icon?: LucideIcon;
  busy?: boolean;
  disabled?: boolean;
  /** The one thing to do here; the others are outlined. */
  primary?: boolean;
  type?: 'button' | 'submit';
}

export const BigButton: React.FC<BigButtonProps> = ({ label, onClick, icon: Icon, busy = false, disabled = false, primary = false, type = 'button' }) => (
  <button
    type={type}
    onClick={onClick}
    disabled={disabled || busy}
    aria-busy={busy}
    className={`flex min-h-[52px] w-full cursor-pointer items-center justify-center gap-2.5 rounded-xl border px-5 py-3 text-[16px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black disabled:cursor-default ${
      primary ? 'border-ink bg-ink text-white hover:bg-zinc-800 disabled:opacity-60' : 'border-zinc-500/75 bg-white text-black hover:border-black disabled:opacity-60'
    }`}
  >
    {busy ? <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" /> : Icon ? <Icon className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" /> : null}
    {label}
  </button>
);

/** A question and the words to press: "New to Craftly? Create an account". */
export const SmallLine: React.FC<{ text?: string; label: string; icon?: LucideIcon; disabled?: boolean; onClick: () => void }> = ({ text, label, icon: Icon, disabled = false, onClick }) => (
  <p className="flex flex-wrap items-center gap-x-2 text-[15px] text-zinc-600">
    {text && <span>{text}</span>}
    <button type="button" onClick={onClick} disabled={disabled} className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 font-semibold text-black underline decoration-1 underline-offset-4 disabled:opacity-60">
      {Icon && <Icon className="h-4 w-4" strokeWidth={2} aria-hidden="true" />}
      {label}
    </button>
  </p>
);
