import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  checkLeakedPasswordHibp,
  LEAKED_PASSWORD_ERROR_MESSAGE,
  resolveAuthScreenMode,
  validateNewPasswordPair,
} from '../lib/authHelpers';
import { Lock, Mail, User, ArrowLeft, ArrowRight, AlertCircle, CheckCircle2, Loader2, Eye, EyeOff } from 'lucide-react';

function formatAuthError(err: unknown, fallback: string): string {
  const raw =
    err instanceof Error
      ? err.message
      : err && typeof err === 'object' && 'message' in err
      ? String((err as { message?: unknown }).message || '')
      : '';
  const lower = raw.toLowerCase();

  if (lower.includes('rate limit') || lower.includes('over_email_send_rate_limit') || lower.includes('429')) {
    return "Supabase email rate limit exceeded (built-in mailer allows ~2–4 emails/hr). Disable 'Confirm email' in Supabase Dashboard (Authentication → Providers → Email) or add the user in Authentication → Users.";
  }

  if (lower.includes('already registered') || lower.includes('user already exists')) {
    return 'An account with this email already exists. Please switch to Sign In.';
  }

  if (
    lower.includes('timed out') ||
    lower.includes('522') ||
    lower.includes('544') ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror')
  ) {
    return 'Authentication server timed out or is unreachable (HTTP 522/544). If the Supabase database was under heavy load or paused, restart the project in Supabase Dashboard and retry.';
  }

  return raw || fallback;
}

export const AuthScreen: React.FC = () => {
  const {
    signIn,
    signUp,
    requestPasswordReset,
    completePasswordReset,
    cancelPasswordReset,
    isPasswordRecovery,
    isConfigured,
  } = useAuth();

  const [requestedMode, setRequestedMode] = useState<'signin' | 'signup' | 'forgot_password'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const mode = resolveAuthScreenMode({ isPasswordRecovery, requestedMode });
  const isSignUp = mode === 'signup';
  const isForgotPassword = mode === 'forgot_password';
  const isUpdatePassword = mode === 'update_password';

  const switchMode = (nextMode: 'signin' | 'signup' | 'forgot_password') => {
    setRequestedMode(nextMode);
    setErrorMessage(null);
    setSuccessMessage(null);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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

    if (isForgotPassword) {
      if (!email.trim()) {
        setErrorMessage('Please enter your email address.');
        return;
      }

      setLoading(true);
      try {
        const { error } = await requestPasswordReset(email.trim());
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
        setLoading(false);
      }
      return;
    }

    if (!email || !password) {
      setErrorMessage('Please enter both your email and password.');
      return;
    }

    if (password.length < 6) {
      setErrorMessage('Password must be at least 6 characters.');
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
        const { error, user } = await signUp(email.trim(), password, fullName.trim());
        if (error) {
          setErrorMessage(formatAuthError(error, 'Failed to create account.'));
        } else {
          setSuccessMessage(
            user?.confirmed_at
              ? 'Account created successfully! You are now signed in.'
              : 'Account created! If email confirmation is required, please check your inbox, or sign in.'
          );
          setRequestedMode('signin');
        }
      } else {
        const { error } = await signIn(email.trim(), password);
        if (error) {
          setErrorMessage(formatAuthError(error, 'Invalid email or password.'));
        }
      }
    } catch (err) {
      setErrorMessage(formatAuthError(err, 'Authentication failed.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full flex justify-center bg-white">
      <div className="w-full max-w-sm">
        {/* Branding: ONLY "Craftly" in Pacifico font */}
        <div className="text-center mb-4">
          <h1 className="text-4xl sm:text-5xl font-normal text-black font-pacifico tracking-wide select-none">
            Craftly
          </h1>
        </div>

        {/* Warning if Supabase is unconfigured */}
        {!isConfigured && (
          <div className="mb-6 p-4 rounded-lg bg-[#FAFAFA] border border-zinc-300 text-zinc-800 text-xs leading-relaxed">
            <div className="flex items-start space-x-2.5">
              <AlertCircle className="w-4 h-4 text-black shrink-0 mt-0.5" />
              <div>
                <strong className="font-semibold block text-black mb-1">
                  Supabase Config Required
                </strong>
                Please set <code className="bg-zinc-200 px-1.5 py-0.5 rounded text-black font-mono">VITE_SUPABASE_URL</code> and <code className="bg-zinc-200 px-1.5 py-0.5 rounded text-black font-mono">VITE_SUPABASE_ANON_KEY</code> in <code className="text-black font-mono">.env</code>.
              </div>
            </div>
          </div>
        )}

        {/* Auth Card */}
        <div className="bg-white border border-zinc-200 rounded-xl p-6 sm:p-7 shadow-sm">
          {/* Tab Selector: Sign In vs Create Account */}
          {!isForgotPassword && !isUpdatePassword && (
            <div className="grid grid-cols-2 p-1 bg-zinc-100 rounded-lg border border-zinc-200 mb-6">
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className={`py-1.5 text-xs font-semibold rounded-md transition-all ${
                  !isSignUp
                    ? 'bg-black text-white shadow-sm'
                    : 'text-zinc-600 hover:text-black'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => switchMode('signup')}
                className={`py-1.5 text-xs font-semibold rounded-md transition-all ${
                  isSignUp
                    ? 'bg-black text-white shadow-sm'
                    : 'text-zinc-600 hover:text-black'
                }`}
              >
                Create Account
              </button>
            </div>
          )}

          <div className="mb-5 pb-3 border-b border-zinc-200">
            <h2 className="text-sm font-bold text-black tracking-tight">
              {isUpdatePassword
                ? 'Set New Password'
                : isForgotPassword
                ? 'Reset Your Password'
                : isSignUp
                ? 'Create Contributor Account'
                : 'Sign In to Workspace'}
            </h2>
            <p className="text-xs text-zinc-600 mt-1">
              {isUpdatePassword
                ? 'Enter and confirm a new password for your account.'
                : isForgotPassword
                ? "Enter your email address and we'll send you a password reset link."
                : isSignUp
                ? 'Register your account to begin uploading corpus archives.'
                : 'Enter your credentials to access the corpus upload pipeline.'}
            </p>
          </div>

          {/* Feedback messages */}
          {errorMessage && (
            <div className="mb-4 p-3 rounded-lg bg-zinc-100 border border-zinc-300 text-black text-xs flex items-center space-x-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 text-black" />
              <span className="leading-snug">{errorMessage}</span>
            </div>
          )}

          {successMessage && (
            <div className="mb-4 p-3 rounded-lg bg-[#FAFAFA] border border-zinc-300 text-black text-xs flex items-center space-x-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-black" />
              <span className="leading-snug">{successMessage}</span>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            {isSignUp && (
              <div>
                <label className="block text-xs font-medium text-zinc-800 mb-1.5">
                  Full Name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-500 absolute left-3 top-3 pointer-events-none" />
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Alex Rivera"
                    className="w-full bg-[#FAFAFA] border border-zinc-300 focus:border-black focus:ring-1 focus:ring-black rounded-lg pl-9 pr-3 py-2.5 text-xs text-black placeholder-zinc-400 transition-colors"
                  />
                </div>
              </div>
            )}

            {!isUpdatePassword && (
              <div>
                <label className="block text-xs font-medium text-zinc-800 mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-zinc-500 absolute left-3 top-3 pointer-events-none" />
                  <input
                    type="email"
                    required
                    autoFocus={!isSignUp}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@craftly.internal"
                    className="w-full bg-[#FAFAFA] border border-zinc-300 focus:border-black focus:ring-1 focus:ring-black rounded-lg pl-9 pr-3 py-2.5 text-xs text-black placeholder-zinc-400 transition-colors"
                  />
                </div>
              </div>
            )}

            {!isForgotPassword && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-medium text-zinc-800">
                    {isUpdatePassword ? 'New Password' : 'Password'}
                  </label>
                  {mode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => {
                        setRequestedMode('forgot_password');
                        setErrorMessage(null);
                        setSuccessMessage(null);
                        setPassword('');
                      }}
                      className="text-[11px] font-medium text-zinc-600 hover:text-black underline underline-offset-2 transition-colors"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-500 absolute left-3 top-3 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoFocus={isUpdatePassword}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full bg-[#FAFAFA] border border-zinc-300 focus:border-black focus:ring-1 focus:ring-black rounded-lg pl-9 pr-10 py-2.5 text-xs text-black placeholder-zinc-400 transition-colors"
                  />
                  {/* Password Show / Hide Toggle Button */}
                  <button
                    type="button"
                    aria-label="Toggle password visibility"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2.5 top-2.5 p-1 text-zinc-500 hover:text-black transition-colors rounded focus:outline-none focus:ring-1 focus:ring-black"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            )}

            {isUpdatePassword && (
              <div>
                <label className="block text-xs font-medium text-zinc-800 mb-1.5">
                  Confirm New Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-500 absolute left-3 top-3 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full bg-[#FAFAFA] border border-zinc-300 focus:border-black focus:ring-1 focus:ring-black rounded-lg pl-9 pr-10 py-2.5 text-xs text-black placeholder-zinc-400 transition-colors"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 py-2.5 px-4 rounded-lg font-semibold text-xs bg-black text-white hover:bg-zinc-800 shadow-sm flex items-center justify-center space-x-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                  <span>
                    {isUpdatePassword
                      ? 'Updating Password...'
                      : isForgotPassword
                      ? 'Sending Reset Link...'
                      : isSignUp
                      ? 'Creating Account...'
                      : 'Verifying Credentials...'}
                  </span>
                </>
              ) : (
                <>
                  <span>
                    {isUpdatePassword
                      ? 'Save New Password'
                      : isForgotPassword
                      ? 'Send Reset Link'
                      : isSignUp
                      ? 'Create Account'
                      : 'Sign In'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </>
              )}
            </button>

            {(isForgotPassword || isUpdatePassword) && (
              <button
                type="button"
                disabled={loading}
                onClick={async () => {
                  if (isUpdatePassword) {
                    await cancelPasswordReset();
                  }
                  switchMode('signin');
                }}
                className="w-full py-2 px-4 rounded-lg font-medium text-xs text-zinc-700 hover:text-black hover:bg-zinc-100 border border-zinc-200 flex items-center justify-center space-x-1.5 transition-colors disabled:opacity-50"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Sign In</span>
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
};
