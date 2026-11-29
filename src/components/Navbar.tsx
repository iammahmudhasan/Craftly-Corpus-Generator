import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { LogOut, Shield, User } from 'lucide-react';

interface NavbarProps {
  adminViewMode?: 'all' | 'mine';
  onAdminViewModeChange?: (mode: 'all' | 'mine') => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  adminViewMode = 'all',
  onAdminViewModeChange,
}) => {
  const { user, profile, role, signOut, isConfigured } = useAuth();
  const [logoError, setLogoError] = useState(false);

  const displayName = profile?.full_name || user?.email?.split('@')[0] || 'User';
  const displayEmail = user?.email || profile?.email || '';
  const isAdmin = role === 'admin';

  return (
    <header className="sticky top-0 z-40 w-full border-b border-[#262626] bg-black/95 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        {/* Brand / Logo: ONLY Logo and "Craftly" in Pacifico */}
        <div className="flex items-center space-x-2.5 shrink-0">
          {!logoError ? (
            <img
              src="/craftly-logo.png"
              alt="Craftly"
              onError={() => setLogoError(true)}
              className="h-8 w-8 rounded-lg object-contain bg-black shrink-0"
            />
          ) : (
            <div className="h-8 w-8 rounded-lg bg-black border border-zinc-800 flex items-center justify-center text-white font-pacifico text-base shrink-0">
              C
            </div>
          )}
          <span className="font-pacifico text-2xl text-white tracking-wide select-none">
            Craftly
          </span>
        </div>

        {/* Right side controls */}
        <div className="flex items-center space-x-3 sm:space-x-4 shrink-0">
          {/* Admin toggle between All vs My Uploads */}
          {isAdmin && onAdminViewModeChange && (
            <div className="hidden sm:flex items-center p-0.5 bg-[#121212] rounded-lg border border-[#262626] text-xs shrink-0">
              <button
                onClick={() => onAdminViewModeChange('all')}
                className={`px-3 py-1 rounded-md text-xs font-semibold whitespace-nowrap transition-all ${
                  adminViewMode === 'all'
                    ? 'bg-white text-black shadow-sm'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                All Uploads
              </button>
              <button
                onClick={() => onAdminViewModeChange('mine')}
                className={`px-3 py-1 rounded-md text-xs font-semibold whitespace-nowrap transition-all ${
                  adminViewMode === 'mine'
                    ? 'bg-white text-black shadow-sm'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                My Uploads
              </button>
            </div>
          )}

          {/* Connection status badge (Monochrome) */}
          <div 
            className="flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono border border-zinc-800 bg-[#0a0a0a] shrink-0 whitespace-nowrap"
            title={isConfigured ? "Supabase Connected" : "Supabase Not Configured"}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${isConfigured ? 'bg-white' : 'bg-zinc-600'}`} />
            <span className="text-zinc-300 hidden md:inline">{isConfigured ? 'Live' : 'No Config'}</span>
          </div>

          {/* User profile & Role Badge with generous spacing */}
          {user && (
            <div className="flex items-center space-x-3 pl-3 border-l border-[#262626] min-w-0">
              <div className="flex items-center space-x-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-[#18181b] border border-zinc-700 flex items-center justify-center text-xs font-bold text-white shrink-0">
                  {displayName.charAt(0).toUpperCase()}
                </div>

                <div className="hidden sm:flex flex-col min-w-0 text-left">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-white truncate max-w-[130px] md:max-w-[160px]">
                      {displayName}
                    </span>

                    {/* Role badge */}
                    {isAdmin ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[9px] font-mono font-bold tracking-wider uppercase rounded bg-white text-black shrink-0 whitespace-nowrap">
                        <Shield className="w-2.5 h-2.5" />
                        <span>Admin</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[9px] font-mono font-bold tracking-wider uppercase rounded bg-[#18181b] text-zinc-300 border border-zinc-700 shrink-0 whitespace-nowrap">
                        <User className="w-2.5 h-2.5 text-zinc-400" />
                        <span>Contributor</span>
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-zinc-400 font-mono truncate max-w-[150px] md:max-w-[190px]">
                    {displayEmail}
                  </p>
                </div>
              </div>

              {/* Logout button */}
              <button
                onClick={signOut}
                className="p-1.5 text-zinc-400 hover:text-white hover:bg-zinc-900 rounded-md border border-transparent hover:border-zinc-800 transition-colors shrink-0"
                title="Sign Out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
