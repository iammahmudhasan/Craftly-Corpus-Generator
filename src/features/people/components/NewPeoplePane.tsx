import React from 'react';
import { SignupRequestsPanel } from '../../signups';
import type { usePeople } from '../people.controller';
import type { MemberRow } from '../people.types';
import { PeopleRows } from './PeopleRows';

/** Everyone who still needs something: approval first, then a position (earlier contributors too). */
export const NewPeoplePane: React.FC<{
  signupsMarker: string;
  unplaced: ReturnType<typeof usePeople>;
  onOpen: (member: MemberRow) => void;
  onDecided: () => void;
}> = ({ signupsMarker, unplaced, onOpen, onDecided }) => (
  <div className="space-y-10">
    <SignupRequestsPanel marker={signupsMarker} onDecided={onDecided} />
    <section aria-label="No position yet">
      <h2 className="text-[15px] font-bold text-black">
        No position yet {unplaced.page && <span className="font-medium tabular-nums text-zinc-600">{unplaced.page.total}</span>}
      </h2>
      <p className="mt-0.5 text-[13px] text-zinc-600">They have joined, earlier contributors included. Open a person to give them a position.</p>
      {unplaced.error && <p role="alert" className="mt-4 text-[13px] text-red-600">{unplaced.error}</p>}
      {unplaced.page?.total === 0 && <p className="mt-4 text-[13px] text-zinc-600">Everyone has a position.</p>}
      <PeopleRows people={unplaced} onOpen={onOpen} />
    </section>
  </div>
);
