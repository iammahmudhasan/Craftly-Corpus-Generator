import type { VisibleSelectionStats } from './uploads.types';

/**
 * Computes both selected count among visible IDs and whether all visible IDs are selected
 * in a single pass with an O(1) short-circuit when the selection set is empty.
 */
export function getVisibleSelectionStats(
  selectedIds: Set<string>,
  visibleIds: string[]
): VisibleSelectionStats {
  const totalVisible = visibleIds.length;
  if (totalVisible === 0 || selectedIds.size === 0) {
    return { visibleSelectedCount: 0, allVisibleSelected: false };
  }

  let visibleSelectedCount = 0;
  for (let i = 0; i < totalVisible; i++) {
    if (selectedIds.has(visibleIds[i])) {
      visibleSelectedCount += 1;
    }
  }

  return {
    visibleSelectedCount,
    allVisibleSelected: visibleSelectedCount === totalVisible,
  };
}

/** Returns true when every ID in `visibleIds` is currently selected. */
export function areAllVisibleSelected(selectedIds: Set<string>, visibleIds: string[]): boolean {
  if (visibleIds.length === 0 || selectedIds.size < visibleIds.length) return false;
  for (let i = 0; i < visibleIds.length; i++) {
    if (!selectedIds.has(visibleIds[i])) return false;
  }
  return true;
}

/** Counts how many visible row IDs are present in `selectedIds`. */
export function countVisibleSelected(selectedIds: Set<string>, visibleIds: string[]): number {
  if (visibleIds.length === 0 || selectedIds.size === 0) return 0;
  let count = 0;
  for (let i = 0; i < visibleIds.length; i++) {
    if (selectedIds.has(visibleIds[i])) count += 1;
  }
  return count;
}

/** Returns a new selection set with `id` toggled. */
export function toggleSingleSelection(selectedIds: Set<string>, id: string): Set<string> {
  const next = new Set(selectedIds);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  return next;
}

/** Adds all `visibleIds` to the selection set without mutating if already selected. */
export function selectAllVisible(
  selectedIds: Set<string>,
  visibleIds: string[]
): Set<string> {
  if (visibleIds.length === 0) return selectedIds;
  if (selectedIds.size === 0) {
    return new Set(visibleIds);
  }

  let next: Set<string> | null = null;
  for (let i = 0; i < visibleIds.length; i++) {
    const id = visibleIds[i];
    if (!selectedIds.has(id)) {
      if (!next) next = new Set(selectedIds);
      next.add(id);
    }
  }
  return next ?? selectedIds;
}

/** Removes all `visibleIds` from `selectedIds` in O(visibleIds) time. */
export function deselectAllVisible(
  selectedIds: Set<string>,
  visibleIds: string[]
): Set<string> {
  if (selectedIds.size === 0 || visibleIds.length === 0) return selectedIds;

  if (visibleIds.length >= selectedIds.size) {
    let matchedCount = 0;
    let firstMatched = false;
    for (let i = 0; i < visibleIds.length; i++) {
      if (selectedIds.has(visibleIds[i])) {
        matchedCount += 1;
        firstMatched = true;
      }
    }
    if (!firstMatched) return selectedIds;
    if (matchedCount === selectedIds.size) return new Set();
  }

  let next: Set<string> | null = null;
  for (let i = 0; i < visibleIds.length; i++) {
    const id = visibleIds[i];
    if (selectedIds.has(id)) {
      if (!next) next = new Set(selectedIds);
      next.delete(id);
    }
  }
  return next ?? selectedIds;
}

/** Returns an empty Set (reusing empty reference if already empty). */
export function clearSelection(selectedIds: Set<string>): Set<string> {
  return selectedIds.size === 0 ? selectedIds : new Set();
}

/** Toggles all visible rows between selected and deselected. */
export function toggleSelectAllVisible(
  selectedIds: Set<string>,
  visibleIds: string[]
): Set<string> {
  if (visibleIds.length === 0) return selectedIds;
  if (areAllVisibleSelected(selectedIds, visibleIds)) {
    return deselectAllVisible(selectedIds, visibleIds);
  }
  return selectAllVisible(selectedIds, visibleIds);
}
