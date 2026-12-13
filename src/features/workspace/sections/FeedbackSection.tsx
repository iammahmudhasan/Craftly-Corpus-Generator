import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  FEEDBACK_KIND_OPTIONS,
  FEEDBACK_STATUS_OPTIONS,
  formatFeedbackStatusLabel,
  getFeedbackStatusBadgeClass,
  isCliBugReport,
} from '../../../lib/workspaceFeedback';
import { getDepartmentDefinition } from '../../../lib/workspaceDepartments';
import type { WorkspaceSectionSharedProps } from '../workspaceFormats';
import { useFeedbackSectionController } from '../feedback.controller';
import { FeedbackCreateForm } from './FeedbackCreateForm';

export interface FeedbackSectionProps extends WorkspaceSectionSharedProps {
  sidebarHeading?: string;
  subtitle?: string;
  realtimeChannel?: string;
  realtimeEventType?: 'postgres_changes';
}

/** Workspace feedback board for bug reports, feature requests, and admin triage. */
export const FeedbackSection: React.FC<FeedbackSectionProps> = ({
  isAdmin,
  displayName,
  roleTitle,
  userId,
  profile,
  sidebarHeading = 'FEEDBACK',
  subtitle = 'Bug reports and feature requests.',
  realtimeChannel = 'workspace_feedback_realtime',
  realtimeEventType = 'postgres_changes',
}) => {
  const {
    canTriage,
    loading,
    activeKind,
    sourceFilter,
    setSourceFilter,
    cliBugCount,
    isCreating,
    setIsCreating,
    draftTitle,
    setDraftTitle,
    draftDescription,
    setDraftDescription,
    draftPriority,
    setDraftPriority,
    submitting,
    feedbackError,
    setFeedbackError,
    updatingStatus,
    adminNoteDraft,
    setAdminNoteDraft,
    kindMeta,
    filteredItems,
    selectedItem,
    canDeleteSelected,
    handleSwitchKind,
    handleOpenCreate,
    handleSelectItem,
    handleSubmit,
    handleUpdateStatus,
    handleDeleteItem,
  } = useFeedbackSectionController({
    isAdmin,
    displayName,
    roleTitle,
    userId,
    profile,
    realtimeChannel,
    realtimeEventType,
  });

  return (
    <div>
      {/* Feedback Page Header */}
      <div className="pb-5 border-b border-zinc-200">
        <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-black leading-tight">
          Feedback
        </h1>
        <p className="mt-1 text-[13px] text-zinc-500">{subtitle}</p>
      </div>

      {/* Two-Column Monochrome Split */}
      <div className="flex flex-col lg:flex-row min-w-0">
        {/* Left Sub-Sidebar */}
        <div className="w-full lg:w-[248px] shrink-0 border-b lg:border-b-0 lg:border-r border-zinc-200 py-5 lg:pr-5 space-y-6">
          <div>
            <p className="px-1 mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
              {sidebarHeading}
            </p>
            <div className="space-y-1">
              {FEEDBACK_KIND_OPTIONS.map((option) => {
                const isSelected = activeKind === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => handleSwitchKind(option.id)}
                    className={`w-full text-left px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#09090B] text-white'
                        : 'text-zinc-700 hover:text-black hover:bg-zinc-100'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-5 border-t border-zinc-100">
            <div className="flex items-center justify-between px-1 mb-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                {kindMeta.listHeading}
              </p>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-zinc-500 tabular-nums">
                  {filteredItems.length}
                </span>
                <button
                  type="button"
                  onClick={handleOpenCreate}
                  title={`New ${kindMeta.label}`}
                  aria-label={`Create ${kindMeta.label}`}
                  className="text-zinc-500 hover:text-black transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {activeKind === 'bug_report' && (
              <div className="flex items-center gap-1 px-1 mb-2.5">
                <button
                  type="button"
                  onClick={() => setSourceFilter('all')}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-medium border transition-colors cursor-pointer ${
                    sourceFilter === 'all'
                      ? 'bg-[#09090B] text-white border-black'
                      : 'bg-white text-zinc-600 border-zinc-200 hover:border-black'
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setSourceFilter('cli')}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-medium border transition-colors cursor-pointer tabular-nums ${
                    sourceFilter === 'cli'
                      ? 'bg-[#09090B] text-white border-black'
                      : 'bg-white text-zinc-600 border-zinc-200 hover:border-black'
                  }`}
                >
                  CLI ({cliBugCount})
                </button>
              </div>
            )}

            <div className="max-h-[380px] overflow-y-auto space-y-0.5 pr-1">
              {loading && filteredItems.length === 0 ? (
                <p className="px-2 py-2 text-xs text-zinc-400">Loading...</p>
              ) : filteredItems.length === 0 ? (
                <p className="px-2 py-2 text-xs text-zinc-400">
                  No {kindMeta.pluralTitle.toLowerCase()} yet. Click + to submit one.
                </p>
              ) : (
                filteredItems.map((item) => {
                  const isSelected = !isCreating && selectedItem?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectItem(item.id)}
                      title={item.title}
                      className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium truncate transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#09090B] text-white'
                          : 'text-zinc-700 hover:text-black hover:bg-zinc-100'
                      }`}
                    >
                      {item.title}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Right Detail / Create Pane */}
        <div className="flex-1 min-w-0 py-6 lg:pl-8">
          {isCreating ? (
            <FeedbackCreateForm
              activeKind={activeKind}
              heading={kindMeta.createHeading}
              submitLabel={kindMeta.submitLabel}
              draftTitle={draftTitle}
              setDraftTitle={setDraftTitle}
              draftDescription={draftDescription}
              setDraftDescription={setDraftDescription}
              draftPriority={draftPriority}
              setDraftPriority={setDraftPriority}
              submitting={submitting}
              feedbackError={feedbackError}
              onSubmit={(e) => void handleSubmit(e)}
              onCancel={() => {
                setIsCreating(false);
                setFeedbackError(null);
              }}
            />
          ) : selectedItem ? (
            <div className="max-w-3xl space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-xl sm:text-[22px] font-bold tracking-tight text-black leading-snug">
                    {selectedItem.title}
                  </h2>
                  <p className="mt-1.5 text-xs text-zinc-500">
                    {selectedItem.submitter_name} · {selectedItem.submitter_role_title} ·{' '}
                    {getDepartmentDefinition(selectedItem.department_id).label} ·{' '}
                    <span className="tabular-nums">
                      {new Date(selectedItem.created_at).toLocaleString()}
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {isCliBugReport(selectedItem) && (
                    <span className="px-2 py-1 rounded-md bg-zinc-100 border border-zinc-300 text-[10px] font-mono font-semibold text-black">
                      CORPUS CLI
                    </span>
                  )}
                  <span className="px-2.5 py-1 rounded-md border border-zinc-200 bg-[#FAFAFA] text-[11px] font-medium text-zinc-700 capitalize">
                    {selectedItem.priority}
                  </span>
                  <span
                    className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold ${getFeedbackStatusBadgeClass(
                      selectedItem.status
                    )}`}
                  >
                    {formatFeedbackStatusLabel(selectedItem.status)}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-zinc-200 bg-white p-5">
                <p className="text-xs sm:text-[13px] text-zinc-800 leading-relaxed whitespace-pre-wrap">
                  {selectedItem.description || 'No additional description provided.'}
                </p>
              </div>

              {selectedItem.admin_note && !canTriage && (
                <div className="rounded-xl border border-zinc-200 bg-[#FAFAFA] p-4">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                    REVIEW NOTE
                  </p>
                  <p className="mt-1 text-xs text-zinc-800 leading-relaxed">
                    {selectedItem.admin_note}
                  </p>
                </div>
              )}

              {canTriage && (
                <div className="rounded-xl border border-zinc-200 bg-[#FAFAFA] p-5 space-y-4">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400 mb-2">
                      UPDATE STATUS
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {FEEDBACK_STATUS_OPTIONS.map((opt) => {
                        const isActiveStatus = selectedItem.status === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={updatingStatus}
                            onClick={() => void handleUpdateStatus(selectedItem, opt.id)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
                              isActiveStatus
                                ? 'bg-[#09090B] text-white border-black'
                                : 'bg-white text-zinc-700 border-zinc-200 hover:border-black'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="feedback-admin-note"
                      className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400 mb-1.5"
                    >
                      RESOLUTION NOTE
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        id="feedback-admin-note"
                        type="text"
                        value={adminNoteDraft}
                        onChange={(e) => setAdminNoteDraft(e.target.value)}
                        placeholder="Add status note for submitter..."
                        className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-zinc-200 bg-white text-xs text-black placeholder:text-zinc-400 focus:outline-none focus:border-black"
                      />
                      <button
                        type="button"
                        disabled={updatingStatus}
                        onClick={() =>
                          void handleUpdateStatus(selectedItem, selectedItem.status, adminNoteDraft)
                        }
                        className="px-3.5 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        Save Note
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {feedbackError && <p className="text-xs text-black font-medium">{feedbackError}</p>}

              {canDeleteSelected && (
                <div>
                  <button
                    type="button"
                    disabled={updatingStatus}
                    onClick={() => void handleDeleteItem(selectedItem)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 bg-white hover:border-black text-xs font-medium text-zinc-600 hover:text-black transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="pt-8 sm:pt-12">
              <h2 className="text-xl sm:text-[22px] font-bold tracking-tight text-black">
                {kindMeta.pluralTitle}
              </h2>
              <p className="mt-1.5 text-xs text-zinc-500">{kindMeta.emptyPrompt}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
