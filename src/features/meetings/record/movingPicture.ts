/** The newest picture of a track, to draw it. */
export interface Moving {
  draw: (paint: (picture: CanvasImageSource, width: number, height: number) => void) => boolean;
  close: () => void;
}
interface Frames {
  readable: ReadableStream<VideoFrame>;
}
type FramesOf = new (from: { track: MediaStreamTrack }) => Frames;

/** Frame by frame, also while the page is behind another one (Chrome, Edge). */
function byFrames(Processor: FramesOf, track: MediaStreamTrack): Moving {
  const reader = new Processor({ track }).readable.getReader();
  let last: VideoFrame | null = null;
  let over = false;
  void (async () => {
    while (!over) {
      const { value, done } = await reader.read();
      if (done || !value) break;
      last?.close();
      last = value;
      if (over) value.close();
    }
  })().catch(() => undefined);
  return {
    draw: (paint) => {
      if (!last || over) return false;
      paint(last, last.displayWidth, last.displayHeight);
      return true;
    },
    close: () => {
      over = true;
      last?.close();
      last = null;
      void reader.cancel().catch(() => undefined);
    },
  };
}

/** Through a video element, which has to be on the page, one pixel large. */
function byElement(track: MediaStreamTrack): Moving {
  const el = document.createElement('video');
  el.muted = true;
  el.playsInline = true;
  el.autoplay = true;
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
  el.srcObject = new MediaStream([track]);
  document.body.append(el);
  void el.play().catch(() => undefined);
  return {
    draw: (paint) => {
      if (el.readyState < 2 || !el.videoWidth) return false;
      paint(el, el.videoWidth, el.videoHeight);
      return true;
    },
    close: () => {
      el.srcObject = null;
      el.remove();
    },
  };
}

export function movingPicture(track: MediaStreamTrack): Moving {
  const Processor = (window as unknown as { MediaStreamTrackProcessor?: FramesOf }).MediaStreamTrackProcessor;
  return Processor ? byFrames(Processor, track) : byElement(track);
}
