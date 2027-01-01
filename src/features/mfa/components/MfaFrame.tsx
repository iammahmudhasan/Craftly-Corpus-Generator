import React from 'react';
import { BigButton, Notice, SignInPage } from '../../../components/signIn/SignInPage';

interface MfaFrameProps {
  title: string;
  intro: React.ReactNode;
  onSignOut?: () => void;
  children: React.ReactNode;
}

/** Every verification screen: the page of the sign-in, one step further. */
export const MfaFrame: React.FC<MfaFrameProps> = ({ title, intro, onSignOut, children }) => (
  <SignInPage title={title} intro={intro}>
    {children}
    {onSignOut && <MfaLink label="Sign out" quiet onClick={onSignOut} />}
  </SignInPage>
);

/** A way out of this step, as words. */
export const MfaLink: React.FC<{ label: string; quiet?: boolean; disabled?: boolean; onClick: () => void }> = ({ label, quiet = false, disabled = false, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className={`mt-2 block min-h-[44px] cursor-pointer text-[15px] underline decoration-1 underline-offset-4 disabled:opacity-60 ${quiet ? 'text-zinc-600 hover:text-black' : 'font-semibold text-black'}`}
  >
    {label}
  </button>
);

export const MfaError: React.FC<{ message: string | null }> = ({ message }) =>
  message ? <div className="mt-3"><Notice kind="error">{message}</Notice></div> : null;

export const MfaButton = BigButton;

/** The code is sent on its own after the sixth digit; the button shows progress and is a second way to send. */
export const MfaSubmit: React.FC<{ disabled: boolean; busy: boolean; label: string }> = ({ disabled, busy, label }) => (
  <div className="mt-5">
    <BigButton type="submit" primary disabled={disabled} busy={busy} label={busy ? 'Checking' : label} />
  </div>
);

export const MFA_FIELD =
  'h-14 w-full rounded-xl border border-zinc-500/75 bg-white px-4 text-[16px] font-medium text-black outline-none placeholder:font-normal placeholder:text-zinc-500 focus:border-black focus:ring-1 focus:ring-black';
