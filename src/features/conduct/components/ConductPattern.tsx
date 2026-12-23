import React from 'react';

const WIDTH = 800;
const STEPS = 120;

/** One woven ribbon: lines that part and meet again along a slow wave, as engraved on certificates. */
function ribbon(lines: number, mid: number, sway: number, spread: number, turns: number, phase: number): string {
  let d = '';
  for (let i = 0; i < lines; i++) {
    const lane = (i / (lines - 1)) * 2 - 1;
    for (let s = 0; s <= STEPS; s++) {
      const a = (s / STEPS) * Math.PI * 2;
      const y = mid + sway * Math.sin(a * 0.8 + phase) + lane * spread * Math.sin(a * turns + phase + lane * 0.9);
      d += `${s === 0 ? 'M' : 'L'}${((s / STEPS) * WIDTH).toFixed(1)} ${y.toFixed(1)}`;
    }
  }
  return d;
}

const RIBBONS = [ribbon(30, 150, 46, 96, 1.5, 0.4), ribbon(22, 170, -58, 70, 2.1, 2.2)];

/** The engraved line pattern behind the title of the agreement. Decoration only. */
export const ConductPattern: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg viewBox={`0 0 ${WIDTH} 320`} preserveAspectRatio="xMidYMid slice" aria-hidden="true" className={`pointer-events-none absolute ${className}`}>
    {RIBBONS.map((d, i) => (
      <path key={i} d={d} fill="none" stroke="var(--color-black)" strokeWidth={0.7} strokeOpacity={i === 0 ? 0.34 : 0.2} />
    ))}
  </svg>
);
