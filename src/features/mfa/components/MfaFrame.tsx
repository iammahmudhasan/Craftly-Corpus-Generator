import React from 'react';
import { Loader2, Smartphone } from 'lucide-react';

interface MfaFrameProps {
  title: string;
  intro: React.ReactNode;
  onSignOut: () => void;
  children: React.ReactNode;
}

const RINGS = ['inset-0 border-zinc-800', 'inset-[15%] border-zinc-700', 'inset-[30%] border-zinc-700 bg-zinc-900'];

/** Full-screen dark page shared by the code prompt, the setup screen and the retry screen. */
export const MfaFrame: React.FC<MfaFrameProps> = ({ title, intro, onSignOut, children }) => (
  <div className="flex min-h-dvh flex-col bg-black px-6 pb-10 pt-6 text-white">
    <img src="/craftly-logo.png" alt="Craftly" className="h-14 w-14 object-contain" />
    <main className="mx-auto flex w-full max-w-[400px] flex-1 flex-col pt-6 sm:justify-center sm:pt-0">
      <div className="relative mx-auto h-[176px] w-[176px]" aria-hidden="true">
        {RINGS.map((ring) => (
          <span key={ring} className={`absolute rounded-full border [mask-image:linear-gradient(to_bottom,black_45%,transparent_95%)] last-of-type:[mask-image:none] ${ring}`} />
        ))}
        <Smartphone className="absolute inset-0 m-auto h-7 w-7 text-white" strokeWidth={1.75} />
      </div>
      <h1 className="mt-6 text-center text-[22px] font-semibold tracking-tight">{title}</h1>
      <div className="mt-2 text-center text-[14px] leading-relaxed text-zinc-400">{intro}</div>
      <div className="mt-7">{children}</div>
      <div className="mt-6 flex items-center gap-3 text-[13px] text-zinc-500" aria-hidden="true">
        <span className="h-px flex-1 bg-zinc-800" />or<span className="h-px flex-1 bg-zinc-800" />
      </div>
      <button
        type="button"
        onClick={onSignOut}
        className="mt-6 h-12 w-full cursor-pointer rounded-lg border border-zinc-800 bg-zinc-950 text-[14px] font-medium text-white transition-colors hover:bg-zinc-900"
      >
        Sign out
      </button>
    </main>
  </div>
);

export const MfaError: React.FC<{ message: string | null }> = ({ message }) =>
  message ? <p role="alert" className="mt-3 text-center text-[13px] text-red-400">{message}</p> : null;

/** The code is sent on its own after the sixth digit; the button shows progress and is a second way to send. */
export const MfaSubmit: React.FC<{ disabled: boolean; busy: boolean; label: string }> = ({ disabled, busy, label }) => (
  <button
    type="submit"
    disabled={disabled || busy}
    aria-busy={busy}
    className="mt-5 flex h-12 w-full cursor-pointer items-center justify-center gap-2.5 rounded-lg bg-zinc-100 text-[14px] font-medium text-black transition-colors hover:bg-white disabled:cursor-default disabled:bg-zinc-900 disabled:text-zinc-500"
  >
    {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
    {busy ? 'Verifying…' : label}
  </button>
);
