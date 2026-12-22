import React from 'react';
import { MfaError, MfaFrame } from './MfaFrame';

/** The verification state could not be read (usually no network): the workspace stays closed until it can. */
export const MfaRetry: React.FC<{ message: string; onRetry: () => void; onSignOut: () => void }> = ({ message, onRetry, onSignOut }) => (
  <MfaFrame title="Could Not Check Your Account" intro="Check your internet connection and try again." onSignOut={onSignOut}>
    <MfaError message={message} />
    <button type="button" onClick={onRetry} className="mt-5 h-12 w-full cursor-pointer rounded-lg bg-zinc-100 text-[14px] font-medium text-black transition-colors hover:bg-white">
      Try again
    </button>
  </MfaFrame>
);
