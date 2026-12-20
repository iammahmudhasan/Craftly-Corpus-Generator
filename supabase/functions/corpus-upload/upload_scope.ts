// Upload-only CLI keys (cli_api_keys.scope = 'upload').
//
// Any contributor may create these keys for themselves. They can upload and
// nothing else: an R12 archive (direct POST or the signed two-step upload)
// and a craftly-task/1 package, plus reports of their own failed uploads and CLI bugs, and the case hashes and intake keys the batch gate and intake_check.py check repeats against. Every other action, every GET included, is
// refused before it runs, so the key reveals no corpus data. corpus-api and
// corpus-cli refuse these keys outright.

export const UPLOAD_ONLY_ACTIONS: ReadonlyArray<string> = [
  '',
  'cli_prepare_signed_upload',
  'cli_commit_signed_upload',
  'task_upload',
  // The CLI reports its own upload failures (network, storage PUT, local checks).
  'upload_diagnostics_report',
  // Contributors file CLI bug reports and read back their own (status, admin note).
  'cli_bug_report',
  'cli_bug_reports_mine',
  // The batch gate's repeat check: case hashes only (sha256 of visible content), no case data.
  'case_hashes',
  'intake_hashes',
];

export const MAX_ACTIVE_UPLOAD_KEYS = 5;

export function isUploadOnlyAction(method: string, action: string): boolean {
  return method === 'POST' && UPLOAD_ONLY_ACTIONS.includes(action);
}

export const UPLOAD_ONLY_FORBIDDEN = {
  code: 'upload_only_key',
  error: 'This CLI key can only upload R12 archives and coding-task packages. Use the website for everything else.',
};
