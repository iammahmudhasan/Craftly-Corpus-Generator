import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ConductScreen } from './ConductScreen';

/** The signing page as members will get it, for the CEO to look at before publishing. Nothing is saved. */
export const ConductPreview: React.FC<{ title: string; body: string; onClose: () => void }> = ({ title, body, onClose }) => {
  useEffect(() => {
    // Escape also closes the contents sheet; that press must not close the preview under it.
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('dialog[open]') && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <ConductScreen userId="" status={{ required: true, version: null, title, body }} onSigned={onClose} onLeave={onClose} preview />,
    document.body
  );
};
