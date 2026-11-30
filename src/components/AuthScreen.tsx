import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import type { UserRole } from '../types/database';
import { Lock, Mail, User, Shield, ArrowRight, AlertCircle, CheckCircle2, Loader2, Eye, EyeOff } from 'lucide-react';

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

  return raw || fallback;
}

export const AuthScreen: React.FC = () => {
  const { signIn, signUp, isConfigured } = useAuth();
  
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [selectedRole, setSelectedRole] = useState<UserRole>('contributor');
  const [showPassword, setShowPassword] = useState(false);
  
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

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
        const { error, user } = await signUp(email.trim(), password, fullName.trim(), selectedRole);
        if (error) {
          setErrorMessage(formatAuthError(error, 'Failed to create account.'));
        } else {
          setSuccessMessage(
            user?.confirmed_at
              ? 'Account created successfully! You are now signed in.'
              : 'Account created! If email confirmation is required, please check your inbox, or sign in.'
          );
          setIsSignUp(false);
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
    <div className="min-h-[calc(100vh-5rem)] flex justify-center px-4 py-6 sm:px-6 bg-white">
      <div className="w-full max-w-sm my-auto">
        {/* Branding: ONLY "Craftly" in Pacifico font */}
        <div className="text-center mb-5">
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
          <div className="grid grid-cols-2 p-1 bg-zinc-100 rounded-lg border border-zinc-200 mb-6">
            <button
              type="button"
              onClick={() => {
                setIsSignUp(false);
                setErrorMessage(null);
                setSuccessMessage(null);
              }}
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
              onClick={() => {
                setIsSignUp(true);
                setErrorMessage(null);
                setSuccessMessage(null);
              }}
              className={`py-1.5 text-xs font-semibold rounded-md transition-all ${
                isSignUp
                  ? 'bg-black text-white shadow-sm'
                  : 'text-zinc-600 hover:text-black'
              }`}
            >
              Create Account
            </button>
          </div>

          <div className="mb-5 pb-3 border-b border-zinc-200">
            <h2 className="text-sm font-bold text-black tracking-tight">
              {isSignUp
                ? selectedRole === 'admin'
                  ? 'Create Admin Account'
                  : 'Create Contributor Account'
                : 'Sign In to Workspace'}
            </h2>
            <p className="text-xs text-zinc-600 mt-1">
              {isSignUp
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

            <div>
              <label className="block text-xs font-medium text-zinc-800 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-500 absolute left-3 top-3 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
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

            {/* Account Role Selector (Create Account tab only) */}
            {isSignUp && (
              <div>
                <label className="block text-xs font-medium text-zinc-800 mb-1.5">
                  Account Role
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSelectedRole('contributor')}
                    className={`p-3 rounded-lg text-left flex flex-col space-y-1 transition-all ${
                      selectedRole === 'contributor'
                        ? 'border-2 border-black bg-zinc-50'
                        : 'border border-zinc-200 bg-white hover:border-zinc-300'
                    }`}
                  >
                    <div className="flex items-center space-x-1.5 font-bold text-xs text-black">
                      <User className="w-3.5 h-3.5 text-black shrink-0" />
                      <span>Contributor</span>
                    </div>
                    <span className="text-[10px] text-zinc-600 leading-tight">
                      Uploads corpus.zip &amp; views own datasets
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedRole('admin')}
                    className={`p-3 rounded-lg text-left flex flex-col space-y-1 transition-all ${
                      selectedRole === 'admin'
                        ? 'border-2 border-black bg-zinc-50'
                        : 'border border-zinc-200 bg-white hover:border-zinc-300'
                    }`}
                  >
                    <div className="flex items-center space-x-1.5 font-bold text-xs text-black">
                      <Shield className="w-3.5 h-3.5 text-black shrink-0" />
                      <span>Admin</span>
                    </div>
                    <span className="text-[10px] text-zinc-600 leading-tight">
                      Full access across all contributor uploads
                    </span>
                  </button>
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
                  <span>{isSignUp ? 'Creating Account...' : 'Verifying Credentials...'}</span>
                </>
              ) : (
                <>
                  <span>{isSignUp ? 'Create Account' : 'Sign In'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </form>
        </div>

        {/* Footer info */}
        <div className="mt-6 text-center">
          <p className="text-[11px] text-zinc-500 font-mono">
            Encrypted session via Supabase Auth & RLS
          </p>
        </div>
      </div>
    </div>
  );
};
