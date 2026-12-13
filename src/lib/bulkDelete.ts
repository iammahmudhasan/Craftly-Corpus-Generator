// Back-compat re-export barrel; implementation lives in src/features/uploads/
export {
  DELETE_BATCH_SIZE,
  EMPTY_OVERSIGHT_SUMMARY,
  MAX_BULK_SELECT_MATCHING,
  MAX_DOWNLOAD_ALL_ARCHIVES,
  SERVER_PAGE_SIZE,
} from '../features/uploads/uploads.constants';
export {
  chunkIds,
  computePaginatedSerialMap,
  computeSequentialSerialMap,
  filterUploadsForTable,
  formatGlobalSerialFilename,
  groupContributorsByRole,
  isAdminContributor,
  matchesStatusFilter,
  matchesUploadViewScope,
  resolveArchiveDisplayInfo,
  sortUploadsForDisplay,
} from '../features/uploads/uploadsTable.model';
export {
  areAllVisibleSelected,
  clearSelection,
  countVisibleSelected,
  deselectAllVisible,
  getVisibleSelectionStats,
  selectAllVisible,
  toggleSelectAllVisible,
  toggleSingleSelection,
} from '../features/uploads/uploadsSelection.model';
export {
  runChunkedDelete,
  runChunkedQualityAction,
  runChunkedTrainingAction,
  runChunkedTrashAction,
} from '../features/uploads/uploadsBatch.service';
export type {
  ArchiveDisplayInfo,
  ChunkedDeleteProgress,
  ContributorSummary,
  DeleteBatchApiResponse,
  GroupedContributors,
  OversightSummary,
  QualityStatusBatchApiResponse,
  TrainingStatusBatchApiResponse,
  TrashBatchApiResponse,
  UploadFilterCriteria,
  UploadSortOrder,
  UploadViewScope,
  VisibleSelectionStats,
} from '../features/uploads/uploads.types';
