import { archiveStorage } from '../_shared/archive_storage.ts';
import { unwrapR12Members } from './r12_worker.ts';
import { IntakeError, readZipMembers, sha256Hex } from './static_worker.ts';
import { captureServerUploadFailure } from './upload_diagnostics.ts';

/**
 * The check of uploads from before the server looked at every upload (docs/decisions/0084). Not the rules of today: most
 * of those came later, and nine out of ten would break one. It asks what was always true of an honest upload: the file is
 * the one that was recorded, the ZIP can be opened safely, the cases can be read, and nothing in it is a program of an
 * operating system. Throws an IntakeError, or gives back the SHA-256.
 */
const MAX_BYTES = 32 * 1024 * 1024;

/** Windows, Linux and macOS programs, by their first bytes. */
function isNativeProgram(b: Uint8Array): boolean {
  if (b[0] === 0x4d && b[1] === 0x5a) return b.length > 64 && b.indexOf(0) !== -1;
  const four = ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
  return b.length > 64 && [0x7f454c46, 0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe].includes(four);
}

function readObject(text: string, where: string): void {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new IntakeError(`${where} is not valid JSON`);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new IntakeError(`${where} is not an object`);
}

export async function checkOldUpload(bytes: Uint8Array<ArrayBuffer>, recordedSha: string | null): Promise<string> {
  const sha = await sha256Hex(bytes);
  if (recordedSha && recordedSha.toLowerCase() !== sha) throw new IntakeError('the stored SHA-256 does not match the archive');
  const { members } = await readZipMembers(bytes, MAX_BYTES, { requireV21Roots: false })
    .then((zip) => unwrapR12Members(zip.members))
    .catch((err) => {
      throw err instanceof IntakeError ? err : new IntakeError(`the ZIP cannot be opened: ${err instanceof Error ? err.message : err}`);
    });
  const text = (name: string): string => {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(members.get(name)!);
    } catch {
      throw new IntakeError(`${name} is not UTF-8 text`);
    }
  };
  const manifest = ['manifest.json', 'MANIFEST.json'].find((n) => members.has(n));
  const cases = ['cases.jsonl', 'CASES.jsonl'].find((n) => members.has(n));
  if (!manifest || !cases) throw new IntakeError('the archive has no manifest or no cases');
  readObject(text(manifest), manifest);
  const lines = text(cases).split('\n').filter((line) => line.trim());
  if (!lines.length) throw new IntakeError('the archive has no cases');
  lines.forEach((line, i) => readObject(line, `${cases} line ${i + 1}`));
  for (const [name, data] of members) if (isNativeProgram(data)) throw new IntakeError(`${name} is a program of an operating system`);
  return sha;
}

/** Opening one takes about 50 ms of processor time for each MB; a run has two seconds. */
export const OLD_BATCH = 20;
export const OLD_RUN_BYTES = 3 * 1024 * 1024;
const AT_ONCE = 4;

interface OldRow {
  id: string;
  uploaded_by: string;
  storage_path: string;
  sha256: string | null;
  file_size_bytes: number | null;
  original_filename: string | null;
  batch_id: string | null;
  corpus_seq: number | null;
}

// deno-lint-ignore no-explicit-any
type Admin = any;
type Outcome = 'passed' | 'rejected' | 'error';
interface Result {
  outcome: Outcome;
  reason: string | null;
  sha: string | null;
}

async function checkOne(admin: Admin, row: OldRow): Promise<Result> {
  try {
    const { data: blob, error } = await archiveStorage(admin).download(row.storage_path);
    if (error || !blob) return { outcome: 'error', reason: `download failed: ${error?.message ?? 'object missing'}`, sha: null };
    return { outcome: 'passed', reason: null, sha: await checkOldUpload(new Uint8Array(await blob.arrayBuffer()), row.sha256) };
  } catch (err) {
    return { outcome: err instanceof IntakeError ? 'rejected' : 'error', reason: err instanceof Error ? err.message : String(err), sha: null };
  }
}

/** A refused one leaves the corpus like any other (docs/decisions/0023), but it is ours to look at, not the uploader's. */
async function refuse(admin: Admin, row: OldRow, result: Result): Promise<void> {
  const { data: hold, error } = await admin.rpc('hold_rejected_upload', { p_upload_id: row.id });
  if (error || hold === 'paused') {
    result.outcome = 'error';
    result.reason = `${error ? `not held (${error.message})` : 'not held (30 holds in 24 hours; check the upload rules)'}: ${result.reason}`;
  }
  await captureServerUploadFailure(admin, { userId: row.uploaded_by, isAdmin: false }, {
    source: 'server',
    stage: 'finalize',
    errorCode: 'server_screen_rejected',
    fileName: row.original_filename,
    fileSizeBytes: row.file_size_bytes,
    fileSha256: result.sha,
    batchId: row.batch_id,
    errorMessage: `The server refused upload #${row.corpus_seq ?? ''} from before 19 December 2026: ${result.reason}`,
    diagnostics: { kind: 'system', upload_id: row.id, corpus_seq: row.corpus_seq, via: 'old' },
  });
}

/** One run over uploads from before the server looked at every upload. */
export async function sweepOldUploads(admin: Admin): Promise<Record<Outcome, number>> {
  const counts: Record<Outcome, number> = { passed: 0, rejected: 0, error: 0 };
  const { data, error } = await admin.rpc('list_unchecked_old_uploads', { p_limit: OLD_BATCH });
  if (error) throw new Error(`list_unchecked_old_uploads: ${error.message}`);
  let bytes = 0;
  const rows = ((data ?? []) as OldRow[]).filter((row, i) => (bytes += Number(row.file_size_bytes || 0)) <= OLD_RUN_BYTES || i === 0);
  if (!rows.length) return counts;

  const write = async (results: Map<string, Result>) => {
    const screened_at = new Date().toISOString();
    const { error: failed } = await admin.from('corpus_upload_screens').upsert(
      rows.map((row) => {
        const r = results.get(row.id);
        return {
          upload_id: row.id, screened_at, via: 'old', outcome: r?.outcome ?? 'error', reason: r ? (r.reason?.slice(0, 500) ?? null) : 'the check did not finish',
          server_sha256: r?.sha ?? null, sha256_matches: r?.sha && row.sha256 ? r.sha === row.sha256.toLowerCase() : null,
        };
      }),
      { onConflict: 'upload_id' }
    );
    if (failed) throw new Error(`old uploads not recorded: ${failed.message}`);
  };
  // Written down first: one archive that stops the run is then not first in line again the next minute.
  await write(new Map());
  const results = new Map<string, Result>();
  for (let i = 0; i < rows.length; i += AT_ONCE) {
    await Promise.all(rows.slice(i, i + AT_ONCE).map(async (row) => results.set(row.id, await checkOne(admin, row))));
  }
  for (const row of rows) {
    const result = results.get(row.id)!;
    if (result.outcome === 'rejected') await refuse(admin, row, result);
    counts[result.outcome] += 1;
  }
  await write(results);
  return counts;
}
