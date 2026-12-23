import { useRef } from 'react';

const HOLD_MS = 420;
const SLIP_PX = 10;

/** The tap that ends a hold lands on whatever has opened under the finger. It must do nothing. */
function dropNextClick(): void {
  const drop = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
    done();
  };
  const done = () => {
    window.removeEventListener('click', drop, true);
    window.removeEventListener('pointerdown', done, true);
  };
  window.addEventListener('click', drop, true);
  window.addEventListener('pointerdown', done, true);
}

/** Holding a finger on something. */
export function useLongPress(run: ((at: DOMRect) => void) | null) {
  const timer = useRef(0);
  const start = useRef({ x: 0, y: 0 });
  const held = useRef(false);
  const stop = () => window.clearTimeout(timer.current);
  if (!run) return {};
  return {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      held.current = false;
      stop();
      if (e.pointerType !== 'touch') return;
      const el = e.currentTarget;
      start.current = { x: e.clientX, y: e.clientY };
      timer.current = window.setTimeout(() => {
        held.current = true;
        dropNextClick();
        navigator.vibrate?.(12);
        run(el.getBoundingClientRect());
      }, HOLD_MS);
    },
    onPointerMove: (e: React.PointerEvent) => Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > SLIP_PX && stop(),
    onPointerUp: stop,
    onPointerCancel: stop,
    onContextMenu: (e: React.MouseEvent) => (held.current || window.matchMedia('(hover: none)').matches) && e.preventDefault(),
  };
}
