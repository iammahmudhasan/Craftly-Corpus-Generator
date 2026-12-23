import React, { useEffect } from 'react';
import { EMOJI } from '../emoji';

/** Above the message field. It stays open, so several can be put in one after another. */
export const EmojiPanel: React.FC<{ onPick: (emoji: string) => void; onClose: () => void }> = ({ onPick, onClose }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div role="group" aria-label="Emoji" className="mb-2 max-h-56 animate-[chatRise_180ms_ease-out] overflow-y-auto overscroll-contain rounded-2xl bg-[#F4F4F6] p-2 motion-reduce:animate-none">
      {EMOJI.map(({ name, list }) => (
        <section key={name} aria-label={name}>
          <h3 className="px-1.5 pb-1 pt-1.5 text-[12px] font-medium text-zinc-600">{name}</h3>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(42px,1fr))]">
            {list.map((e) => <button key={e} type="button" onMouseDown={(ev) => ev.preventDefault()} onClick={() => onPick(e)} className="grid h-11 cursor-pointer place-items-center rounded-lg text-[25px] leading-none hover:bg-zinc-200">{e}</button>)}
          </div>
        </section>
      ))}
    </div>
  );
};
