/**
 * Source text of the corpus-upload edge function for static checks.
 * index.ts was split into modules; the checks read the router together with
 * the modules moved out of it, so they see the same code as before the split.
 */
import fs from 'node:fs';
import path from 'node:path';

export const CORPUS_UPLOAD_SPLIT_MODULES = [
  'index.ts',
  'upload_http.ts',
  'caller_auth.ts',
  'storage_inventory.ts',
  'index_reconcile_slice.ts',
  'contributors_summary.ts',
  'status_adapters.ts',
  'storage_adapters.ts',
  'cli_keys_adapter.ts',
  'route_context.ts',
  'audit_reference_route.ts',
  'generation_plan_route.ts',
  'cli_routes.ts',
  'status_routes.ts',
  'maintenance_routes.ts',
  'serial_finalize_route.ts',
  'serial_finalize_batch_route.ts',
  'api_zip_body.ts',
  'upload_size.ts',
  'api_zip_screen.ts',
  'api_zip_publish.ts',
  'direct_r2_copy.ts',
  'directory_routes.ts',
  'storage_ops_routes.ts',
];

export function readCorpusUploadSource() {
  return CORPUS_UPLOAD_SPLIT_MODULES
    .map((f) => fs.readFileSync(path.resolve('supabase/functions/corpus-upload', f), 'utf8'))
    .join('\n');
}
