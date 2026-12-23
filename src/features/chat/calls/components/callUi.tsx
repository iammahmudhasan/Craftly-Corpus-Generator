import React, { useEffect, useRef } from 'react';
import { UserAvatar } from '../../../../components/UserAvatar';

export const Picture: React.FC<{ stream: MediaStream; mirror?: boolean; className: string }> = ({ stream, mirror, className }) => {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  // The sound comes from its own element, so it goes on while the picture is hidden.
  return <video ref={ref} autoPlay playsInline muted className={`${className} ${mirror ? '-scale-x-100' : ''}`} />;
};

/** The face in the middle of a call; waves while it rings. */
export const CallAvatar: React.FC<{ name: string; url?: string | null; waves?: boolean }> = ({ name, url, waves }) => (
  <span className="relative grid place-items-center">
    {waves && <span className="absolute -inset-8 rounded-full bg-white/[0.06] motion-safe:animate-pulse" aria-hidden="true" />}
    {waves && <span className="absolute -inset-3.5 rounded-full bg-white/[0.12] motion-safe:animate-pulse" aria-hidden="true" />}
    <UserAvatar name={name} avatarUrl={url} size="xl" className="relative !h-32 !w-32 !text-[40px]" />
  </span>
);

const LOOKS = { off: 'bg-zinc-800 text-white hover:bg-zinc-700', on: 'bg-white text-black hover:bg-zinc-200', end: 'bg-red-600 text-white hover:bg-red-700' };

export const Control: React.FC<{ label: string; name?: string; look?: keyof typeof LOOKS; pressed?: boolean; large?: boolean; onClick: () => void; children: React.ReactNode }> = ({ label, name, look = 'off', pressed, large, onClick, children }) => (
  <button type="button" onClick={onClick} aria-label={label} title={label} aria-pressed={pressed} className="group flex w-[72px] cursor-pointer flex-col items-center gap-1.5 text-[12.5px] text-zinc-300">
    <span className={`grid place-items-center rounded-full transition-colors ${large ? 'h-[68px] w-[68px]' : 'h-14 w-14'} ${LOOKS[look]}`}>{children}</span>
    <span aria-hidden="true">{name ?? label}</span>
  </button>
);
