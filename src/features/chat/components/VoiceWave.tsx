import React, { useEffect, useRef } from 'react';
import { STEP_MS, type Sample } from '../files/recorder.controller';

const PITCH = 6;
const BAR = 3;
const GROW_MS = 160;

/** The voice as it is recorded: bars grow at the right and glide to the left, drawn on every frame. */
export const VoiceWave: React.FC<{ samples: React.RefObject<Sample[]>; running: boolean; halo: React.RefObject<HTMLSpanElement | null> }> = ({ samples, running, halo }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const pen = canvas?.getContext('2d');
    if (!canvas || !pen) return;
    let frame = 0;
    let level = 0;
    const draw = () => {
      const { clientWidth: w, clientHeight: h } = canvas;
      const scale = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
      }
      pen.setTransform(scale, 0, 0, scale, 0, 0);
      pen.clearRect(0, 0, w, h);
      const now = performance.now();
      const all = samples.current;
      const bar = (x: number, height: number) => {
        pen.beginPath();
        pen.roundRect(x, (h - height) / 2, BAR, height, BAR / 2);
        pen.fill();
      };
      const place = (at: number) => w - BAR - ((now - at) / STEP_MS) * PITCH;
      pen.fillStyle = '#09090B';
      let left = w;
      for (let i = all.length - 1; i >= 0; i--) {
        const x = place(all[i].at);
        if (x < -BAR) break;
        const grown = Math.min(1, (now - all[i].at) / GROW_MS);
        bar(x, Math.max(BAR, all[i].level * h * (1 - (1 - grown) ** 3)));
        left = x;
      }
      // Before the first word: dots where the voice will be.
      pen.fillStyle = '#D4D4D8';
      for (let x = left - PITCH; x > -BAR; x -= PITCH) bar(x, BAR);
      level += ((all[all.length - 1]?.level ?? 0) - level) * 0.18;
      if (halo.current) halo.current.style.transform = `scale(${(1 + level * 1.6).toFixed(3)})`;
      if (running) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [samples, running, halo]);
  return <canvas ref={ref} className="h-[34px] w-full min-w-0 flex-1 [mask-image:linear-gradient(to_right,transparent,black_28px)]" aria-hidden="true" />;
};
