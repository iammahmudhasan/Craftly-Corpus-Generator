import type React from 'react';
import { useState } from 'react';
import {
  checkLeakedPasswordHibp,
  LEAKED_PASSWORD_ERROR_MESSAGE,
  resolveAuthScreenMode,
  validateNewPasswordPair,
  MIN_PASSWORD_LENGTH,
} from '../../lib/authHelpers';
import type { AuthContextType } from './auth.types';
import { isPendingApprovalError, SIGNUP_CREATED_MESSAGE, useAccountWatch } from '../signups';
import { CAPTCHA_REQUIRED_MESSAGE } from './captcha.constants';

/** Manages authentication mode switching, validation, HIBP checks, and form submission. */
export function useAuthScreenController(
  /** Handed in: the context is built with this module, so the module cannot ask the context. */
  auth: AuthContextType,
  formatAuthError: (err: unknown, fallback: string) => string
) {
  const {
    signIn,
    signUp,
    requestPasswordReset,
    completePasswordReset,
    cancelPasswordReset,
    isPasswordRecovery,
    isConfigured,
  } = auth;

  const [requestedMode, setRequestedMode] = useState<'signin' | 'signup' | 'forgot_password'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  // Turnstile token for sign-in, sign-up and reset requests; each token works once.
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaResetSignal, setCaptchaResetSignal] = useState(0);
  const renewCaptcha = () => setCaptchaResetSignal((n) => n + 1);

  // An account that cannot sign in yet: says why, and says it here when it is approved.
  const accountWatch = useAccountWatch({
    email, captchaToken, busy: loading, renewCaptcha,
    onAnswer: (message, good) => {
      setErrorMessage(good ? null : message);
      setSuccessMessage(good ? message : null);
    },
  });

  const mode = resolveAuthScreenMode({ isPasswordRecovery, requestedMode });
  const isSignUp = mode === 'signup';
  const isForgotPassword = mode === 'forgot_password';
  const isUpdatePassword = mode === 'update_password';

  const switchMode = (nextMode: 'signin' | 'signup' | 'forgot_password') => {
    accountWatch.stop();
    setRequestedMode(nextMode);
    setErrorMessage(null);
    setSuccessMessage(null);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    accountWatch.stop();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (isUpdatePassword) {
      const validationErr = validateNewPasswordPair(password, confirmPassword);
      if (validationErr) {
        setErrorMessage(validationErr);
        return;
      }

      setLoading(true);
      try {
        const breachCheck = await checkLeakedPasswordHibp(password);
        if (breachCheck.leaked) {
          setErrorMessage(LEAKED_PASSWORD_ERROR_MESSAGE);
          return;
        }
        const { error } = await completePasswordReset(password);
        if (error) {
          setErrorMessage(formatAuthError(error, 'Failed to update password. Please request a new reset link.'));
        } else {
          setRequestedMode('signin');
          setPassword('');
          setConfirmPassword('');
          setShowPassword(false);
          setSuccessMessage('Password updated successfully! Please sign in with your new password.');
        }
      } catch (err) {
        setErrorMessage(formatAuthError(err, 'Failed to update password.'));
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!captchaToken) {
      setErrorMessage(CAPTCHA_REQUIRED_MESSAGE);
      return;
    }

    if (isForgotPassword) {
      if (!email.trim()) {
        setErrorMessage('Please enter your email address.');
        return;
      }

      setLoading(true);
      try {
        const { error } = await requestPasswordReset(email.trim(), captchaToken);
        if (error) {
          setErrorMessage(formatAuthError(error, 'Could not send password reset email.'));
        } else {
          setSuccessMessage(
            `Password reset link sent to ${email.trim()}. Check your inbox and open the link to set a new password.`
          );
        }
      } catch (err) {
        setErrorMessage(formatAuthError(err, 'Failed to send password reset email.'));
      } finally {
        renewCaptcha();
        setLoading(false);
      }
      return;
    }

    if (!email || !password) {
      setErrorMessage('Please enter both your email and password.');
      return;
    }

    // Existing accounts may still have shorter passwords, so the length rule
    // applies to new passwords only; the server enforces the same minimum.
    if (isSignUp && password.length < MIN_PASSWORD_LENGTH) {
      setErrorMessage(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }

    setLoading(true);

    try {
      if (isSignUp) {
        const breachCheck = await checkLeakedPasswordHibp(password);
        if (breachCheck.leaked) {
          setErrorMessage(LEAKED_PASSWORD_ERROR_MESSAGE);
          return;
        }
        const { error } = await signUp(email.trim(), password, fullName.trim(), captchaToken);
        if (error) {
          setErrorMessage(formatAuthError(error, 'Failed to create account.'));
        } else {
          setSuccessMessage(SIGNUP_CREATED_MESSAGE);
          accountWatch.start(email, 'later');
          setRequestedMode('signin');
        }
      } else {
        const { error } = await signIn(email.trim(), password, captchaToken);
        if (error) {
          setErrorMessage(formatAuthError(error, 'Invalid email or password.'));
          if (isPendingApprovalError(error)) accountWatch.start(email, 'now');
        }
      }
    } catch (err) {
      setErrorMessage(formatAuthError(err, 'Authentication failed.'));
    } finally {
      renewCaptcha();
      setLoading(false);
    }
  };

  return {
    isConfigured,
    mode,
    isSignUp,
    isForgotPassword,
    isUpdatePassword,
    email,
    setEmail,
    password,
    setPassword,
    confirmPassword,
    setConfirmPassword,
    fullName,
    setFullName,
    showPassword,
    setShowPassword,
    loading,
    errorMessage,
    setErrorMessage,
    successMessage,
    setSuccessMessage,
    setRequestedMode,
    switchMode,
    handleSubmit,
    cancelPasswordReset,
    setCaptchaToken,
    captchaResetSignal,
  };
}
