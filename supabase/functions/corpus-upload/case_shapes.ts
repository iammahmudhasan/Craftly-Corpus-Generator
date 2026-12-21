// Templated-work check at upload (ADR 0019): the screen computes shape keys per case and the
// database compares them with every stored archive (case_shape_refusal in the case_shapes
// migration). The keys travel in r12_summary.shape_keys; a trigger moves them out of the row.
import type { R12Summary } from './r12_worker.ts';

/** The refusal text, or null. A failed check is logged and lets the upload through: the server screen repeats it. */
// deno-lint-ignore no-explicit-any
export async function caseShapeRefusal(admin: any, summary: R12Summary | undefined, uploaderId: string): Promise<string | null> {
  if (!summary?.shape_keys) return null;
  const { data, error } = await admin.rpc('case_shape_refusal', { p_keys: summary.shape_keys, p_uploader: uploaderId });
  if (error) {
    console.error('[corpus-upload] case_shape_refusal failed:', error.message);
    return null;
  }
  return typeof data === 'string' && data ? data : null;
}

/** The summary without the keys, for receipts and responses. */
export function publicSummary(summary: R12Summary): R12Summary {
  const { shape_keys: _keys, ...rest } = summary;
  return rest;
}

export const TEMPLATED_CODE = 'templated_cases';
export const TEMPLATED_NEXT_ACTION =
  'Replace the repeated cases with new ones written from different pages. Changing names or numbers does not help: the check ignores numbers and compares the wording.';
