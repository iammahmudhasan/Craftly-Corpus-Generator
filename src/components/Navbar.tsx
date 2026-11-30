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
  const { user, profile, isProfileLoading, signOut } = useAuth();
  const [logoError, setLogoError] = useState(false);

  const isResolvingProfile = isProfileLoading && !profile;
  const displayName = profile?.full_name || user?.email?.split('@')[0] || 'Member';
  const displayEmail = user?.email || profile?.email || '';
  const isAdmin = !isResolvingProfile && String(profile?.role || '').trim().toLowerCase() === 'admin';

  return (
    <header className="sticky top-0 z-40 w-full border-b border-zinc-200 bg-white/95 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        {/* Brand / Logo: ONLY Logo and "Craftly" in Pacifico */}
        <div className="flex items-center space-x-2.5 shrink-0">
          {!logoError ? (
            <img
              src="/craftly-logo.png"
              alt="Craftly"
              onError={() => setLogoError(true)}
              className="h-8 w-8 rounded-lg object-contain bg-black shrink-0 border border-zinc-200"
            />
          ) : (
            <div className="h-8 w-8 rounded-lg bg-black border border-zinc-200 flex items-center justify-center text-white font-pacifico text-base shrink-0">
              C
            </div>
          )}
          <span className="font-pacifico text-2xl text-black tracking-wide select-none">
            Craftly
          </span>
        </div>

        {/* Right side controls */}
        <div className="flex items-center space-x-3 sm:space-x-4 shrink-0">
          {/* Admin toggle between All vs My Uploads */}
          {isAdmin && onAdminViewModeChange && (
            <div className="hidden sm:flex items-center p-0.5 bg-zinc-100 rounded-lg border border-zinc-200 text-xs shrink-0">
              <button
                onClick={() => onAdminViewModeChange('all')}
                className={`px-3 py-1 rounded-md text-xs font-semibold whitespace-nowrap transition-all ${
                  adminViewMode === 'all'
                    ? 'bg-black text-white shadow-sm'
                    : 'text-zinc-600 hover:text-black'
                }`}
              >
                All Uploads
              </button>
              <button
                onClick={() => onAdminViewModeChange('mine')}
                className={`px-3 py-1 rounded-md text-xs font-semibold whitespace-nowrap transition-all ${
                  adminViewMode === 'mine'
                    ? 'bg-black text-white shadow-sm'
                    : 'text-zinc-600 hover:text-black'
                }`}
              >
                My Uploads
              </button>
            </div>
          )}

          {/* User profile & Role Badge with generous spacing */}
          {user && (
            <div className={`flex items-center space-x-3 min-w-0 ${isAdmin && onAdminViewModeChange ? 'sm:pl-3 sm:border-l sm:border-zinc-200' : ''}`}>
              <div className="flex items-center space-x-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-zinc-100 border border-zinc-300 flex items-center justify-center text-xs font-bold text-black shrink-0">
                  {displayName.charAt(0).toUpperCase()}
                </div>

                <div className="hidden sm:flex flex-col min-w-0 text-left">
                  <div className="flex items-center gap-2">
                    {isResolvingProfile ? (
                      <>
                        <span className="inline-block h-3.5 w-24 rounded bg-zinc-200 animate-pulse" />
                        <span className="inline-flex items-center px-2 py-0.5 text-[9px] font-mono font-bold tracking-wider uppercase rounded bg-zinc-100 text-zinc-500 border border-zinc-200 shrink-0 whitespace-nowrap animate-pulse">
                          ...
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="text-xs font-medium text-black truncate max-w-[130px] md:max-w-[160px]">
                          {displayName}
                        </span>

                        {/* Role badge */}
                        {isAdmin ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[9px] font-mono font-bold tracking-wider uppercase rounded bg-black text-white shrink-0 whitespace-nowrap">
                            <Shield className="w-2.5 h-2.5" />
                            <span>Admin</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[9px] font-mono font-bold tracking-wider uppercase rounded bg-zinc-100 text-zinc-900 border border-zinc-300 shrink-0 whitespace-nowrap">
                            <User className="w-2.5 h-2.5 text-zinc-600" />
                            <span>Contributor</span>
                          </span>
                        )}
                      </>
                    )}
                  </div>
                  <p className="text-[10px] text-zinc-500 font-mono truncate max-w-[150px] md:max-w-[190px]">
                    {displayEmail}
                  </p>
                </div>
              </div>

              {/* Logout button */}
              <button
                onClick={signOut}
                className="p-1.5 text-zinc-600 hover:text-black hover:bg-zinc-100 rounded-md border border-transparent hover:border-zinc-200 transition-colors shrink-0"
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
