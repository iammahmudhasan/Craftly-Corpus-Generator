// The mark corpus_check.py leaves in manifest.json (docs/decisions/0053): whether the checker ran on exactly these files.
// Shared byte for byte with the edge copy (r12_checker_stamp.ts). It guides people, it guards nothing: the upload rules do that.

/** passed: checked and fine. failed: the checker found problems. changed: edited after the check. missing: no mark. */
export type CheckerState = 'passed' | 'failed' | 'changed' | 'missing';

async function hex(data: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new Uint8Array(data));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** One hash over every file but the manifest; corpus_check.py computes the same. */
export async function filesFingerprint(files: ReadonlyMap<string, Uint8Array>): Promise<string> {
  const lines: string[] = [];
  for (const path of [...files.keys()].filter((p) => p !== 'manifest.json').sort()) lines.push(`${path}\t${await hex(files.get(path)!)}\n`);
  return hex(new TextEncoder().encode(lines.join('')));
}

/** Read it from the ZIP as the member made it, before any repair of ours changes the files. */
export async function readCheckerState(files: ReadonlyMap<string, Uint8Array> | null): Promise<CheckerState> {
  try {
    const manifest = files?.get('manifest.json');
    if (!files || !manifest) return 'missing';
    const stamp = (JSON.parse(new TextDecoder().decode(manifest)) as { checker?: { result?: unknown; files_sha256?: unknown } }).checker;
    if (!stamp || typeof stamp !== 'object' || (stamp.result !== 'pass' && stamp.result !== 'fail')) return 'missing';
    if (stamp.files_sha256 !== (await filesFingerprint(files))) return 'changed';
    return stamp.result === 'pass' ? 'passed' : 'failed';
  } catch {
    return 'missing';
  }
}

const WHY: Record<Exclude<CheckerState, 'passed'>, string> = {
  missing: 'This ZIP was not checked with the current corpus_check.py.',
  failed: 'corpus_check.py found problems in this ZIP, and they were not fixed.',
  changed: 'This ZIP was changed after corpus_check.py had checked it.',
};

/** For somebody who uploads from the command line; null when there is nothing to say. */
export const checkerAdvice = (state: CheckerState): string | null =>
  state === 'passed'
    ? null
    : `${WHY[state]} Download corpus_check.py from the Training page, run "python3 corpus_check.py corpus.zip", fix every line it prints, and upload when it says PASS. It lists all problems at once.`;
