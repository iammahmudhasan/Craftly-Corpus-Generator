// Back-compat Node-safe re-export barrel; implementation lives in src/features/r12/
export {
  R12_FORMAT_VERSION,
  R12_MAX_CASES,
  R12_MIN_CASES,
  R12_STANDARD_TOOLS,
  R12_VALID_CHECK_TYPES,
  R12_VALID_EXHIBIT_KINDS,
  R12_VALID_LANGUAGES,
  R12_VALID_ROLES,
  R12_VALID_TASKS,
  repairR12CrlfArchiveBytes,
  sanitizeAttributionJsonValue,
  sanitizeAttributionText,
  sanitizeR12AttributionArchiveBytes,
  validateR12ArchiveBytes,
} from '../features/r12';
export type { R12Summary, R12ValidationResult } from '../features/r12';
