import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { Handbook } from '../handbooks.types';
import { HandbookText } from './HandbookText';

/**
 * The whole book, every part, for the browser's print window ("Save as PDF"). It sits outside the
 * app, and the print style hides everything else (index.css, .handbook-print).
 */
export const HandbookPrint: React.FC<{ book: Handbook; position: string; onDone: () => void }> = ({ book, position, onDone }) => {
  useEffect(() => {
    const done = () => onDone();
    window.addEventListener('afterprint', done);
    const timer = window.setTimeout(() => window.print(), 50);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('afterprint', done);
    };
  }, [onDone]);
  return createPortal(
    <div className="handbook-print">
      <p className="text-[12px] text-zinc-600">Craftly · {position} · {book.updated}</p>
      <h1 className="mt-1 text-[24px] font-bold text-black">{book.title}</h1>
      {book.parts.map((part) => (
        <section key={part.title} className="handbook-print-part mt-6">
          <h2 className="mb-3 text-[20px] font-bold text-black">{part.title}</h2>
          <HandbookText blocks={part.blocks} />
        </section>
      ))}
    </div>,
    document.body,
  );
};
