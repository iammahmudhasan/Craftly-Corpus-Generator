import fs from 'node:fs';
import path from 'node:path';

for (const line of fs.readFileSync(path.resolve('.env'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
  if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '').trim();
}

const argv = process.argv.slice(2);
const args = new Set(argv);
const numFlag = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? Number(argv[i + 1]) || fallback : fallback;
};
const applyRepair = args.has('--apply');
const minSeq = numFlag('--min-seq', 3200);
const maxSeq = numFlag('--max-seq', 4500);
const url = `${process.env.VITE_SUPABASE_URL}/functions/v1/corpus-upload?action=repair_storage_swaps&min_seq=${minSeq}&max_seq=${maxSeq}&dry_run=${applyRepair ? '0' : '1'}`;

const res = await fetch(url, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${process.env.CRAFTLY_CLI_KEY}`,
    apikey: process.env.VITE_SUPABASE_ANON_KEY,
    'Content-Type': 'application/json',
  },
  body: '{}',
  signal: AbortSignal.timeout(90000),
});

if (!res.ok) {
  console.error('HTTP error:', res.status, await res.text());
  process.exit(1);
}

const data = await res.json();
const summary = {
  dry_run: data.dry_run,
  checked_rows: data.checked_rows,
  repaired_count: data.repaired_count,
  repaired_seqs: (data.repaired || []).map((r) => r.corpus_seq),
  unrecoverable_missing_count: data.unrecoverable_missing_count,
  unrecoverable_missing: (data.unrecoverable_missing || []).map((m) => ({
    corpus_seq: m.corpus_seq,
    batch_id: m.batch_id,
    original_filename: m.original_filename,
    file_size_bytes: m.file_size_bytes,
  })),
};
console.log(JSON.stringify(summary, null, 2));
