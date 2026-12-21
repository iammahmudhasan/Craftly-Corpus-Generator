import type { CliGuideStep, CliGuideTab } from './cli.types';

/** Build the REST API endpoint walkthrough steps for admins. */
export function buildRestApiSteps(apiBaseUrl: string): CliGuideStep[] {
  return [
    {
      id: 'api-1',
      num: '1',
      title: 'Endpoint and key',
      description: 'Export your corpus-api endpoint and Admin CLI key.',
      code: `export API_URL="${apiBaseUrl}"\nexport CLI_KEY="<YOUR_CLI_KEY>"`,
    },
    {
      id: 'api-2',
      num: '2',
      title: 'Corpus stats',
      description: 'Inspect total_count, highest_corpus_seq, and archive storage totals.',
      code: `curl -s -H "Authorization: Bearer $CLI_KEY" "$API_URL?action=stats"`,
    },
    {
      id: 'api-3',
      num: '3',
      title: 'Training queue',
      description:
        'Dedicated endpoint for training runs: returns ONLY active non-trashed batches in the Training Queue (queued/processing), excluding completed and trashed archives.',
      code: `curl -s -H "Authorization: Bearer $CLI_KEY" "$API_URL?action=training_queue&limit=100"`,
    },
    {
      id: 'api-4',
      num: '4',
      title: 'All batches and mark completed',
      description:
        'Separate endpoints for pulling all active batches when testing, or marking trained batches completed after training finishes.',
      code: `# Testing across all active statuses (queued, processing, completed):\ncurl -s -H "Authorization: Bearer $CLI_KEY" "$API_URL?action=list&status=all&limit=100"\n\n# Mark trained batches completed:\ncurl -s -X POST -H "Authorization: Bearer $CLI_KEY" -H "Content-Type: application/json" \\\n  -d '{"batch_ids":["<BATCH_UUID>"]}' "$API_URL?action=complete"`,
    },
    {
      id: 'api-5',
      num: '5',
      title: 'Latest corpus and download link',
      description: 'Retrieve metadata and a fresh signed download_url for the newest corpus.',
      code: `curl -s -H "Authorization: Bearer $CLI_KEY" "$API_URL?action=latest"`,
    },
    {
      id: 'api-6',
      num: '6',
      title: 'Quality check: queue, fix and promote',
      description:
        'Pull contributor archives staged in Quality Check (with signed download URLs), compare against baseline, upload repaired ZIPs if needed, mark needs_fix/quality_passed, and promote back to Active.',
      code: `# Pull Quality Check queue with signed URLs:\ncurl -s -G -H "Authorization: Bearer $CLI_KEY" \\\n  --data-urlencode "action=quality_queue" \\\n  --data-urlencode "contributor=Mushfiqur" \\\n  --data-urlencode "limit=100" \\\n  "$API_URL"\n\n# Mark quality_passed (or needs_fix) & optionally move back to Active:\ncurl -s -X POST -H "Authorization: Bearer $CLI_KEY" -H "Content-Type: application/json" \\\n  -d '{"batch_ids":["<BATCH_UUID>"],"quality_status":"quality_passed","move_to_active":true}' \\\n  "$API_URL?action=quality_status"`,
    },
    {
      id: 'api-7',
      num: '7',
      title: 'Contributor quality audit',
      description:
        'Download & inspect live ZIP archives from Storage comparing a contributor or queue=quality_check against baseline uploads (V21 schema compliance, duplicate/near-duplicate rates, prefix templating, line/size bloat).',
      code: `curl -s -G -H "Authorization: Bearer $CLI_KEY" \\\n  --data-urlencode "action=audit" \\\n  --data-urlencode "queue=quality_check" \\\n  --data-urlencode "baseline=Mahmud Hasan" \\\n  --data-urlencode "target_limit=10" \\\n  --data-urlencode "baseline_limit=10" \\\n  "$API_URL"`,
    },
  ];
}

/** Build Edge Function and local CLI reference steps. */
export function buildReferenceSteps(
  apiBaseUrl: string,
  uploadBaseUrl: string
): CliGuideStep[] {
  return [
    {
      id: 'ref-curl',
      num: '1',
      title: 'curl',
      description:
        'Use Authorization: Bearer <YOUR_CLI_KEY> (cfk_live_...) with actions like ?action=stats, ?action=list&after_seq=100, or ?action=latest. You may include -H "apikey: <SUPABASE_ANON_KEY>" if required; verify_jwt = false lets your Craftly key authenticate inside the function.',
      code: `curl -s \\\n  -H "Authorization: Bearer cfk_live_<YOUR_CLI_KEY>" \\\n  "${apiBaseUrl}?action=stats"\n\ncurl -s \\\n  -H "Authorization: Bearer cfk_live_<YOUR_CLI_KEY>" \\\n  -H "apikey: <SUPABASE_ANON_KEY>" \\\n  "${apiBaseUrl}?action=list&after_seq=100"`,
    },
    {
      id: 'ref-sdk',
      num: '2',
      title: 'JavaScript and Python',
      description:
        'Replace publishable placeholder keys with your Craftly CLI key (cfk_live_...) when calling corpus-api or corpus-cli programmatically.',
      code: `// JavaScript / TypeScript (fetch)\nconst res = await fetch("${apiBaseUrl}?action=latest", {\n  headers: {\n    Authorization: "Bearer cfk_live_<YOUR_CLI_KEY>",\n    // Optional if calling Supabase gateway with anon apikey:\n    // apikey: "<SUPABASE_ANON_KEY>",\n  },\n});\nconst latest = await res.json();\n\n# Python (urllib)\nimport json, urllib.request\nreq = urllib.request.Request(\n    "${apiBaseUrl}?action=list&after_seq=100",\n    headers={"Authorization": "Bearer cfk_live_<YOUR_CLI_KEY>"},\n)\ndata = json.loads(urllib.request.urlopen(req).read().decode())`,
    },
    {
      id: 'ref-local-cli',
      num: '3',
      title: 'Run the edge functions locally',
      description:
        'Download, deploy with --no-verify-jwt (matching verify_jwt = false in supabase/config.toml), or remove functions locally.',
      code: `supabase functions download corpus-api\nsupabase functions deploy corpus-api --no-verify-jwt\nsupabase functions deploy corpus-upload --no-verify-jwt\nsupabase functions delete corpus-api`,
    },
    {
      id: 'ref-upload-gate',
      num: '4',
      title: 'Upload gate',
      description:
        'GET checks TRAIN inventory, gaps, target population, and reconciliation status before generation; POST streams the r12.1-zip/1 ZIP (200–800 KB) to private staging, runs structural/citation/NFC/hash/duplicate screening, and returns receipt + updated coverage.',
      code: `# 1) GET coverage & target gaps before generation\ncurl -s -H "Authorization: Bearer $CLI_KEY" "${uploadBaseUrl}"\n\n# 2) POST ZIP archive for static screening & publication\ncurl -s -X POST \\\n  -H "Authorization: Bearer $CLI_KEY" \\\n  -H "Content-Type: application/zip" \\\n  -H "X-Original-Filename: corpus_new.zip" \\\n  --data-binary @corpus_new.zip \\\n  "${uploadBaseUrl}"`,
    },
    {
      id: 'ref-audit-compare',
      num: '5',
      title: 'Quality, training and completion commands',
      description:
        'Use --quality-queue to pull & fix archives in Quality Check, --mark-quality-passed / --move-to-active to return verified batches to Active, --training-queue at training time, or --all-batches when testing.',
      code: `# 1) Pull & extract Quality Check queue for a contributor\nCRAFTLY_CORPUS_URL="${apiBaseUrl}" CRAFTLY_CLI_KEY="$CLI_KEY" \\\nnode scripts/craftly-corpus.mjs --quality-queue --contributor "Mushfiqur" --out-dir ./qc_zips --extract\n\n# 2) Send cleaned Quality Check batches directly to Training (or optionally Move to Active)\nCRAFTLY_CORPUS_URL="${apiBaseUrl}" CRAFTLY_CLI_KEY="$CLI_KEY" \\\nnode scripts/craftly-corpus.mjs --send-to-training --from-state ./qc_zips/.craftly-quality-check.json\n\n# 3) Training time: pull & extract only the active Training Queue\nCRAFTLY_CORPUS_URL="${apiBaseUrl}" CRAFTLY_CLI_KEY="$CLI_KEY" \\\nnode scripts/craftly-corpus.mjs --training-queue --out-dir ./training_zips --extract\n\n# 4) Mark trained queue batches completed once training finishes\nCRAFTLY_CORPUS_URL="${apiBaseUrl}" CRAFTLY_CLI_KEY="$CLI_KEY" \\\nnode scripts/craftly-corpus.mjs --complete --from-state ./training_zips/.craftly-training-queue.json\n\n# 5) Testing / inspection: pull across all non-trashed batches\nCRAFTLY_CORPUS_URL="${apiBaseUrl}" CRAFTLY_CLI_KEY="$CLI_KEY" \\\nnode scripts/craftly-corpus.mjs --all-batches --out-dir ./test_zips`,
    },
    {
      id: 'ref-cli-bugs',
      num: '6',
      title: 'Bug reports',
      description:
        'Report any Corpus CLI issue straight to Workspace -> Feedback -> Bug Reports (secrets redacted automatically; attach last crash trace with --attach-last-error), list open bugs, or mark fixed.',
      code: `# 1) Submit a bug report (automatically attaches redacted last CLI error if --attach-last-error is passed)\nCRAFTLY_CORPUS_URL="${apiBaseUrl}" CRAFTLY_CLI_KEY="$CLI_KEY" \\\nnode scripts/craftly-corpus.mjs --report-bug --attach-last-error --title "Upload fails on R12 zip" --description "Steps to reproduce..."\n\n# 2) List CLI bug reports\nCRAFTLY_CORPUS_URL="${apiBaseUrl}" CRAFTLY_CLI_KEY="$CLI_KEY" \\\nnode scripts/craftly-corpus.mjs --bugs --status open\n\n# 3) Mark a bug report resolved after fixing\nCRAFTLY_CORPUS_URL="${apiBaseUrl}" CRAFTLY_CLI_KEY="$CLI_KEY" \\\nnode scripts/craftly-corpus.mjs --resolve-bug <BUG_UUID> --notes "Fixed in PR #..."`,
    },
  ];
}

/** Build Quick Start bash commands for syncing published corpora. */
export function buildQuickStartGuideSteps(apiBaseUrl: string): CliGuideStep[] {
  return [
    {
      id: 'step-1',
      num: '1',
      title: 'Set the endpoint and key',
      description:
        'Generate a key above, then export your deployed corpus-api URL and key in your terminal or agent environment.',
      code: `export CORPUS_URL="${apiBaseUrl}"\nexport CLI_KEY="<YOUR_CLI_KEY>"`,
    },
    {
      id: 'step-2',
      num: '2',
      title: 'Check corpus stats',
      description:
        'See total_count, indexed_seq_count, missing_seq_count, missing_sha256_count, and highest_corpus_seq.',
      code: `curl -s -H "Authorization: Bearer $CLI_KEY" "$CORPUS_URL?action=stats"`,
    },
    {
      id: 'step-3',
      num: '3',
      title: 'Download the latest corpus',
      description:
        'Fetch and save the highest published serial directly as corpus_000001.zip, corpus_000002.zip, etc.',
      code: `META=$(curl -s -H "Authorization: Bearer $CLI_KEY" "$CORPUS_URL?action=latest")\nURL=$(echo "$META" | jq -r '.download_url')\nOUT=$(echo "$META" | jq -r '.filename // ("corpus_" + ((.corpus_seq | tostring) | if length < 6 then ("000000" + .)[-6:] else . end) + ".zip")')\ncurl -L "$URL" -o "$OUT"`,
    },
    {
      id: 'step-4',
      num: '4',
      title: 'Sync every corpus',
      description:
        'Paginates corpus-api .corpora[] using offset & has_more (never stops at 50), verifies batch_id + SHA-256 on disk, and advances offset only after the whole page saves.',
      code: `touch synced_batches.txt offset.state\nOFFSET=$(cat offset.state); OFFSET=\${OFFSET:-0}\nwhile : ; do\n  RESP=$(curl -s -H "Authorization: Bearer $CLI_KEY" "$CORPUS_URL?action=list&limit=100&offset=$OFFSET")\n  PAGE_OK=1; PAGE_COUNT=0\n  for row in $(echo "$RESP" | jq -r '.corpora[] | [.batch_id, (.corpus_seq | tostring), (.sha256 // ""), (.file_size_bytes | tostring)] | @tsv' | tr '\\t' ','); do\n    PAGE_COUNT=$((PAGE_COUNT + 1))\n    IFS=',' read -r ID SEQ EXPECTED_SHA BYTES <<< "$row"\n    OUT=$(printf "corpus_%06d.zip" "$SEQ")\n    if grep -q "^\${ID}:" synced_batches.txt && [ -f "$OUT" ]; then\n      RECORDED_SHA=$(grep "^\${ID}:" synced_batches.txt | tail -n1 | cut -d: -f2)\n      DISK_SHA=$(sha256sum "$OUT" | awk '{print $1}')\n      if [ "$DISK_SHA" = "$RECORDED_SHA" ] && { [ -z "$EXPECTED_SHA" ] || [ "$DISK_SHA" = "$EXPECTED_SHA" ]; }; then\n        continue\n      fi\n    fi\n    META=$(curl -s -H "Authorization: Bearer $CLI_KEY" "$CORPUS_URL?action=get&batch_id=$ID")\n    DL=$(echo "$META" | jq -r '.download_url')\n    META_SHA=$(echo "$META" | jq -r '.sha256 // empty')\n    curl -sL "$DL" -o "\${OUT}.part" && ACTUAL=$(wc -c < "\${OUT}.part" | tr -d ' ') && DISK_SHA=$(sha256sum "\${OUT}.part" | awk '{print $1}')\n    if [ "$ACTUAL" = "$BYTES" ] && { [ -z "$META_SHA" ] || [ "$DISK_SHA" = "$META_SHA" ]; } && unzip -tq "\${OUT}.part" >/dev/null 2>&1; then\n      mv "\${OUT}.part" "$OUT"\n      echo "\${ID}:\${DISK_SHA}" >> synced_batches.txt\n    else\n      rm -f "\${OUT}.part"; PAGE_OK=0; break\n    fi\n  done\n  [ "$PAGE_OK" -ne 1 ] && break\n  HAS_MORE=$(echo "$RESP" | jq -r '.has_more // false')\n  OFFSET=$((OFFSET + PAGE_COUNT))\n  echo "$OFFSET" > offset.state\n  [ "$HAS_MORE" != "true" ] && break\ndone`,
    },
  ];
}

/** Build step-by-step instructions for reporting and resolving Corpus CLI bugs. */
export function buildBugReportGuideSteps(
  apiBaseUrl: string,
  uploadBaseUrl: string
): CliGuideStep[] {
  return [
    {
      id: 'bug-1',
      num: '1',
      title: 'Set the endpoint and key',
      description:
        'Ensure your terminal or .env has CRAFTLY_CORPUS_URL and CRAFTLY_CLI_KEY before filing a bug report.',
      code: `export CRAFTLY_CORPUS_URL="${apiBaseUrl}"\nexport CRAFTLY_CLI_KEY="<YOUR_CLI_KEY>"`,
    },
    {
      id: 'bug-2',
      num: '2',
      title: 'Report the last CLI error',
      description:
        'Whenever any Corpus CLI command fails, a redacted crash snapshot (command, error message, Node/OS version — zero tokens/secrets) is saved automatically. Run this command right after a failure:',
      code: `node scripts/craftly-corpus.mjs --report-bug --attach-last-error \\\n  --title "Short summary of what failed" \\\n  --description "Optional extra context or archive filename"`,
    },
    {
      id: 'bug-3',
      num: '3',
      title: 'File a report by hand',
      description:
        'Describe any issue directly with priority (low | medium | high | critical). Submitted reports appear immediately in Workspace -> Feedback -> Bug Report with the [CLI] badge.',
      code: `# Via Corpus CLI:\nnode scripts/craftly-corpus.mjs --report-bug \\\n  --title "Sync interrupted at batch #6500" \\\n  --description "Steps to reproduce and expected behavior" \\\n  --priority high\n\n# Or via REST API (curl):\ncurl -s -X POST \\\n  -H "Authorization: Bearer $CRAFTLY_CLI_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"title":"CLI issue","description":"What happened","priority":"high"}' \\\n  "${uploadBaseUrl}?action=cli_bug_report"`,
    },
    {
      id: 'bug-4',
      num: '4',
      title: 'List open reports and resolve them',
      description:
        'Review reported CLI issues from terminal or the Feedback board (CLI filter), fix the root cause, and mark them resolved with notes.',
      code: `# List open CLI bug reports:\nnode scripts/craftly-corpus.mjs --bugs --status open --limit 25\n\n# Mark resolved after fixing (Admin/CEO):\nnode scripts/craftly-corpus.mjs --resolve-bug <BUG_UUID> \\\n  --notes "Fixed root cause and verified on main"`,
    },
  ];
}

/** Contributor quick start, one tab per task, using the single-file CLI the website serves at cliUrl. */
export function buildContributorGuide(uploadBaseUrl: string, cliUrl: string): CliGuideStep[] {
  return [
    {
      id: 'setup',
      num: '1',
      title: 'Set up',
      description: 'Download the Craftly CLI (one file) and save your key in the terminal. Needs Node.js 20 or newer; checking a coding task also needs Python 3.',
      code: `curl -fsSLO ${cliUrl}\n\nexport CRAFTLY_CORPUS_URL="${uploadBaseUrl}"\nexport CRAFTLY_CLI_KEY="paste-your-key-here"`,
    },
    {
      id: 'r12',
      num: '2',
      title: 'R12 archive',
      description: 'Runs the same checks as the website upload and tells you if the archive was accepted.',
      code: 'node craftly.mjs --upload ./corpus.zip',
    },
    {
      id: 'task',
      num: '3',
      title: 'Coding task',
      description: 'Check the package on your computer, then upload it. The result shows under My coding tasks within about 10 minutes.',
      code: 'node craftly.mjs --task-check ./ct-yourname-0001.zip\nnode craftly.mjs --task-upload ./ct-yourname-0001.zip',
    },
    {
      id: 'curl',
      num: '4',
      title: 'curl',
      description: 'Without the CLI. R12 archives of 200–800 KB.',
      code: `# R12 archive\ncurl -s -X POST "$CRAFTLY_CORPUS_URL" \\\n  -H "Authorization: Bearer $CRAFTLY_CLI_KEY" \\\n  -H "Content-Type: application/zip" \\\n  -H "X-Original-Filename: corpus.zip" \\\n  --data-binary @corpus.zip\n\n# Coding task\ncurl -s -X POST "$CRAFTLY_CORPUS_URL?action=task_upload" \\\n  -H "Authorization: Bearer $CRAFTLY_CLI_KEY" \\\n  -H "Content-Type: application/zip" \\\n  --data-binary @ct-yourname-0001.zip`,
    },
    {
      id: 'gate',
      num: '5',
      title: 'Check a batch before upload',
      description:
        'Check the folder before upload (needs Python 3 and a clone of the repository for static-suite/). --intake-hashes and --case-hashes save the keys of every case already uploaded, so both checks catch repeats. --review-sample writes review-sheet.csv (case_id, reader_1, reader_2, finding) for the two native readers, with reading.csv beside it; put the signed sheet in the batch folder. Upload only when intake_check.py prints READY, and mark a case approved only after it passes.',
      code: '# Keys of every case already on the server (any key)\nnode craftly.mjs --intake-hashes intake-hashes.txt\nnode craftly.mjs --case-hashes prior-hashes.txt\n\n# Blind review sample for the two readers\npython3 -I static-suite/r12_batch_gate.py ./batch --prior-hashes prior-hashes.txt \\\n  --review-sample ./review\ncp ./review/review-sheet.csv ./batch/   # after both readers sign it\n\n# The contract check (intake r12.5-intake/1): upload only on READY\nPRIOR_HASHES=intake-hashes.txt python3 -I static-suite/intake_check.py ./batch report.json\n\n# The corpus scorecard\npython3 -I static-suite/r12_batch_gate.py ./batch --prior-hashes prior-hashes.txt \\\n  --review-sheet ./batch/review-sheet.csv --report gate.json --fixlist ./fixlist',
    },
    {
      id: 'bugs',
      num: '6',
      title: 'Report a bug',
      description:
        'Something wrong with the CLI, or an idea for it? File a report from the terminal; admins see it under Feedback → Bug report. Right after a failed command, --attach-last-error adds the command and error (keys and tokens are removed). Failed uploads also reach the admins on their own.',
      code: '# Right after a command failed\nnode craftly.mjs --report-bug --attach-last-error --title "Upload stops at 80%"\n\n# Any issue or request\nnode craftly.mjs --report-bug --title "Short summary" \\\n  --description "What you ran, what happened, what you expected" \\\n  --priority medium   # low | medium | high | critical\n\n# Your reports, their status and the admin\'s note\nnode craftly.mjs --my-bugs',
    },
  ];
}

/** Contributor guide: one tab per step, each with a single command block. */
export function buildContributorTabs(uploadBaseUrl: string, cliUrl: string): CliGuideTab[] {
  return buildContributorGuide(uploadBaseUrl, cliUrl).map((step) => ({
    id: step.id,
    label: step.title,
    intro: step.description,
    steps: [{ ...step, title: '', description: '' }],
  }));
}

interface AdminGuideParts {
  apiBaseUrl: string;
  uploadBaseUrl: string;
  cliUrl: string;
  notebookPython: string;
  trainingCli: string;
}

/** Admin guide: quick start, uploads, training, REST API, reference and bug reports. */
export function buildAdminTabs(p: AdminGuideParts): CliGuideTab[] {
  const uploads = buildContributorGuide(p.uploadBaseUrl, p.cliUrl);
  return [
    { id: 'start', label: 'Quick start', intro: 'Check corpus stats, download archives and keep a local copy in sync.', steps: buildQuickStartGuideSteps(p.apiBaseUrl) },
    { id: 'upload', label: 'Uploads', intro: 'The single-file CLI contributors use. Works with admin and upload-only keys.', steps: uploads },
    {
      id: 'training',
      label: 'Training',
      intro: 'Pull the training queue (action=training_queue) from a notebook or the CLI, then mark batches completed.',
      steps: [
        { id: 'train-py', num: '1', title: 'Notebook (Colab, Modal, Jupyter)', description: 'Set CORPUS_URL and CLI_KEY, then run.', code: p.notebookPython },
        { id: 'train-cli', num: '2', title: 'CLI', description: 'Pull the queue (--training-queue), every batch for testing (--all-batches), and mark batches completed (--complete).', code: p.trainingCli },
      ],
    },
    { id: 'rest', label: 'REST API', intro: 'Use the key as a Bearer token with corpus-api.', steps: buildRestApiSteps(p.apiBaseUrl) },
    { id: 'reference', label: 'Reference', intro: 'Call corpus-api and corpus-cli from curl, JavaScript or Python.', steps: buildReferenceSteps(p.apiBaseUrl, p.uploadBaseUrl) },
    { id: 'bugs', label: 'Bug reports', intro: 'Send CLI errors to Feedback → Bug report, list open reports and resolve them.', steps: buildBugReportGuideSteps(p.apiBaseUrl, p.uploadBaseUrl) },
  ];
}
