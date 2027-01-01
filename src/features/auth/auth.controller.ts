import type React from 'react';
import { useState } from 'react';
import {
  checkLeakedPasswordHibp,
  LEAKED_PASSWORD_ERROR_MESSAGE,
  resolveAuthScreenMode,
  validateNewPasswordPair,
  MIN_PASSWORD_LENGTH,
} from '../../lib/authHelpers';
import { isShared, setShared as keepInThisTab } from '../../lib/sharedComputer';
import type { AuthContextType } from './auth.types';
import { isPendingApprovalError, useAccountWatch } from '../signups';
import { useCaptcha } from './captcha.controller';
import { CAPTCHA_REQUIRED_MESSAGE } from './captcha.constants';

type Mode = 'signin' | 'signup' | 'forgot_password';

/** Manages authentication mode switching, validation, HIBP checks, and form submission. */
export function useAuthScreenController(
  /** Handed in: the context is built with this module, so the module cannot ask the context. */
  auth: AuthContextType,
  formatAuthError: (err: unknown, fallback: string) => string
) {
  const { signIn, signUp, requestPasswordReset, completePasswordReset, cancelPasswordReset, isPasswordRecovery, isConfigured } = auth;

  const [requestedMode, setRequestedMode] = useState<Mode>('signin');
  /** After the form: the request for an account waits, or the link to a new password is sent. */
  const [step, setStep] = useState<'form' | 'waiting' | 'sent'>('form');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [shared, setShared] = useState(isShared);

  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const captcha = useCaptcha();

  // An account that cannot sign in yet: says why, and says it here when it is approved.
  const accountWatch = useAccountWatch({
    email, captchaToken: captcha.token, busy: loading, renewCaptcha: captcha.renew,
    onAnswer: (message, good) => {
      setStep('form');
      setErrorMessage(good ? null : message);
      setSuccessMessage(good ? message : null);
    },
  });

  const mode = resolveAuthScreenMode({ isPasswordRecovery, requestedMode });
  const isSignUp = mode === 'signup';
  const isForgotPassword = mode === 'forgot_password';
  const isUpdatePassword = mode === 'update_password';

  const clear = () => {
    setErrorMessage(null);
    setSuccessMessage(null);
  };
  const clearPasswords = () => {
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
  };
  const switchMode = (nextMode: Mode) => {
    accountWatch.stop();
    setRequestedMode(nextMode);
    setStep('form');
    clear();
    clearPasswords();
  };

  /** What is wrong with the form before anything is sent. */
  const refusal = (): string | null => {
    if (isUpdatePassword) return validateNewPasswordPair(password, confirmPassword);
    if (!email.trim()) return 'Please enter your email address.';
    if (isForgotPassword) return null;
    if (!password) return 'Please enter your password.';
    // Existing accounts may still have shorter passwords, so the length rule
    // applies to new passwords only; the server enforces the same minimum.
    return isSignUp && password.length < MIN_PASSWORD_LENGTH ? `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` : null;
  };

  const savePassword = async () => {
    if ((await checkLeakedPasswordHibp(password)).leaked) return setErrorMessage(LEAKED_PASSWORD_ERROR_MESSAGE);
    const { error } = await completePasswordReset(password);
    if (error) return setErrorMessage(formatAuthError(error, 'The password was not saved. Ask for a new link and try again.'));
    setRequestedMode('signin');
    clearPasswords();
    setSuccessMessage('Your new password is saved. Sign in with it.');
  };

  const send = async (captchaToken: string) => {
    if (isForgotPassword) {
      const { error } = await requestPasswordReset(email.trim(), captchaToken);
      if (error) setErrorMessage(formatAuthError(error, 'The link could not be sent. Please try again.'));
      else setStep('sent');
      return;
    }
    if (isSignUp) {
      if ((await checkLeakedPasswordHibp(password)).leaked) return setErrorMessage(LEAKED_PASSWORD_ERROR_MESSAGE);
      const { error } = await signUp(email.trim(), password, fullName.trim(), captchaToken);
      if (error) return setErrorMessage(formatAuthError(error, 'The account was not created. Please try again.'));
      setStep('waiting');
      accountWatch.start(email, 'later');
      setRequestedMode('signin');
      clearPasswords();
      return;
    }
    keepInThisTab(shared);
    const { error } = await signIn(email.trim(), password, captchaToken);
    if (!error) return;
    setErrorMessage(formatAuthError(error, 'Signing in did not work. Please try again.'));
    if (isPendingApprovalError(error)) accountWatch.start(email, 'now');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    accountWatch.stop();
    clear();
    const wrong = refusal();
    if (wrong) return setErrorMessage(wrong);

    setLoading(true);
    try {
      if (isUpdatePassword) return await savePassword();
      const captchaToken = await captcha.ready();
      if (!captchaToken) return setErrorMessage(CAPTCHA_REQUIRED_MESSAGE);
      // Each token works once, also when the try fails.
      await send(captchaToken).finally(captcha.renew);
    } catch (err) {
      setErrorMessage(formatAuthError(err, 'That did not work. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  return {
    isConfigured, mode, isSignUp, isForgotPassword, isUpdatePassword, step, setStep,
    email, setEmail, password, setPassword, confirmPassword, setConfirmPassword, fullName, setFullName,
    showPassword, setShowPassword, shared, setShared,
    loading, errorMessage, successMessage, switchMode, handleSubmit, clearNotices: clear, cancelPasswordReset,
    setCaptchaToken: captcha.receive, captchaResetSignal: captcha.resetSignal,
  };
}
