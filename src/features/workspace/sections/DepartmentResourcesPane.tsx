import React from 'react';
import type { DepartmentResourcesPaneProps } from '../departmentSection.types';

export const DepartmentResourcesPane: React.FC<DepartmentResourcesPaneProps> = ({
  departmentId,
  departmentLabel,
  departmentDescription,
  effectiveResource,
  activeResourceLabel,
  activeResourceItems,
  onNavigateSection,
}) => (
  <div className="space-y-5">
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div>
        <h2 className="text-lg font-bold tracking-tight text-black">
          {departmentLabel} · {activeResourceLabel}
        </h2>
        <p className="text-xs text-zinc-500 mt-0.5">{departmentDescription}</p>
      </div>

      {departmentId === 'operations' && effectiveResource === 'projects' && (
        <button
          type="button"
          onClick={() => onNavigateSection('training')}
          className="px-3.5 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer self-start sm:self-auto whitespace-nowrap"
        >
          Open Corpus Generator
        </button>
      )}
    </div>

    <div className="rounded-2xl border border-zinc-200 bg-white divide-y divide-zinc-100">
      {activeResourceItems.length === 0 ? (
        <div className="p-6 text-xs text-zinc-500">
          No {activeResourceLabel.toLowerCase()} records available in your current scope.
        </div>
      ) : (
        activeResourceItems.map((item) => (
          <div
            key={item.id}
            className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
          >
            <div className="min-w-0">
              <p className="text-sm font-bold text-black">{item.title}</p>
              <p className="text-xs text-zinc-500 mt-1 leading-relaxed">{item.summary}</p>
              <p className="text-[11px] text-zinc-400 mt-2">
                Owner: {item.ownerName} · Updated: {item.updatedLabel}
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-md border border-zinc-200 bg-[#FAFAFA] text-[11px] font-semibold text-black self-start sm:self-auto shrink-0">
              {item.status}
            </span>
          </div>
        ))
      )}
    </div>
  </div>
);
