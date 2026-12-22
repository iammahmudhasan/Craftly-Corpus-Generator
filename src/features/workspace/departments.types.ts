import type { DepartmentId } from '../../types/database';

export type { DepartmentId };

export interface DepartmentDefinition {
  id: DepartmentId;
  label: string;
}

/** Who the viewer is, for what the page offers. What they may really read or change is decided by the database. */
export interface DepartmentAccessPolicy {
  isCeo: boolean;
  assignedDepartment: DepartmentId;
  positionTitle: string;
}
