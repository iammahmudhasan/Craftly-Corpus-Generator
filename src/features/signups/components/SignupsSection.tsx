import React from 'react';
import { UserPlus } from 'lucide-react';
import { SignupRequestsPanel } from './SignupRequestsPanel';

/** Sign-ups page (admins only): approve or reject new accounts, apart from case review. */
export const SignupsSection: React.FC<{ isAdmin: boolean }> = ({ isAdmin }) => (
  <div className="mx-auto w-full max-w-[880px] min-w-0 space-y-6">
    <header className="flex items-start gap-3.5">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-100">
        <UserPlus className="h-5 w-5 text-black" />
      </span>
      <div className="min-w-0">
        <h1 className="flex flex-wrap items-center gap-2 text-xl font-bold tracking-tight text-black sm:text-2xl">
          Sign-ups
        </h1>
        <p className="mt-0.5 text-[13px] text-zinc-500">New accounts can sign in only after you approve them.</p>
      </div>
    </header>
    {isAdmin ? (
      <SignupRequestsPanel refreshKey={0} />
    ) : (
      <p className="text-[13px] text-zinc-500">You do not have access to sign-ups.</p>
    )}
  </div>
);
