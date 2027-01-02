import React from 'react';
import { UserAvatar } from '../../../components/UserAvatar';
import { BRANCHES } from '../people.constants';
import { holdersOf, moreHolders, workAreasOf } from '../people.model';
import type { OrgBranch, OrgChart, OrgPerson, OrgPosition } from '../people.types';

const Holders: React.FC<{ people: OrgPerson[]; empty?: string; more?: number }> = ({ people, empty = 'Open', more = 0 }) =>
  people.length === 0 ? (
    <span className="text-[13px] text-zinc-500">{empty}</span>
  ) : (
    <span className="flex flex-col gap-1.5">
      {people.map((p) => (
        <span key={p.id} className="flex min-w-0 items-center gap-2">
          <UserAvatar name={p.name} avatarUrl={p.avatar_url} size="xs" />
          <span className="min-w-0 break-words text-[13px] font-medium text-black">{p.name}{p.intern && <span className="font-normal text-zinc-600">, intern</span>}</span>
        </span>
      ))}
      {more > 0 && <span className="text-[13px] text-zinc-600">and {more} more</span>}
    </span>
  );

export const Row: React.FC<{ title: string; people: OrgPerson[]; empty?: string; more?: number; inner?: boolean }> = ({ title, people, empty, more, inner = false }) => (
  <li className={`grid grid-cols-2 items-start gap-4 px-4 sm:px-5 ${inner ? 'py-2' : 'py-2.5'}`}>
    <span className={`text-[13px] text-zinc-700 ${inner ? 'border-l-2 border-zinc-200 pl-3' : ''}`}>{title}</span>
    <Holders people={people} empty={empty} more={more} />
  </li>
);

/** One position on one side. Where its people do different work, every area of work has a line of its own (docs/decisions/0088). */
export const PositionRows: React.FC<{ chart: OrgChart; position: OrgPosition; branch: OrgBranch }> = ({ chart, position, branch }) => {
  const areas = workAreasOf(chart, position.key);
  const here = holdersOf(chart, position.key, branch);
  const more = moreHolders(chart, position.key, branch);
  if (areas.length === 0) return <Row title={position.title} people={here} more={more} />;
  const other = BRANCHES.find((b) => b.id !== branch)!;
  const undecided = here.filter((p) => !areas.some((a) => a.key === p.area_key));
  return (
    <li>
      <p className="px-4 pb-1 pt-3 text-[13px] font-medium text-black sm:px-5">{position.title}</p>
      <ul>
        {areas.map((a) => {
          const elsewhere = chart.people.some((p) => p.area_key === a.key && p.branch === other.id);
          return <Row key={a.key} inner title={a.title} people={here.filter((p) => p.area_key === a.key)} empty={elsewhere ? `On the ${other.label.toLowerCase()} side` : 'Open'} />;
        })}
        {(undecided.length > 0 || more > 0) && <Row inner title="Area of work not chosen yet" people={undecided} more={more} />}
      </ul>
    </li>
  );
};
