import React from 'react';
import { Search } from 'lucide-react';
import type { DepartmentSidebarProps } from '../departmentSection.types';

export const DepartmentSidebar: React.FC<DepartmentSidebarProps> = ({
  departmentsHeading,
  access,
  effectiveDepartmentId,
  activeDeptLabel,
  resourcesHeading,
  effectiveResource,
  memberSearchOpen,
  memberSearchQuery,
  filteredMembers,
  selectedMemberId,
  onSelectDepartment,
  onSelectResource,
  onToggleMemberSearch,
  onMemberSearchQueryChange,
  onSelectMember,
}) => (
  <div className="w-full lg:w-[248px] shrink-0 border-b lg:border-b-0 lg:border-r border-zinc-200 py-5 lg:pr-5 space-y-6">
    <div>
      <p className="px-1 mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
        {departmentsHeading}
      </p>
      <div className="space-y-1">
        {access.visibleDepartments.map((dept) => {
          const isSelected = effectiveDepartmentId === dept.id;
          return (
            <button
              key={dept.id}
              type="button"
              onClick={() => {
                if (access.canAccessDepartment(dept.id)) {
                  onSelectDepartment(dept.id);
                }
              }}
              className={`w-full text-left px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-[#09090B] text-white'
                  : 'text-zinc-700 hover:text-black hover:bg-zinc-100'
              }`}
            >
              {dept.label}
            </button>
          );
        })}
      </div>
      {!access.canAccessAllDepartments && (
        <p className="px-1 mt-2 text-[11px] text-zinc-400 leading-snug">
          Scoped to assigned department ({activeDeptLabel}).
        </p>
      )}
    </div>

    <div className="pt-5 border-t border-zinc-100">
      <p className="px-1 mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
        {resourcesHeading}
      </p>
      <div className="space-y-1">
        {access.allowedResourceTabs.map((tab) => {
          const isSelected = effectiveResource === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectResource(tab.id)}
              className={`w-full text-left px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-[#09090B] text-white'
                  : 'text-zinc-700 hover:text-black hover:bg-zinc-100'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
    </div>

    {effectiveResource === 'members' && (
      <div className="pt-5 border-t border-zinc-100">
        <div className="flex items-center justify-between px-1 mb-2">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
            MEMBERS
          </p>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-zinc-500 tabular-nums">{filteredMembers.length}</span>
            <button
              type="button"
              onClick={onToggleMemberSearch}
              title="Search department members"
              aria-label="Search department members"
              className="text-zinc-500 hover:text-black transition-colors cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {memberSearchOpen && (
          <div className="mb-2">
            <input
              type="text"
              value={memberSearchQuery}
              onChange={(e) => onMemberSearchQueryChange(e.target.value)}
              placeholder="Filter members..."
              className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs text-black placeholder:text-zinc-400 focus:outline-none focus:border-black"
            />
          </div>
        )}

        <div className="max-h-[220px] overflow-y-auto space-y-0.5 pr-1">
          {filteredMembers.length === 0 ? (
            <p className="px-2 py-2 text-xs text-zinc-400">No matching members.</p>
          ) : (
            filteredMembers.map((member) => {
              const isActive = effectiveResource === 'members' && selectedMemberId === member.id;
              return (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => onSelectMember(member.id)}
                  className={`w-full text-left px-3.5 py-2 rounded-lg text-xs font-medium transition-colors truncate cursor-pointer ${
                    isActive
                      ? 'bg-[#09090B] text-white'
                      : 'text-zinc-700 hover:text-black hover:bg-zinc-100'
                  }`}
                >
                  {member.name}
                </button>
              );
            })
          )}
        </div>
      </div>
    )}
  </div>
);
