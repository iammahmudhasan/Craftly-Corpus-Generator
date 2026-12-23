import React, { useEffect, useMemo, useRef, useState } from 'react';

/** One picture. The sound has elements of its own, so it goes on while a picture is hidden. */
export const Picture: React.FC<{ track: MediaStreamTrack; mirror?: boolean; whole?: boolean; label: string }> = ({ track, mirror, whole, label }) => {
  const ref = useRef<HTMLVideoElement>(null);
  const stream = useMemo(() => new MediaStream([track]), [track]);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  return <video ref={ref} autoPlay playsInline muted aria-label={label} className={`h-full w-full ${whole ? 'object-contain' : 'object-cover'} ${mirror ? '-scale-x-100' : ''}`} />;
};

export const Sound: React.FC<{ track: MediaStreamTrack; output?: string }> = ({ track, output }) => {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = new MediaStream([track]);
    // Some browsers let sound begin only after a tap.
    const play = () => void (el.paused && el.play().catch(() => undefined));
    play();
    document.addEventListener('pointerup', play);
    return () => document.removeEventListener('pointerup', play);
  }, [track]);
  useEffect(() => {
    const el = ref.current as (HTMLAudioElement & { setSinkId?(id: string): Promise<void> }) | null;
    if (output) void el?.setSinkId?.(output).catch(() => undefined);
  }, [output]);
  return <audio ref={ref} autoPlay />;
};

const LOOKS = { off: 'bg-zinc-800 text-white hover:bg-zinc-700', on: 'bg-white text-black hover:bg-zinc-200', bad: 'bg-red-600 text-white hover:bg-red-700' };

/** A round button in the bar of a meeting. */
export const BarButton: React.FC<{ label: string; look?: keyof typeof LOOKS; pressed?: boolean; count?: number; className?: string; onClick: () => void; children: React.ReactNode }> = ({ label, look = 'off', pressed, count = 0, className = '', onClick, children }) => (
  <button type="button" onClick={onClick} aria-label={label} title={label} aria-pressed={pressed} className={`relative grid h-12 w-12 shrink-0 cursor-pointer place-items-center rounded-full transition-colors sm:h-[52px] sm:w-[52px] ${LOOKS[look]} ${className}`}>
    {children}
    {count > 0 && <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-violet-600 px-1 text-[11px] font-semibold tabular-nums text-snow">{count > 99 ? '99+' : count}</span>}
  </button>
);

/** Something small over the bar. A tap outside or Escape closes it. */
export const Popover: React.FC<{ label: string; onClose: () => void; className?: string; children: React.ReactNode }> = ({ label, onClose, className = '', children }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <>
      <div className="fixed inset-0 z-10" onClick={onClose} aria-hidden="true" />
      <div role="dialog" aria-label={label} className={`absolute z-20 max-h-[70dvh] overflow-y-auto rounded-2xl border border-zinc-700 bg-zinc-900 text-white shadow-2xl ${className}`}>{children}</div>
    </>
  );
};

/** Re-draws every second while it is on the screen. */
export function useSecond(): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** The space a tile grid has. */
export function useBox<T extends HTMLElement>(): [React.RefObject<T | null>, { width: number; height: number }] {
  const ref = useRef<T>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setBox({ width: el.clientWidth, height: el.clientHeight }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, box];
}
