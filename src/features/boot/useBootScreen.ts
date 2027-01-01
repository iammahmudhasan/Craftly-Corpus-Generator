import { useLayoutEffect } from 'react';
import { hideBoot, showBoot } from './boot.service';

/** Covers the page while `booting`. */
export function useBootScreen(booting: boolean): void {
  useLayoutEffect(() => (booting ? showBoot() : hideBoot()), [booting]);
}
