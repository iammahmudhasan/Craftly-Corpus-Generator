import React from 'react';
import { Building2, Cpu, HeartHandshake, Lock, Megaphone, Newspaper, ShieldCheck, Wallet, type LucideIcon } from 'lucide-react';
import { UserAvatar } from '../../../components/UserAvatar';
import type { DepartmentId } from '../../../types/database';
import { isDepartment } from '../departments.model';
import type { TeamKey, UnitKey, UnitLead } from '../departments.types';

const ICONS: Record<DepartmentId, LucideIcon> = {
  operations: Building2,
  marketing: Megaphone,
  human_resources: HeartHandshake,
  finance: Wallet,
  public_relations: Newspaper,
  engineering_research: Cpu,
};

export const UnitIcon: React.FC<{ unit: UnitKey; team?: TeamKey | null }> = ({ unit, team }) => {
  const Icon = team ? ShieldCheck : isDepartment(unit) ? ICONS[unit] : Lock;
  return (
    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-zinc-100 text-black">
      <Icon className="h-5 w-5" aria-hidden="true" />
    </span>
  );
};

/** Who leads the unit, or that nobody does yet. */
export const Leads: React.FC<{ leads: UnitLead[] }> = ({ leads }) =>
  leads.length === 0 ? (
    <span className="text-[13px] text-zinc-600">No lead yet</span>
  ) : (
    <span className="flex min-w-0 items-center gap-2">
      <span className="flex shrink-0 -space-x-1.5">
        {leads.slice(0, 3).map((l) => (
          <span key={l.id} className="rounded-full ring-2 ring-white"><UserAvatar name={l.name} avatarUrl={l.avatar_url} size="xs" /></span>
        ))}
      </span>
      <span className="truncate text-[13px] text-zinc-700">{leads[0].name}{leads.length > 1 ? ` and ${leads.length - 1} more` : ''}</span>
    </span>
  );

export const Stats: React.FC<{ items: readonly (readonly [label: string, value: number | string])[] }> = ({ items }) => (
  <dl className="grid auto-cols-fr grid-flow-col divide-x divide-zinc-200 rounded-2xl border border-zinc-200 bg-white py-4">
    {items.map(([label, value]) => (
      <div key={label} className="flex flex-col-reverse justify-end px-2 text-center">
        <dt className="mt-1.5 text-[12px] leading-tight text-zinc-600">{label}</dt>
        <dd className="text-2xl font-bold leading-none tabular-nums text-black">{value}</dd>
      </div>
    ))}
  </dl>
);
