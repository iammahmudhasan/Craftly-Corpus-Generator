import React, { useState } from 'react';
import type { MfaGate } from '../mfa.types';
import { MfaChallenge } from './MfaChallenge';
import { MfaFinish } from './MfaFinish';
import { MfaSetup } from './MfaSetup';

interface MfaGateScreenProps {
  gate: Exclude<MfaGate, 'none'>;
  factorId: string | null;
  email: string | null;
  onDone: () => void | Promise<void>;
  onSignOut: () => void;
}

export const MfaGateScreen: React.FC<MfaGateScreenProps> = ({ gate, factorId, email, onDone, onSignOut }) => {
  const [appReady, setAppReady] = useState(false);
  if (gate === 'challenge') return <MfaChallenge factorId={factorId} onVerified={onDone} onSignOut={onSignOut} />;
  if (appReady) return <MfaFinish email={email} onDone={onDone} />;
  return <MfaSetup onVerified={() => setAppReady(true)} onSignOut={onSignOut} />;
};
