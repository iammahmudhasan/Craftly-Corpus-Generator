import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { 
  Sparkles, 
  Lock, 
  Mail, 
  User, 
  Shield, 
  ArrowRight, 
  AlertCircle, 
  CheckCircle2
} from 'lucide-react';

interface AuthScreenProps {
  onOpenSchemaModal?: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onOpenSchemaModal }) => {
  const { signIn, signUp, isConfigured } = useAuth();
  
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [selectedRole, setSelectedRole] = useState<'contributor' | 'admin'>('contributor');
  
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!email || !password) {
      setErrorMessage('Please fill in both email and password.');
      return;
    }

    if (password.length < 6) {
      setErrorMessage('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);

    try {
      if (isSignUp) {
        const name = fullName.trim() || email.split('@')[0];
        const { error } = await signUp(email, password, name, selectedRole);
        if (error) {
          setErrorMessage(error.message);
        } else {
          setSuccessMessage('Account created successfully! Check your email or sign in directly.');
          setIsSignUp(false);
        }
      } else {
        const { error } = await signIn(email, password);
        if (error) {
          setErrorMessage(error.message);
        }
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  // Quick preset helper
  const fillPreset = (role: 'contributor' | 'admin') => {
    if (role === 'admin') {
      setEmail('admin@craftly.internal');
      setPassword('AdminPass123!');
      setFullName('Chief Admin');
      setSelectedRole('admin');
    } else {
      setEmail('contributor@craftly.internal');
      setPassword('ContributorPass123!');
      setFullName('Alex Rivera');
      setSelectedRole('contributor');
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center p-4 sm:p-6 lg:p-8">
      <div className="w-full max-w-md">
        {/* App Logo & Header */}
        <div className="text-center mb-8">
          <div className="inline-flex h-14 w-14 rounded-2xl bg-gradient-to-tr from-emerald-500 to-teal-500 items-center justify-center shadow-xl shadow-emerald-500/20 border border-emerald-400/40 mb-4">
            <Sparkles className="w-8 h-8 text-zinc-950 font-black" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            Craftly Corpus Generator
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            Secure, RLS-enforced ingestion for team corpus archives
          </p>
        </div>

        {/* Warning if Supabase is not configured */}
        {!isConfigured && (
          <div className="mb-6 p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs leading-relaxed">
            <div className="flex items-start space-x-2">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <strong className="font-semibold block text-amber-200 mb-1">
                  Supabase Credentials Required
                </strong>
                Please specify <code className="bg-zinc-900 px-1.5 py-0.5 rounded text-amber-300 font-mono">VITE_SUPABASE_URL</code> and <code className="bg-zinc-900 px-1.5 py-0.5 rounded text-amber-300 font-mono">VITE_SUPABASE_ANON_KEY</code> in your <code className="bg-zinc-900 px-1 py-0.5 rounded text-zinc-200">.env</code> file.
                {onOpenSchemaModal && (
                  <button
                    type="button"
                    onClick={onOpenSchemaModal}
                    className="mt-2 inline-flex items-center space-x-1 text-emerald-400 hover:text-emerald-300 font-semibold underline"
                  >
                    <span>View SQL Schema & Setup Guide</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Auth Card */}
        <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-6 sm:p-8 shadow-2xl backdrop-blur-xl">
          {/* Tabs */}
          <div className="grid grid-cols-2 p-1 bg-zinc-950/70 rounded-xl border border-zinc-800 mb-6">
            <button
              type="button"
              onClick={() => {
                setIsSignUp(false);
                setErrorMessage(null);
              }}
              className={`py-2 text-xs font-semibold rounded-lg transition-all ${
                !isSignUp
                  ? 'bg-emerald-500 text-zinc-950 shadow-md font-bold'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setIsSignUp(true);
                setErrorMessage(null);
              }}
              className={`py-2 text-xs font-semibold rounded-lg transition-all ${
                isSignUp
                  ? 'bg-emerald-500 text-zinc-950 shadow-md font-bold'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Create Account
            </button>
          </div>

          {/* Feedback messages */}
          {errorMessage && (
            <div className="mb-5 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{errorMessage}</span>
            </div>
          )}

          {successMessage && (
            <div className="mb-5 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center space-x-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
              <span>{successMessage}</span>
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
                  <User className="w-4 h-4 text-zinc-500 absolute left-3 top-3" />
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Maya Chen"
                    className="w-full bg-zinc-950 border border-zinc-800 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 rounded-xl pl-9 pr-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-600 transition-colors"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-zinc-500 absolute left-3 top-3" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="contributor@craftly.internal"
                  className="w-full bg-zinc-950 border border-zinc-800 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 rounded-xl pl-9 pr-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-600 transition-colors"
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
                  className="w-full bg-zinc-950 border border-zinc-800 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 rounded-xl pl-9 pr-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-600 transition-colors"
                />
              </div>
            </div>

            {/* Role picker for signup */}
            {isSignUp && (
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Initial Role
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedRole('contributor')}
                    className={`p-3 rounded-xl border text-left flex flex-col space-y-1 transition-all ${
                      selectedRole === 'contributor'
                        ? 'border-indigo-500/60 bg-indigo-500/10 text-indigo-200'
                        : 'border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center space-x-1.5 font-bold text-xs text-white">
                      <User className="w-3.5 h-3.5 text-indigo-400" />
                      <span>Contributor</span>
                    </div>
                    <span className="text-[10px] text-zinc-400 leading-tight">
                      Uploads corpus.zip archives & views own datasets
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedRole('admin')}
                    className={`p-3 rounded-xl border text-left flex flex-col space-y-1 transition-all ${
                      selectedRole === 'admin'
                        ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-200'
                        : 'border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center space-x-1.5 font-bold text-xs text-white">
                      <Shield className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Admin</span>
                    </div>
                    <span className="text-[10px] text-zinc-400 leading-tight">
                      Full review access across all contributor uploads
                    </span>
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 py-3 px-4 rounded-xl font-bold text-sm bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-zinc-950 shadow-lg shadow-emerald-500/20 flex items-center justify-center space-x-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? (
                <div className="w-5 h-5 border-2 border-zinc-950 border-t-transparent rounded-full animate-spin" />
              ) : (
                <>
                  <span>{isSignUp ? 'Create Contributor Account' : 'Sign In to Workspace'}</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          {/* Quick Demo Credentials Autofill */}
          <div className="mt-6 pt-5 border-t border-zinc-800">
            <span className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wider block mb-2.5">
              Quick Test Autofill
            </span>
            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={() => fillPreset('contributor')}
                className="flex-1 py-1.5 px-2.5 rounded-lg border border-zinc-800 hover:border-zinc-700 bg-zinc-950 text-zinc-300 hover:text-white text-xs font-mono transition-colors text-center"
              >
                + Contributor Preset
              </button>
              <button
                type="button"
                onClick={() => fillPreset('admin')}
                className="flex-1 py-1.5 px-2.5 rounded-lg border border-zinc-800 hover:border-zinc-700 bg-zinc-950 text-zinc-300 hover:text-white text-xs font-mono transition-colors text-center"
              >
                + Admin Preset
              </button>
            </div>
          </div>
        </div>

        {/* Database & RLS quick note */}
        <div className="mt-6 text-center">
          <p className="text-xs text-zinc-500 flex items-center justify-center space-x-1.5">
            <Lock className="w-3.5 h-3.5 text-emerald-400" />
            <span>Supabase RLS strictly isolates storage and uploads per user</span>
          </p>
        </div>
      </div>
    </div>
  );
};
