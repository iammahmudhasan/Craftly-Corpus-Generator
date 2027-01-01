import React, { useState } from 'react';
import { UserRoundKey } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { TurnstileWidget, useAuthScreenController } from '../features/auth';
import { usePasskeySignIn } from '../features/mfa';
import { isPendingApprovalError, SIGNUP_CREATED_MESSAGE, SIGNUP_PENDING_MESSAGE } from '../features/signups';
import { MIN_PASSWORD_LENGTH } from '../lib/authHelpers';
import { Field, FieldBox, PasswordMeter } from './signIn/SignInFields';
import { BigButton, Notice, SignInPage, SmallLine } from './signIn/SignInPage';
import { WelcomeBack } from './signIn/WelcomeBack';

/** What a member reads; never what the server calls it. */
function formatAuthError(err: unknown, fallback: string): string {
  const raw = err && typeof err === 'object' && 'message' in err ? String((err as { message?: unknown }).message || '') : '';
  const lower = raw.toLowerCase();
  const says = (...words: string[]) => words.some((word) => lower.includes(word));

  if (isPendingApprovalError(err)) return SIGNUP_PENDING_MESSAGE;
  if (says('invalid login credentials')) return 'The email or the password is not right. Check both and try again.';
  if (says('email rate limit', 'over_email_send_rate_limit')) return 'The email could not be sent right now. Please try again in an hour.';
  if (says('rate limit', '429')) return 'Too many tries. Wait a few minutes, then try again.';
  if (says('captcha')) return 'The security check did not pass. Please try again.';
  if (says('already registered', 'user already exists')) return 'An account with this email already exists. Sign in with it.';
  if (says('should be different from the old password')) return 'This is your old password. Choose another one.';
  // 522 and 544: the server took too long.
  if (says('timed out', '522', '544', 'failed to fetch', 'networkerror', 'load failed')) return 'No answer from the server. Check your connection and try again.';
  return raw || fallback;
}

const WORDS = {
  signin: { title: 'Sign in', intro: 'Welcome to the Craftly workspace.', send: 'Sign in', sending: 'Signing in' },
  signup: { title: 'Join Craftly', intro: 'An admin approves every new account before it opens.', send: 'Create account', sending: 'Creating your account' },
  forgot_password: { title: 'Reset your password', intro: 'We send a link to your email. It works for 30 minutes.', send: 'Send the link', sending: 'Sending the link' },
  update_password: { title: 'Choose a new password', intro: 'It replaces the old one, and signs you out on every device.', send: 'Save the password', sending: 'Saving the password' },
} as const;

/** Signing in, a new account, and a new password: one page, one form (docs/decisions/0075). */
export const AuthScreen: React.FC = () => {
  const auth = useAuth();
  const {
    isConfigured, mode, isSignUp, isForgotPassword, isUpdatePassword, step, setStep,
    email, setEmail, password, setPassword, confirmPassword, setConfirmPassword, fullName, setFullName,
    showPassword, setShowPassword, shared, setShared,
    loading, errorMessage, successMessage, switchMode, handleSubmit, clearNotices, cancelPasswordReset, setCaptchaToken, captchaResetSignal,
  } = useAuthScreenController(auth, formatAuthError);
  const passkey = usePasskeySignIn();
  const [welcome, setWelcome] = useState(passkey.possible && passkey.kept !== null);
  const isSignIn = mode === 'signin';
  const words = WORDS[mode];
  const captcha = <TurnstileWidget onToken={setCaptchaToken} resetSignal={captchaResetSignal} />;

  if (step === 'waiting') {
    return (
      <SignInPage title="Waiting for approval" intro={SIGNUP_CREATED_MESSAGE}>
        <div className="space-y-5">
          <p className="break-words text-[16px] font-semibold">{email.trim()}</p>
          {captcha}
          <SmallLine label="Back to sign in" onClick={() => setStep('form')} />
        </div>
      </SignInPage>
    );
  }

  if (step === 'sent') {
    return (
      <SignInPage title="Check your email" intro="If this address has an account, the link is on its way. Look in the spam folder too.">
        <div className="space-y-3">
          <p className="break-words text-[16px] font-semibold">{email.trim()}</p>
          <SmallLine text="Nothing after a few minutes?" label="Send it again" onClick={() => setStep('form')} />
          <SmallLine label="Back to sign in" onClick={() => switchMode('signin')} />
        </div>
      </SignInPage>
    );
  }

  const passkeyError = isSignIn && passkey.error ? formatAuthError({ message: passkey.error }, passkey.error) : null;
  if (isSignIn && welcome && passkey.kept) {
    const text = passkeyError ?? successMessage ?? auth.signedOutNotice;
    const withPassword = () => {
      setWelcome(false);
      passkey.clear();
    };
    return (
      <WelcomeBack
        name={passkey.kept.name} busy={passkey.busy} notice={text ? { kind: passkeyError ? 'error' : 'info', text } : null}
        onContinue={passkey.signInAsKept} onPassword={withPassword} onOther={passkey.forget}
      />
    );
  }

  const wrong = errorMessage ?? passkeyError;
  const notice = wrong ?? successMessage ?? (isSignIn ? auth.signedOutNotice : null);
  return (
    <SignInPage title={words.title} intro={words.intro}>
      <form onSubmit={(e) => (passkey.clear(), handleSubmit(e))} className="space-y-4">
        {!isConfigured && <Notice kind="error">This copy of the workspace is not connected: VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are missing.</Notice>}
        {notice && <Notice kind={wrong ? 'error' : 'info'}>{notice}</Notice>}
        <FieldBox>
          {isSignUp && <Field id="auth-name" label="Full name" autoComplete="name" required autoFocus value={fullName} onValue={setFullName} />}
          {!isUpdatePassword && (
            <Field
              id="auth-email" label="Email" type="email" autoComplete="username" inputMode="email" autoCapitalize="none" spellCheck={false}
              required autoFocus={!isSignUp} placeholder="yourname@gmail.com" value={email} onValue={setEmail}
            />
          )}
          {!isForgotPassword && (
            <Field
              id="auth-password" label={isUpdatePassword ? 'New password' : 'Password'} type="password"
              autoComplete={isSignIn ? 'current-password' : 'new-password'} autoCapitalize="none" spellCheck={false}
              required autoFocus={isUpdatePassword} value={password} onValue={setPassword} shown={showPassword} onShown={setShowPassword}
            />
          )}
          {isUpdatePassword && (
            <Field
              id="auth-confirm" label="The same password again" type="password" autoComplete="new-password" autoCapitalize="none" spellCheck={false}
              required value={confirmPassword} onValue={setConfirmPassword} shown={showPassword}
            />
          )}
        </FieldBox>
        {(isSignUp || isUpdatePassword) && <PasswordMeter length={password.length} needed={MIN_PASSWORD_LENGTH} />}
        {isSignIn && (
          <div className="flex flex-wrap items-center justify-between gap-x-4">
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[15px] text-black">
              <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} aria-describedby={shared ? 'auth-shared' : undefined} className="h-5 w-5 cursor-pointer accent-ink" />
              Shared computer
            </label>
            <button type="button" onClick={() => switchMode('forgot_password')} className="min-h-[44px] cursor-pointer text-[15px] font-semibold text-black underline decoration-1 underline-offset-4">
              Forgot password?
            </button>
            {shared && <p id="auth-shared" className="w-full pb-1 text-[14px] text-zinc-600">You are signed out when you close this tab.</p>}
          </div>
        )}
        {!isUpdatePassword && captcha}
        <BigButton primary type="submit" busy={loading} disabled={passkey.busy} label={loading ? words.sending : words.send} />
        {isSignIn && passkey.possible && (
          <BigButton
            icon={UserRoundKey} busy={passkey.busy} disabled={loading}
            label={passkey.busy ? 'Waiting for your passkey' : 'Sign in with a passkey'} onClick={() => (clearNotices(), passkey.signIn(shared))}
          />
        )}
      </form>
      <div className="mt-4">
        {isSignIn && <SmallLine text="New to Craftly?" label="Create an account" disabled={loading} onClick={() => switchMode('signup')} />}
        {isSignUp && <SmallLine text="Already a member?" label="Sign in" disabled={loading} onClick={() => switchMode('signin')} />}
        {isForgotPassword && <SmallLine label="Back to sign in" disabled={loading} onClick={() => switchMode('signin')} />}
        {isUpdatePassword && <SmallLine label="Keep the old password" disabled={loading} onClick={() => void cancelPasswordReset().then(() => switchMode('signin'))} />}
      </div>
    </SignInPage>
  );
};
