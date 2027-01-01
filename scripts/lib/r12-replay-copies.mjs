// The R12.5 replay gate runs in the browser and in corpus-upload from one source: the edge
// files are the browser files with Deno import paths. `node scripts/lib/r12-replay-copies.mjs`
// rewrites them; the replay checks fail when they drift.
import fs from 'node:fs';
import path from 'node:path';

export const REPLAY_COPIES = [
  ['src/features/r12/r12.answerSpan.ts', 'supabase/functions/corpus-upload/r12_answer_span.ts'],
  ['src/features/r12/r12.libraryFields.ts', 'supabase/functions/corpus-upload/r12_library_fields.ts'],
  ['src/features/r12/r12.attribution.ts', 'supabase/functions/corpus-upload/r12_attribution_text.ts'],
  ['src/features/r12/r12.replay.ts', 'supabase/functions/corpus-upload/r12_replay.ts'],
  ['src/features/r12/r12.replayCalc.ts', 'supabase/functions/corpus-upload/r12_replay_calc.ts'],
  ['src/features/r12/r12.replayText.ts', 'supabase/functions/corpus-upload/r12_replay_text.ts'],
  ['src/features/r12/r12.replayGate.ts', 'supabase/functions/corpus-upload/r12_replay_gate.ts'],
  ['src/features/r12/r12.caseShape.ts', 'supabase/functions/corpus-upload/r12_case_shape.ts'],
  ['src/features/r12/r12.checkerStamp.ts', 'supabase/functions/corpus-upload/r12_checker_stamp.ts'],
  ['src/features/r12/r12.reviewRecord.ts', 'supabase/functions/corpus-upload/r12_review_record.ts'],
  ['src/features/r12/r12.visibility.ts', 'supabase/functions/corpus-upload/r12_visibility.ts'],
];

const EDGE_NAME = {
  './r12.replay': './r12_replay.ts',
  './r12.replayCalc': './r12_replay_calc.ts',
  './r12.replayText': './r12_replay_text.ts',
  './r12.replayGate': './r12_replay_gate.ts',
};

/** The edge text of one browser file. */
export function toEdge(src) {
  return src
    .replace(/from '(\.\/r12\.[A-Za-z]+)'/g, (m, p) => `from '${EDGE_NAME[p] ?? p}'`)
    .replace(/\(([a-z_]+)\.ts\)/g, '($1.ts)');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const [from, to] of REPLAY_COPIES) {
    fs.writeFileSync(path.resolve(to), toEdge(fs.readFileSync(path.resolve(from), 'utf8')));
    console.log(`wrote ${to}`);
  }
}
