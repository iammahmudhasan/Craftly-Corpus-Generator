import React from 'react';
import type { LucideIcon } from 'lucide-react';

/** Shared looks of the redesigned pages (Work, Department). */
export const FIELD =
  'w-full rounded-xl border border-zinc-300 bg-white px-4 text-base text-black placeholder:text-zinc-500 transition-colors focus:border-black focus:outline-none sm:text-sm';
export const PRIMARY =
  'inline-flex h-12 w-full cursor-pointer items-center justify-center rounded-xl bg-[#09090B] px-5 text-sm font-semibold text-white transition-colors hover:bg-zinc-800 disabled:cursor-default disabled:opacity-50';
export const SMALL_DARK =
  'inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#09090B] px-4 text-[13px] font-semibold text-white hover:bg-zinc-800 disabled:cursor-default disabled:opacity-50';
export const SMALL_LIGHT =
  'inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-4 text-[13px] font-medium text-black hover:border-black disabled:cursor-default disabled:opacity-50';
export const TEXT_BUTTON = 'h-9 cursor-pointer text-[13px] font-medium text-black underline underline-offset-4 disabled:opacity-50';

export const Banner: React.FC<{ banner: { kind: 'ok' | 'err'; text: string } | null; children?: React.ReactNode }> = ({ banner, children }) =>
  banner && (
    <div
      role={banner.kind === 'err' ? 'alert' : 'status'}
      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl px-4 py-3 text-[13px] leading-relaxed ${
        banner.kind === 'err' ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-900'
      }`}
    >
      <span>{banner.text}</span>
      {children}
    </div>
  );

export const Empty: React.FC<{ icon: LucideIcon; title: string; text: string; children?: React.ReactNode }> = ({ icon: Icon, title, text, children }) => (
  <div className="flex flex-col items-center rounded-2xl border border-dashed border-zinc-300 px-6 py-10 text-center">
    <Icon className="h-6 w-6 text-zinc-500" aria-hidden="true" />
    <p className="mt-3 text-sm font-semibold text-black">{title}</p>
    <p className="mt-1 max-w-[320px] text-[13px] leading-relaxed text-zinc-600">{text}</p>
    {children && <div className="mt-4">{children}</div>}
  </div>
);

export interface SegmentTab<T extends string> {
  id: T;
  label: string;
  icon: LucideIcon;
  count?: number;
}

/** The tabs of a page: icon over label on a phone, side by side from there on. The panel has the id `<name>-panel`. */
export function SegmentTabs<T extends string>({ name, label, tabs, active, onSelect }: { name: string; label: string; tabs: SegmentTab<T>[]; active: T; onSelect: (id: T) => void }) {
  return (
    <div role="tablist" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-1 rounded-2xl bg-zinc-100 p-1">
      {tabs.map(({ id, label: text, icon: Icon, count = 0 }) => {
        const on = active === id;
        return (
          <button
            key={id}
            id={`${name}-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={`${name}-panel`}
            onClick={() => onSelect(id)}
            className={`relative flex min-w-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl py-2.5 text-[11px] font-medium transition-colors sm:h-11 sm:flex-row sm:gap-2 sm:py-0 sm:text-[13px] ${on ? 'bg-[#09090B] text-white' : 'text-zinc-700 hover:text-black'}`}
          >
            <Icon className="h-[18px] w-[18px] shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
            {text}
            {count > 0 && (
              <span className="absolute right-1.5 top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-red-600 px-1 text-[11px] font-semibold tabular-nums text-white sm:static" aria-label={`${count} waiting`}>
                {count > 99 ? '99+' : count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
