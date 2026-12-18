import React, { useEffect, useState } from 'react';

/** Shortest time the boot screen stays up (from navigation start), so a fast load still shows it. */
export const BOOT_MIN_MS = 1100;
export const BOOT_FADE_MS = 380;

/** Full-screen loader; same markup as the one index.html shows before the app loads (styles live there). */
export const BootScreen: React.FC<{ label?: string; leaving?: boolean }> = ({ label = 'Loading workspace', leaving = false }) => (
  <div className={`cl-boot${leaving ? ' cl-boot--out' : ''}`} role="status" aria-live="polite" aria-hidden={leaving || undefined}>
    <div className="cl-boot__mark">
      <span className="cl-boot__halo" />
      <span className="cl-boot__ring" />
      <span className="cl-boot__tile">
        <img src="/craftly-logo.png" alt="" />
      </span>
    </div>
    <div className="cl-boot__meta">
      <div className="cl-boot__track" />
      <span className="cl-boot__label">{label}</span>
    </div>
  </div>
);

/** 'show' while loading or before BOOT_MIN_MS, then 'leaving' while it fades over the app, then 'done'. */
export function useBootPhase(loading: boolean): 'show' | 'leaving' | 'done' {
  const [phase, setPhase] = useState<'show' | 'leaving' | 'done'>('show');
  useEffect(() => {
    if (loading || phase !== 'show') return;
    const wait = Math.max(0, BOOT_MIN_MS - performance.now());
    const t = setTimeout(() => setPhase('leaving'), wait);
    return () => clearTimeout(t);
  }, [loading, phase]);
  useEffect(() => {
    if (phase !== 'leaving') return;
    const t = setTimeout(() => setPhase('done'), BOOT_FADE_MS);
    return () => clearTimeout(t);
  }, [phase]);
  return phase;
}
