import React from 'react';
import { AuthScreen } from './AuthScreen';
import { Navbar } from './Navbar';

/** What somebody sees who is not signed in, or who came with a link to a new password. */
export const SignedOut: React.FC<React.ComponentProps<typeof Navbar>> = (props) => (
  <>
    <Navbar {...props} />
    <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 min-h-0 flex items-center justify-center overflow-hidden">
      <AuthScreen />
    </main>
  </>
);
