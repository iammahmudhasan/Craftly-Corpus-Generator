import React from 'react';
import type { MfaGate } from '../mfa.types';
import { MfaChallenge } from './MfaChallenge';
import { MfaSetup } from './MfaSetup';

interface MfaGateScreenProps {
  gate: Exclude<MfaGate, 'none'>;
  factorId: string | null;
  onDone: () => void | Promise<void>;
  onSignOut: () => void;
}

export const MfaGateScreen: React.FC<MfaGateScreenProps> = ({ gate, factorId, onDone, onSignOut }) =>
  gate === 'challenge' ? (
    <MfaChallenge factorId={factorId} onVerified={onDone} onSignOut={onSignOut} />
  ) : (
    <MfaSetup onVerified={onDone} onSignOut={onSignOut} />
  );
