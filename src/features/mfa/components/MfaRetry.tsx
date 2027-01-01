import React from 'react';
import { MfaButton, MfaError, MfaFrame } from './MfaFrame';

/** The verification state could not be read (usually no network): the workspace stays closed until it can. */
export const MfaRetry: React.FC<{ message: string; onRetry: () => void; onSignOut: () => void }> = ({ message, onRetry, onSignOut }) => (
  <MfaFrame title="Your account could not be checked" intro="Check your internet connection and try again." onSignOut={onSignOut}>
    <MfaError message={message} />
    <div className="mt-5">
      <MfaButton primary label="Try again" onClick={onRetry} />
    </div>
  </MfaFrame>
);
