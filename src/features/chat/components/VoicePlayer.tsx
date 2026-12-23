import React, { useEffect, useRef, useState } from 'react';
import { LoaderCircle, Pause, Play, RotateCw } from 'lucide-react';
import { seconds } from '../chat.model';
import type { FileNote } from '../crypto/files';
import { loadFile, useChatFile } from '../files/fileStore';
import { barHeights } from '../files/recorder.controller';

const SPEEDS = [1, 1.5, 2];
/** Only one voice message is heard at a time. */
let playing: HTMLAudioElement | null = null;

const Bars: React.FC<{ heights: number[]; color: string }> = ({ heights, color }) => (
  <span className="flex h-8 items-center justify-between" aria-hidden="true">
    {heights.map((h, i) => <span key={i} className={`w-[2.5px] rounded-full ${color}`} style={{ height: `${Math.max(9, h * 100)}%` }} />)}
  </span>
);

export const VoicePlayer: React.FC<{ note: FileNote; own: boolean; sending: boolean }> = ({ note, own, sending }) => {
  const file = useChatFile(note, !sending);
  const audio = useRef<HTMLAudioElement>(null);
  const [on, setOn] = useState(false);
  const [at, setAt] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [broken, setBroken] = useState(false);
  const length = note.seconds ?? 0;
  const bars = barHeights(note.bars || '8'.repeat(40));
  useEffect(() => {
    if (!on) return;
    let frame = 0;
    const tick = () => {
      if (audio.current) setAt(audio.current.currentTime);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [on]);
  const toggle = () => {
    const el = audio.current;
    if (file.error) return void loadFile(note);
    if (!el) return;
    if (!el.paused) return el.pause();
    if (playing && playing !== el) playing.pause();
    playing = el;
    el.playbackRate = speed;
    el.play().catch(() => setBroken(true));
  };
  const seek = (value: number) => {
    setAt(value);
    if (audio.current) audio.current.currentTime = value;
  };
  const faster = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    if (audio.current) audio.current.playbackRate = next;
  };
  const label = file.error ? 'Load the voice message again' : on ? 'Pause' : 'Play voice message';
  return (
    <div className="px-1">
      <div className="flex w-[min(272px,62vw)] items-center gap-3">
        {file.url && <audio ref={audio} src={file.url} preload="metadata" onPlay={() => setOn(true)} onPause={() => setOn(false)} onError={() => setBroken(true)} onEnded={() => {
          setOn(false);
          setAt(0);
        }} />}
        <button type="button" onClick={toggle} disabled={!file.url && !file.error} aria-label={label} className={`grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full transition-transform duration-150 enabled:active:scale-90 disabled:cursor-default ${own ? 'bg-white text-black hover:bg-zinc-200 disabled:bg-zinc-500' : 'bg-[#09090B] text-white hover:bg-zinc-800 disabled:bg-zinc-400'}`}>
          {file.error ? <RotateCw className="h-4 w-4" aria-hidden="true" /> : !file.url ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : on ? <Pause className="h-[18px] w-[18px]" aria-hidden="true" /> : <Play className="ml-0.5 h-[18px] w-[18px]" aria-hidden="true" />}
        </button>
        <span className="relative min-w-0 flex-1">
          {/* The same bars twice: the bright ones are uncovered from the left while it plays. */}
          <Bars heights={bars} color={own ? 'bg-zinc-600' : 'bg-zinc-300'} />
          <span className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - (length ? Math.min(1, at / length) * 100 : 0)}% 0 0)` }}><Bars heights={bars} color={own ? 'bg-white' : 'bg-[#09090B]'} /></span>
          <input type="range" min={0} max={length || 1} step={0.1} value={Math.min(at, length || 1)} disabled={!file.url} onChange={(e) => seek(Number(e.target.value))} aria-label="Position in the voice message" aria-valuetext={seconds(at)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
        </span>
        {(on || at > 0 || speed !== 1) && <button type="button" onClick={faster} aria-label={`Speed ${speed}`} className={`h-7 w-10 shrink-0 cursor-pointer rounded-full text-[12px] font-semibold tabular-nums ${own ? 'bg-zinc-800 hover:bg-zinc-700' : 'bg-zinc-100 text-black hover:bg-zinc-200'}`}>{speed}×</button>}
      </div>
      <p className={`mt-0.5 pl-14 text-[11.5px] leading-4 tabular-nums ${own ? 'text-zinc-400' : 'text-zinc-600'}`}>{broken ? 'This browser cannot play it.' : file.error ?? seconds(on || at ? at : length)}</p>
    </div>
  );
};
