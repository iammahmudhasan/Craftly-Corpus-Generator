import React, { useRef, useState } from 'react';
import { Flag } from 'lucide-react';
import { segmentByHighlights } from '../review.model';
import type { ReviewHighlight } from '../review.types';

interface HighlightableTextProps {
  text: string;
  messageIndex: number;
  highlights: readonly ReviewHighlight[];
  onFlag?: (messageIndex: number, quote: string) => void;
  className?: string;
}

/** Text with flagged passages marked; selecting text offers a "Flag passage" button. */
export const HighlightableText: React.FC<HighlightableTextProps> = ({ text, messageIndex, highlights, onFlag, className }) => {
  const ref = useRef<HTMLParagraphElement>(null);
  const [pending, setPending] = useState<string | null>(null);
  const segments = segmentByHighlights(text, highlights, messageIndex);

  const readSelection = () => {
    if (!onFlag) return;
    const sel = window.getSelection();
    const el = ref.current;
    if (!sel || sel.isCollapsed || !el || !sel.anchorNode || !sel.focusNode) return setPending(null);
    if (!el.contains(sel.anchorNode) || !el.contains(sel.focusNode)) return setPending(null);
    const quote = sel.toString().trim();
    setPending(quote && text.includes(quote) ? quote : null);
  };

  return (
    <div className="relative">
      <p ref={ref} className={className} onMouseUp={readSelection} onTouchEnd={() => window.setTimeout(readSelection, 0)} onKeyUp={readSelection}>
        {segments.map((seg, i) =>
          seg.mark < 0 ? (
            <React.Fragment key={i}>{seg.text}</React.Fragment>
          ) : (
            <mark key={i} className="rounded-sm bg-amber-200/70 px-0.5 text-inherit" title={highlights[seg.mark]?.note || 'Flagged'}>
              {seg.text}
              <sup className="ml-0.5 text-[9px] font-bold text-amber-800">{seg.mark + 1}</sup>
            </mark>
          )
        )}
      </p>
      {pending && onFlag && (
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onFlag(messageIndex, pending);
            setPending(null);
            window.getSelection()?.removeAllRanges();
          }}
          className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-lg bg-amber-500 px-3 text-[12px] font-semibold text-white shadow-sm cursor-pointer"
        >
          <Flag className="h-3.5 w-3.5" /> Flag passage
        </button>
      )}
    </div>
  );
};
