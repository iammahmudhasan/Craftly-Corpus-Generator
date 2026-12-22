// Node-safe barrel for the department names and access helpers;
// do not import React or browser-only services here (bundled directly by esbuild verification).
export { CANONICAL_DEPARTMENTS } from '../features/workspace/departments.constants';
export {
  getDepartmentDefinition,
  isCeoPosition,
  normalizeDepartmentId,
  resolveDepartmentAccess,
  unitLabel,
} from '../features/workspace/departments.model';
export type { DepartmentAccessPolicy, DepartmentDefinition, DepartmentId } from '../features/workspace/departments.types';
