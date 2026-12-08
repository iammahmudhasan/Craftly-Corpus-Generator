import React from 'react';
import { useAuth } from '../context/AuthContext';
import { UserAvatar } from './UserAvatar';
import { LogOut, Pencil, Shield, User } from 'lucide-react';

interface NavbarProps {
  adminViewMode?: 'all' | 'mine';
  onAdminViewModeChange?: (mode: 'all' | 'mine') => void;
  onOpenProfileModal?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  adminViewMode = 'all',
  onAdminViewModeChange,
  onOpenProfileModal,
}) => {
  const { user, profile, isProfileLoading, isPasswordRecovery, signOut } = useAuth();

  const isResolvingProfile = isProfileLoading && !profile;
  const displayName = profile?.full_name || user?.email?.split('@')[0] || 'Member';
  const displayEmail = user?.email || profile?.email || '';
  const isAdmin = !isResolvingProfile && String(profile?.role || '').trim().toLowerCase() === 'admin';

  return (
    <header className="sticky top-0 z-40 w-full border-b border-zinc-200 bg-white/95 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        {/* Brand / Wordmark */}
        <div className="flex items-center shrink-0">
          <span className="font-pacifico text-2xl text-black tracking-wide select-none">
            Craftly
          </span>
        </div>

        {/* Right side controls */}
        <div className="flex items-center space-x-3 sm:space-x-4 shrink-0">
          {/* Admin toggle between All vs My Uploads */}
          {!isPasswordRecovery && isAdmin && onAdminViewModeChange && (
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

          {/* User profile, Role Badge & polished account actions */}
          {!isPasswordRecovery && user && (
            <div className={`flex items-center gap-2 sm:gap-2.5 min-w-0 ${isAdmin && onAdminViewModeChange ? 'sm:pl-3.5 sm:border-l sm:border-zinc-200/80' : ''}`}>
              <button
                type="button"
                onClick={onOpenProfileModal}
                disabled={isResolvingProfile}
                title="Open Profile Settings"
                aria-label="Open Profile Settings"
                className="group flex items-center gap-2.5 min-w-0 px-2 py-1 rounded-lg hover:bg-zinc-100/75 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/15"
              >
                <UserAvatar
                  name={displayName}
                  avatarUrl={profile?.avatar_url}
                  size="sm"
                  className="ring-1 ring-black/5 transition-transform duration-150 group-hover:scale-[1.03]"
                />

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
                        <span className="text-xs font-semibold text-zinc-900 group-hover:text-black truncate max-w-[130px] md:max-w-[160px] transition-colors">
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
              </button>

              <div className="hidden sm:block h-5 w-px bg-zinc-200/80 shrink-0" aria-hidden="true" />

              <div className="flex items-center gap-1.5 shrink-0">
                {/* Edit profile button */}
                <button
                  type="button"
                  onClick={onOpenProfileModal}
                  disabled={isResolvingProfile}
                  title="Edit Profile"
                  aria-label="Edit Profile"
                  className="group/edit inline-flex items-center justify-center gap-1.5 h-8 w-8 lg:w-auto lg:px-2.5 rounded-lg border border-zinc-200/90 bg-white text-zinc-700 text-xs font-medium shadow-[0_1px_2px_rgba(0,0,0,0.04)] hover:border-zinc-300 hover:bg-zinc-50 hover:text-black active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/15 shrink-0"
                >
                  <Pencil className="w-3.5 h-3.5 text-zinc-500 group-hover/edit:text-black transition-colors" />
                  <span className="hidden lg:inline">Edit</span>
                </button>

                {/* Sign out button */}
                <button
                  type="button"
                  onClick={signOut}
                  title="Sign Out"
                  aria-label="Sign Out"
                  className="group/signout inline-flex items-center justify-center gap-1.5 h-8 w-8 lg:w-auto lg:px-2.5 rounded-lg border border-zinc-200/90 bg-white text-zinc-700 text-xs font-medium shadow-[0_1px_2px_rgba(0,0,0,0.04)] hover:border-red-200 hover:bg-red-50/70 hover:text-red-600 active:scale-[0.98] transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/20 shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5 text-zinc-500 group-hover/signout:text-red-600 transition-colors" />
                  <span className="hidden lg:inline">Sign out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
