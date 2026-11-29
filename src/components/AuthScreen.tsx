import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Lock, Mail, ArrowRight, AlertCircle, Loader2 } from 'lucide-react';

export const AuthScreen: React.FC = () => {
  const { signIn, isConfigured } = useAuth();
  
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [logoError, setLogoError] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!email || !password) {
      setErrorMessage('Please enter both your email and password.');
      return;
    }

    setLoading(true);

    try {
      const { error } = await signIn(email.trim(), password);
      if (error) {
        setErrorMessage(error.message || 'Invalid email or password.');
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
        {/* Craftly Logo & Branding */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center mb-3">
            {!logoError ? (
              <img
                src="/craftly-logo.png"
                alt="Craftly"
                onError={() => setLogoError(true)}
                className="w-16 h-16 rounded-xl object-contain bg-black border border-zinc-800 shadow-2xl p-1"
              />
            ) : (
              <div className="w-16 h-16 rounded-xl bg-black border border-zinc-800 flex items-center justify-center text-white font-pacifico text-3xl shadow-2xl">
                C
              </div>
            )}
          </div>
          <h1 className="text-4xl font-normal text-white font-pacifico tracking-wide">
            Craftly
          </h1>
          <p className="mt-1 text-xs text-zinc-400 font-mono tracking-wider uppercase">
            Corpus Generator
          </p>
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

        {/* Sign In Card */}
        <div className="bg-[#0a0a0a] border border-[#262626] rounded-xl p-6 sm:p-7 shadow-2xl">
          <div className="mb-6 pb-4 border-b border-[#262626]">
            <h2 className="text-base font-bold text-white tracking-tight">
              Sign In to Workspace
            </h2>
            <p className="text-xs text-zinc-400 mt-1">
              Enter your credentials to access the corpus upload pipeline.
            </p>
          </div>

          {/* Feedback messages */}
          {errorMessage && (
            <div className="mb-5 p-3 rounded-lg bg-[#18181b] border border-zinc-700 text-zinc-200 text-xs flex items-center space-x-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 text-white" />
              <span className="leading-snug">{errorMessage}</span>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-zinc-500 absolute left-3 top-3" />
                <input
                  type="email"
                  required
                  autoFocus
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@craftly.internal"
                  className="w-full bg-[#121212] border border-[#262626] focus:border-white focus:ring-1 focus:ring-white rounded-lg pl-9 pr-3.5 py-2.5 text-xs text-white placeholder-zinc-500 transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-500 absolute left-3 top-3" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full bg-[#121212] border border-[#262626] focus:border-white focus:ring-1 focus:ring-white rounded-lg pl-9 pr-3.5 py-2.5 text-xs text-white placeholder-zinc-500 transition-colors"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 py-2.5 px-4 rounded-lg font-semibold text-xs bg-white text-black hover:bg-zinc-200 shadow-md flex items-center justify-center space-x-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-black" />
                  <span>Verifying Credentials...</span>
                </>
              ) : (
                <>
                  <span>Sign In</span>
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
