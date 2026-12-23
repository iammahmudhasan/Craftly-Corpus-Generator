import React, { useRef } from 'react';
import { Maximize2, MonitorUp } from 'lucide-react';
import { usePictureZoom, WHOLE, type View } from '../../../../lib/pictureZoom';
import { toggleFullScreen } from '../../../../lib/screen';
import { Picture } from './callUi';

/** The screen somebody shows: always whole, and small letters can be enlarged. */
export const SharedScreen: React.FC<{ stream: MediaStream; name: string }> = ({ stream, name }) => {
  const box = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  const zoomed = useRef<View>(WHOLE);
  usePictureZoom(picture, zoomed, true);
  return (
    <div ref={box} role="group" aria-label={`Screen of ${name}`} className="relative flex h-full w-full select-none items-center justify-center overflow-hidden rounded-2xl bg-black">
      <div ref={picture} className="h-full w-full"><Picture stream={stream} className="pointer-events-none h-full w-full object-contain" /></div>
      <span className="pointer-events-none absolute left-2 top-2 flex max-w-[calc(100%-4rem)] items-center gap-1.5 rounded-full bg-shade/70 px-3 py-1 text-[12.5px] font-medium text-snow"><MonitorUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{name}</span></span>
      {document.fullscreenEnabled && (
        <button type="button" onClick={() => void toggleFullScreen(box.current).catch(() => undefined)} aria-label="Full screen" title="Full screen" className="absolute right-2 top-2 grid h-10 w-10 cursor-pointer place-items-center rounded-full bg-shade/70 text-snow hover:bg-shade"><Maximize2 className="h-[18px] w-[18px]" aria-hidden="true" /></button>
      )}
    </div>
  );
};

/** What the person who shows it sees. Not the picture itself: a screen that shows itself never ends. */
export const SharingNow: React.FC<{ onStop: () => void }> = ({ onStop }) => (
  <div role="status" className="mx-auto mt-3 flex w-full max-w-md shrink-0 items-center gap-3 rounded-2xl bg-white py-2.5 pl-4 pr-2.5 text-black">
    <MonitorUp className="h-5 w-5 shrink-0" aria-hidden="true" />
    <span className="min-w-0 flex-1 text-[14px] font-semibold">You are sharing your screen</span>
    <button type="button" onClick={onStop} className="h-10 shrink-0 cursor-pointer rounded-full bg-red-600 px-4 text-[13.5px] font-semibold text-white hover:bg-red-700">Stop</button>
  </div>
);
