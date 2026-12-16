import React from 'react';
import { ERROR_TAG_GROUPS } from '../review.constants';
import type { ReviewErrorTag } from '../review.types';

/** Grouped defect-tag chips; required for Needs fix and Reject. */
export const ErrorTagPicker: React.FC<{
  value: readonly ReviewErrorTag[];
  required: boolean;
  onChange: (tags: ReviewErrorTag[]) => void;
}> = ({ value, required, onChange }) => {
  const toggle = (tag: ReviewErrorTag) =>
    onChange(value.includes(tag) ? value.filter((t) => t !== tag) : [...value, tag]);
  return (
    <fieldset>
      <legend className="mb-1.5 flex w-full items-baseline justify-between text-[13px] font-semibold text-black">
        Defects
        <span className="text-[11px] font-normal text-zinc-400">{required ? 'Pick at least one' : 'Optional'}</span>
      </legend>
      <div className="space-y-2">
        {ERROR_TAG_GROUPS.map((group) => (
          <div key={group.label}>
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-zinc-400">{group.label}</p>
            <div className="flex flex-wrap gap-1.5">
              {group.tags.map((t) => {
                const on = value.includes(t.id);
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(t.id)}
                    className={`h-7 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors cursor-pointer ${
                      on ? 'border-rose-600 bg-rose-600 text-white' : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </fieldset>
  );
};
