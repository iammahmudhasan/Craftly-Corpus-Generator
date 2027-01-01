import React from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, Loader2, Lock, Mail, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { TurnstileWidget, useAuthScreenController } from '../features/auth';
import { isPendingApprovalError, SIGNUP_PENDING_MESSAGE } from '../features/signups';

function formatAuthError(err: unknown, fallback: string): string {
  const raw =
    err instanceof Error
      ? err.message
      : err && typeof err === 'object' && 'message' in err
        ? String((err as { message?: unknown }).message || '')
        : '';
  const lower = raw.toLowerCase();

  if (isPendingApprovalError(err)) return SIGNUP_PENDING_MESSAGE;

  if (lower.includes('rate limit') || lower.includes('over_email_send_rate_limit') || lower.includes('429')) {
    return 'The email could not be sent right now. Please try again in an hour.';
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
  } = useAuthScreenController(useAuth(), formatAuthError);

  return (
    <div className="w-full flex justify-center bg-white">
      <div className="w-full max-w-sm">
        {/* Branding: ONLY "Craftly" in Pacifico font */}
        <div className="text-center mb-4">
          <h1 className="text-4xl sm:text-5xl font-normal text-black font-pacifico select-none">
            Craftly
          </h1>
        </div>

        {/* Warning if Supabase is unconfigured */}
        {!isConfigured && (
          <div className="mb-6 p-4 rounded-lg bg-paper border border-zinc-300 text-zinc-800 text-xs leading-relaxed">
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
                ? 'Join Craftly'
                : 'Sign In to Workspace'}
            </h2>
            <p className="text-xs text-zinc-600 mt-1">
              {isUpdatePassword
                ? 'Enter and confirm a new password for your account.'
                : isForgotPassword
                ? "Enter your email address and we'll send you a password reset link."
                : isSignUp
                ? 'Create your account to join the workspace.'
                : 'Enter your email and password to continue.'}
            </p>
          </div>

          {/* Feedback messages */}
          {errorMessage && (
            <div role="alert" className="mb-4 p-3 rounded-lg bg-zinc-100 border border-zinc-300 text-black text-xs flex items-center space-x-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 text-black" />
              <span className="leading-snug">{errorMessage}</span>
            </div>
          )}

          {successMessage && (
            <div role="status" className="mb-4 p-3 rounded-lg bg-paper border border-zinc-300 text-black text-xs flex items-center space-x-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-black" />
              <span className="leading-snug">{successMessage}</span>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            {isSignUp && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-medium text-zinc-800 mb-1.5">
                  Full Name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-500 absolute left-3 top-3 pointer-events-none" />
                  <input
                    id="auth-name"
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Alex Rivera"
                    className="w-full bg-paper border border-zinc-300 focus:border-black focus:ring-1 focus:ring-black rounded-lg pl-9 pr-3 py-2.5 text-xs text-black placeholder-zinc-400 transition-colors"
                  />
                </div>
              </div>
            )}

            {!isUpdatePassword && (
              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium text-zinc-800 mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-zinc-500 absolute left-3 top-3 pointer-events-none" />
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="username"
                    inputMode="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    required
                    autoFocus={!isSignUp}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="yourname@gmail.com"
                    className="w-full bg-paper border border-zinc-300 focus:border-black focus:ring-1 focus:ring-black rounded-lg pl-9 pr-3 py-2.5 text-xs text-black placeholder-zinc-400 transition-colors"
                  />
                </div>
              </div>
            )}

            {!isForgotPassword && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="auth-password" className="block text-xs font-medium text-zinc-800">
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
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={isSignUp || isUpdatePassword ? 'new-password' : 'current-password'}
                    autoCapitalize="none"
                    spellCheck={false}
                    required
                    autoFocus={isUpdatePassword}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full bg-paper border border-zinc-300 focus:border-black focus:ring-1 focus:ring-black rounded-lg pl-9 pr-10 py-2.5 text-xs text-black placeholder-zinc-400 transition-colors"
                  />
                  {/* Password Show / Hide Toggle Button */}
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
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
                <label htmlFor="auth-confirm" className="block text-xs font-medium text-zinc-800 mb-1.5">
                  Confirm New Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-500 absolute left-3 top-3 pointer-events-none" />
                  <input
                    id="auth-confirm"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    autoCapitalize="none"
                    spellCheck={false}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full bg-paper border border-zinc-300 focus:border-black focus:ring-1 focus:ring-black rounded-lg pl-9 pr-10 py-2.5 text-xs text-black placeholder-zinc-400 transition-colors"
                  />
                </div>
              </div>
            )}

            {!isUpdatePassword && <TurnstileWidget onToken={setCaptchaToken} resetSignal={captchaResetSignal} />}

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
