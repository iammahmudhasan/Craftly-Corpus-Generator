import { useEffect, type RefObject } from 'react';

export const MAX_ZOOM = 6;
const TAP_ZOOM = 2.5;
const TAP_MS = 300;
const TAP_PX = 24;

export interface View {
  scale: number;
  x: number;
  y: number;
}
export const WHOLE: View = { scale: 1, x: 0, y: 0 };

const between = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value));

/** Keeps the picture on the screen: it moves only as far as it is larger than its frame. */
export function held(view: View, picture: { w: number; h: number }, frame: { w: number; h: number }): View {
  const scale = Math.min(MAX_ZOOM, Math.max(1, view.scale));
  if (scale === 1) return WHOLE;
  return { scale, x: between(view.x, Math.max(0, (picture.w * scale - frame.w) / 2)), y: between(view.y, Math.max(0, (picture.h * scale - frame.h) / 2)) };
}

/** The view after zooming to `scale` with the point (px, py), measured from the middle of the frame, staying under the finger. */
export function zoomAt(view: View, scale: number, px: number, py: number): View {
  const next = Math.min(MAX_ZOOM, Math.max(1, scale));
  const by = next / view.scale;
  return { scale: next, x: px - (px - view.x) * by, y: py - (py - view.y) * by };
}

/**
 * Two fingers, a double tap or the mouse wheel enlarge a photo or a shared screen, one finger moves it. The
 * page itself does not zoom in chat and meetings (lib/noZoom). `now` always holds the current view; the picture is moved without a render.
 */
export function usePictureZoom(picture: RefObject<HTMLElement | null>, now: { current: View }, ready: boolean): void {
  useEffect(() => {
    const img = picture.current;
    const frame = img?.parentElement;
    if (!ready || !img || !frame) return;
    now.current = WHOLE;
    const fingers = new Map<number, { x: number; y: number }>();
    let tap: { at: number; x: number; y: number } | null = null;
    let moved = false;
    const show = (view: View, smooth = false) => {
      now.current = held(view, { w: img.offsetWidth, h: img.offsetHeight }, { w: frame.clientWidth, h: frame.clientHeight });
      const { scale, x, y } = now.current;
      img.style.transition = smooth ? 'transform 200ms ease-out' : 'none';
      img.style.transform = scale === 1 ? '' : `translate3d(${x}px, ${y}px, 0) scale(${scale})`;
      img.style.cursor = scale === 1 ? 'zoom-in' : 'grab';
    };
    const fromMiddle = (x: number, y: number) => {
      const box = frame.getBoundingClientRect();
      return [x - box.left - box.width / 2, y - box.top - box.height / 2] as const;
    };
    const spread = () => {
      const [a, b] = [...fingers.values()];
      return { far: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    };
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (fingers.size === 2) return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 1) moved = false;
      img.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      const last = fingers.get(e.pointerId);
      if (!last) return;
      const view = now.current;
      if (fingers.size === 2) {
        const before = spread();
        fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const after = spread();
        const [px, py] = fromMiddle(after.x, after.y);
        const grown = zoomAt(view, (view.scale * after.far) / before.far, px, py);
        show({ ...grown, x: grown.x + after.x - before.x, y: grown.y + after.y - before.y });
        moved = true;
        return;
      }
      if (!moved && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 4) return;
      moved = true;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (view.scale > 1) show({ ...view, x: view.x + e.clientX - last.x, y: view.y + e.clientY - last.y });
    };
    const up = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId) || fingers.size || moved || e.type === 'pointercancel') return;
      const again = tap && e.timeStamp - tap.at < TAP_MS && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < TAP_PX;
      tap = again ? null : { at: e.timeStamp, x: e.clientX, y: e.clientY };
      if (again) show(now.current.scale > 1 ? WHOLE : zoomAt(WHOLE, TAP_ZOOM, ...fromMiddle(e.clientX, e.clientY)), true);
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      show(zoomAt(now.current, now.current.scale * Math.exp(-e.deltaY / 400), ...fromMiddle(e.clientX, e.clientY)));
    };
    show(WHOLE);
    img.style.touchAction = 'none';
    img.addEventListener('pointerdown', down);
    img.addEventListener('pointermove', move);
    img.addEventListener('pointerup', up);
    img.addEventListener('pointercancel', up);
    img.addEventListener('wheel', wheel, { passive: false });
    return () => {
      now.current = WHOLE;
      img.removeEventListener('pointerdown', down);
      img.removeEventListener('pointermove', move);
      img.removeEventListener('pointerup', up);
      img.removeEventListener('pointercancel', up);
      img.removeEventListener('wheel', wheel);
    };
  }, [picture, now, ready]);
}
