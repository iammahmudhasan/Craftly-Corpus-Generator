import { useLayoutEffect, useRef } from 'react';
import { hideBoot, showBoot } from './boot.service';

/**
 * Covers the page while `booting`. The word is always written to its end when the page opens and when `insideId`
 * comes into the workspace; every other wait (between two sign-in steps) ends as soon as it can.
 */
export function useBootScreen(booting: boolean, insideId: string | null): void {
  const opened = useRef(false);
  const welcomed = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (booting) return showBoot();
    const welcome = insideId !== null && welcomed.current !== insideId;
    if (welcome) showBoot(); // the last sign-in step may lead straight in
    return hideBoot(welcome || !opened.current, () => {
      opened.current = true;
      welcomed.current = insideId;
    });
  }, [booting, insideId]);
}
