import React, { useEffect, useRef, useState } from 'react';
import { LoaderCircle, Pause, Play, RotateCw } from 'lucide-react';
import { seconds } from '../chat.model';
import type { FileNote } from '../crypto/files';
import { loadFile, useChatFile } from '../files/fileStore';
import { barHeights } from '../files/recorder.controller';

const SPEEDS = [1, 1.5, 2];
/** Only one voice message is heard at a time. */
let playing: HTMLAudioElement | null = null;

export const VoicePlayer: React.FC<{ note: FileNote; sending: boolean }> = ({ note, sending }) => {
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
      <div className="flex w-[min(272px,62vw)] items-center gap-2">
        {file.url && <audio ref={audio} src={file.url} preload="metadata" onPlay={() => setOn(true)} onPause={() => setOn(false)} onError={() => setBroken(true)} onEnded={() => {
          setOn(false);
          setAt(0);
        }} />}
        <button type="button" onClick={toggle} disabled={!file.url && !file.error} aria-label={label} className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-full bg-green-700 text-white hover:bg-green-800 disabled:cursor-default disabled:bg-zinc-400">
          {file.error ? <RotateCw className="h-4 w-4" aria-hidden="true" /> : !file.url ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : on ? <Pause className="h-4 w-4 fill-white" aria-hidden="true" /> : <Play className="ml-0.5 h-4 w-4 fill-white" aria-hidden="true" />}
        </button>
        <span className="relative min-w-0 flex-1">
          <span className="flex h-8 items-center justify-between" aria-hidden="true">
            {bars.map((h, i) => <span key={i} className={`w-[3px] rounded-full ${length && at / length > i / bars.length ? 'bg-green-700' : 'bg-zinc-400'}`} style={{ height: `${Math.max(12, h * 100)}%` }} />)}
          </span>
          <input type="range" min={0} max={length || 1} step={0.1} value={Math.min(at, length || 1)} disabled={!file.url} onChange={(e) => seek(Number(e.target.value))} aria-label="Position in the voice message" aria-valuetext={seconds(at)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
        </span>
        <button type="button" onClick={faster} aria-label={`Speed ${speed}`} className="h-7 w-10 shrink-0 cursor-pointer rounded-full bg-black/10 text-[12px] font-semibold tabular-nums text-zinc-800 hover:bg-black/15">{speed}×</button>
      </div>
      <p className="mt-0.5 pl-12 text-[11.5px] tabular-nums text-zinc-600">{broken ? 'This browser cannot play it.' : file.error ?? seconds(on || at ? at : length)}</p>
    </div>
  );
};
