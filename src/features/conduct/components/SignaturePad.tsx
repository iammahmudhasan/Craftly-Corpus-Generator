import React, { useEffect, useRef, useState } from 'react';

/** Shorter than this (in pixels) is a stray tap, not a signature. */
const MIN_INK = 60;

/** Draw with a finger, pen or mouse. Reports a PNG after each stroke, and null when cleared. */
export const SignaturePad: React.FC<{ onChange: (png: Blob | null) => void; name: string }> = ({ onChange, name }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const ink = useRef(0);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ratio = Math.max(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(canvas.clientWidth * ratio);
    canvas.height = Math.round(canvas.clientHeight * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#09090B';
  }, []);

  // The box can be shown at another size than it was drawn for (a turned phone), so points are scaled to it.
  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(2, window.devicePixelRatio || 1);
    return {
      x: ((e.clientX - box.left) / box.width) * (e.currentTarget.width / ratio),
      y: ((e.clientY - box.top) / box.height) * (e.currentTarget.height / ratio),
    };
  };

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    last.current = point(e);
    setEmpty(false);
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const from = last.current;
    const ctx = e.currentTarget.getContext('2d');
    if (!from || !ctx) return;
    const to = point(e);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ink.current += Math.hypot(to.x - from.x, to.y - from.y);
    last.current = to;
  };
  const up = () => {
    if (!last.current) return;
    last.current = null;
    if (ink.current >= MIN_INK) canvasRef.current?.toBlob((blob) => onChange(blob), 'image/png');
  };
  const clear = () => {
    const canvas = canvasRef.current;
    canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    ink.current = 0;
    setEmpty(true);
    onChange(null);
  };

  return (
    <div>
      <div className="theme-fixed relative rounded-2xl bg-zinc-100">
        <canvas
          ref={canvasRef}
          aria-label="Signature box"
          className="block h-52 w-full touch-none cursor-crosshair rounded-2xl lg:h-60"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        />
        <span className="pointer-events-none absolute inset-x-6 bottom-14 border-b border-black" aria-hidden="true" />
        {empty && <span className="pointer-events-none absolute inset-x-6 bottom-[4.25rem] text-[15px] text-zinc-500">Sign here with your finger or mouse</span>}
        <span className="pointer-events-none absolute inset-x-6 bottom-5 flex justify-between gap-4 text-[13px] text-zinc-700">
          <span className="truncate">{name.trim()}</span>
          <span className="shrink-0">{new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</span>
        </span>
      </div>
      <button type="button" onClick={clear} disabled={empty} className="mt-1 h-11 cursor-pointer text-[13px] font-medium text-zinc-600 underline underline-offset-4 hover:text-black disabled:cursor-default disabled:opacity-40">
        Clear and sign again
      </button>
    </div>
  );
};
