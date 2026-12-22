import React, { useState } from 'react';
import { Check } from 'lucide-react';
import type { WorkSectionController } from '../../workSection.controller';
import { WorkTodayCard } from '../WorkTodayCard';

/** One button that opens the choice of how somebody works today. It is gone once the day is marked. */
export const AttendanceButton: React.FC<{ ctrl: WorkSectionController; onDark?: boolean }> = ({ ctrl, onDark = false }) => {
  const [choosing, setChoosing] = useState(false);
  if (ctrl.isMarkedToday) return null;
  if (choosing) return <div className="lg:max-w-[440px]"><WorkTodayCard ctrl={ctrl} /></div>;
  return (
    <button
      type="button"
      onClick={() => setChoosing(true)}
      className={`flex h-[52px] w-full cursor-pointer items-center justify-center gap-2 rounded-[14px] px-6 text-[15px] font-semibold transition-colors lg:w-auto ${onDark ? 'bg-white text-black hover:bg-zinc-200' : 'bg-[#09090B] text-white hover:bg-zinc-800'}`}
    >
      {!onDark && <Check className="h-[18px] w-[18px]" aria-hidden="true" />}
      Mark {onDark ? 'my ' : ''}attendance
    </button>
  );
};
