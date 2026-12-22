import React, { useRef, useState } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { MAX_SHOTS } from '../feedback.constants';
import type { Shot } from '../feedback.types';

/** Screenshots by choosing, dropping or (in the whole form) pasting. */
export const ShotPicker: React.FC<{ shots: Shot[]; disabled: boolean; onAdd: (files: File[]) => void; onRemove: (id: string) => void }> = ({ shots, disabled, onAdd, onRemove }) => {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); onAdd(Array.from(e.dataTransfer.files)); }}
      className="grid grid-cols-4 gap-2 sm:gap-3"
    >
      <input ref={input} type="file" accept="image/*" multiple className="hidden" aria-label="Choose screenshots" onChange={(e) => { onAdd(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
      {shots.map((s, i) => (
        <div key={s.id} className="relative aspect-square overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100">
          <img src={s.url} alt={`Screenshot ${i + 1}`} className="h-full w-full object-cover" />
          <button type="button" disabled={disabled} onClick={() => onRemove(s.id)} aria-label={`Remove screenshot ${i + 1}`} className="absolute right-1 top-1 grid h-8 w-8 cursor-pointer place-items-center rounded-full bg-black/75 text-white hover:bg-black"><X className="h-4 w-4" /></button>
        </div>
      ))}
      {shots.length < MAX_SHOTS && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => input.current?.click()}
          className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed text-[13px] font-medium text-black hover:border-black ${over ? 'border-black bg-zinc-100' : 'border-zinc-400'} ${shots.length === 0 ? 'col-span-4 h-24' : 'aspect-square'}`}
        >
          <ImagePlus className="h-5 w-5" aria-hidden="true" />
          {shots.length === 0 ? <span>Add up to {MAX_SHOTS}<span className="hidden sm:inline">, or paste them</span></span> : 'Add'}
        </button>
      )}
    </div>
  );
};
