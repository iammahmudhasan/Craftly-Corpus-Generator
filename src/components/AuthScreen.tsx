import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Lock, Mail, User, ArrowRight, AlertCircle, CheckCircle2, Loader2, Eye, EyeOff } from 'lucide-react';

export const AuthScreen: React.FC = () => {
  const { signIn, signUp, isConfigured } = useAuth();
  
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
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
        const { error, user } = await signUp(email.trim(), password, fullName.trim());
        if (error) {
          setErrorMessage(error.message || 'Failed to create account.');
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
          setErrorMessage(error.message || 'Invalid email or password.');
        }
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-5rem)] flex items-center justify-center p-4 sm:p-6 lg:p-8">
      <div className="w-full max-w-sm">
        {/* Branding: ONLY "Craftly" in Pacifico font */}
        <div className="text-center mb-7">
          <h1 className="text-4xl sm:text-5xl font-normal text-white font-pacifico tracking-wide select-none">
            Craftly
          </h1>
        </div>

        {/* Warning if Supabase is unconfigured */}
        {!isConfigured && (
          <div className="mb-6 p-4 rounded-lg bg-[#121212] border border-zinc-700 text-zinc-300 text-xs leading-relaxed">
            <div className="flex items-start space-x-2.5">
              <AlertCircle className="w-4 h-4 text-white shrink-0 mt-0.5" />
              <div>
                <strong className="font-semibold block text-white mb-1">
                  Supabase Config Required
                </strong>
                Please set <code className="bg-zinc-900 px-1.5 py-0.5 rounded text-white font-mono">VITE_SUPABASE_URL</code> and <code className="bg-zinc-900 px-1.5 py-0.5 rounded text-white font-mono">VITE_SUPABASE_ANON_KEY</code> in <code className="text-zinc-200">.env</code>.
              </div>
            </div>
          </div>
        )}

        {/* Auth Card */}
        <div className="bg-[#0a0a0a] border border-[#262626] rounded-xl p-6 sm:p-7 shadow-2xl">
          {/* Tab Selector: Sign In vs Create Account */}
          <div className="grid grid-cols-2 p-1 bg-[#121212] rounded-lg border border-[#262626] mb-6">
            <button
              type="button"
              onClick={() => {
                setIsSignUp(false);
                setErrorMessage(null);
                setSuccessMessage(null);
              }}
              className={`py-1.5 text-xs font-semibold rounded-md transition-all ${
                !isSignUp
                  ? 'bg-white text-black shadow-sm font-bold'
                  : 'text-zinc-400 hover:text-white'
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
                  ? 'bg-white text-black shadow-sm font-bold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Create Account
            </button>
          </div>

          <div className="mb-5 pb-3 border-b border-[#262626]">
            <h2 className="text-sm font-bold text-white tracking-tight">
              {isSignUp ? 'Create Contributor Account' : 'Sign In to Workspace'}
            </h2>
            <p className="text-xs text-zinc-400 mt-1">
              {isSignUp
                ? 'Register your account to begin uploading corpus archives.'
                : 'Enter your credentials to access the corpus upload pipeline.'}
            </p>
          </div>

          {/* Feedback messages */}
          {errorMessage && (
            <div className="mb-4 p-3 rounded-lg bg-[#18181b] border border-zinc-700 text-zinc-200 text-xs flex items-center space-x-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 text-white" />
              <span className="leading-snug">{errorMessage}</span>
            </div>
          )}

          {successMessage && (
            <div className="mb-4 p-3 rounded-lg bg-[#121212] border border-zinc-600 text-zinc-200 text-xs flex items-center space-x-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-white" />
              <span className="leading-snug">{successMessage}</span>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            {isSignUp && (
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Full Name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-500 absolute left-3 top-3 pointer-events-none" />
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Alex Rivera"
                    className="w-full bg-[#121212] border border-[#262626] focus:border-white focus:ring-1 focus:ring-white rounded-lg pl-9 pr-3 py-2.5 text-xs text-white placeholder-zinc-500 transition-colors"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">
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
                  className="w-full bg-[#121212] border border-[#262626] focus:border-white focus:ring-1 focus:ring-white rounded-lg pl-9 pr-3 py-2.5 text-xs text-white placeholder-zinc-500 transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">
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
                  className="w-full bg-[#121212] border border-[#262626] focus:border-white focus:ring-1 focus:ring-white rounded-lg pl-9 pr-10 py-2.5 text-xs text-white placeholder-zinc-500 transition-colors"
                />
                {/* Password Show / Hide Toggle Button */}
                <button
                  type="button"
                  aria-label="Toggle password visibility"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-2.5 top-2.5 p-1 text-zinc-500 hover:text-white transition-colors rounded focus:outline-none focus:ring-1 focus:ring-white"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 py-2.5 px-4 rounded-lg font-semibold text-xs bg-white text-black hover:bg-zinc-200 shadow-md flex items-center justify-center space-x-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-black" />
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
