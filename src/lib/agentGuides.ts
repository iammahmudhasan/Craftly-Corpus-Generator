export interface AuditPromptOptions {
  apiBaseUrl: string;
  cliKey?: string | null;
  referenceFilename?: string | null;
  referenceSha256?: string | null;
  auditCount?: number;
  contributorLabel?: string | null;
}

export function buildAuditAgentPrompt(options: AuditPromptOptions): string {
  const apiUrl = options.apiBaseUrl.replace(/\/+$/, '');
  const keyValue =
    options.cliKey && options.cliKey.trim() ? options.cliKey.trim() : '<YOUR_CLI_KEY>';
  const refLine = options.referenceFilename
    ? `- Active Reference Archive: ${options.referenceFilename}${
        options.referenceSha256 ? ` (sha256: ${options.referenceSha256})` : ''
      }`
    : '- Active Reference Archive: Check GET ?action=audit_reference (ask Admin to upload one if null)';
  const scopeLine =
    typeof options.auditCount === 'number'
      ? `- Archives currently staged in Audit / Quality Check queue: ${options.auditCount}${
          options.contributorLabel ? ` (UI filter: ${options.contributorLabel})` : ''
        }`
      : '- Pull all archives currently staged in the Audit / Quality Check queue.';

  return [
    'You are auditing corpus .zip archives staged in the Craftly Audit (Quality Check) queue against an uploaded reference archive.',
    '',
    '## Credentials & Endpoint',
    `export API_URL="${apiUrl}"`,
    `export CLI_KEY="${keyValue}"`,
    refLine,
    scopeLine,
    '',
    '## Step 1 — Fetch & Extract the Reference Corpus Archive',
    'curl -s -H "Authorization: Bearer $CLI_KEY" "$API_URL?action=audit_reference" > ref_meta.json',
    '# Download ref_meta.json -> .reference.download_url to ./ref_corpus.zip, verify sha256, and unzip into ./ref_extracted/',
    '',
    '## Step 2 — Pull the Audit (Quality Check) Queue (Paginated)',
    'curl -s -H "Authorization: Bearer $CLI_KEY" "$API_URL?action=quality_queue&limit=100&offset=0"',
    '# Paginate with next_offset while has_more === true. Optional filter: &contributor="<name>"',
    '# Each entry in .corpora[] provides batch_id, corpus_seq, original_filename, sha256, quality_status, and a signed download_url.',
    '# Also run server-side statistical baseline comparison anytime:',
    '# curl -s -H "Authorization: Bearer $CLI_KEY" "$API_URL?action=audit&queue=quality_check&use_reference=1&limit=15"',
    '',
    '## Step 3 — Compare Inner Files Against Reference & Repair Discrepancies',
    '1. Unzip each target archive and compare inner files (r12.1-zip/1: manifest.json, cases.jsonl, exhibits/, programs/, or legacy MANIFEST.json/CASES.jsonl) against ./ref_extracted/.',
    '2. Verify schema validity, required fields, formatting rules, exact/near-duplicate rates, prompt/prefix templating, and record counts.',
    '3. If an archive needs manual review or cannot be auto-fixed cleanly, flag it with notes:',
    '   curl -s -X POST -H "Authorization: Bearer $CLI_KEY" -H "Content-Type: application/json" \\',
    '     -d \'{"batch_ids":["<BATCH_ID>"],"quality_status":"needs_fix","quality_notes":"<specific discrepancy>"}\' \\',
    '     "$API_URL?action=quality_status"',
    '4. If an archive can be repaired directly (e.g. fixing JSON/JSONL schema fields, stripping template prefixes, removing malformed lines), rebuild fixed.zip (<= 5242880 bytes) and overwrite the corpus archive directly:',
    '   curl -s -X POST -H "Authorization: Bearer $CLI_KEY" -H "Content-Type: application/zip" \\',
    '     -H "X-Quality-Notes: <summary of fixes applied>" \\',
    '     --data-binary @fixed.zip \\',
    '     "$API_URL?action=quality_replace&batch_id=<BATCH_ID>&quality_status=quality_passed"',
    '5. For archives that already match the reference cleanly, mark them quality_passed:',
    '   curl -s -X POST -H "Authorization: Bearer $CLI_KEY" -H "Content-Type: application/json" \\',
    '     -d \'{"batch_ids":["<BATCH_ID_1>","<BATCH_ID_2>"],"quality_status":"quality_passed","quality_notes":"Verified against reference archive"}\' \\',
    '     "$API_URL?action=quality_status"',
    '',
    '## Step 4 — Report & Promote (Only After Verification)',
    '- Summarize total inspected, passed, fixed & replaced, and remaining needs_fix items.',
    '- Do NOT send unverified archives to Training; Admins can either review quality_passed rows in Audit or click Send to Training / Move to Active in the dashboard.',
  ].join('\n');
}

export interface TrainingGuideSnippets {
  notebookPython: string;
  cliWorkflow: string;
  curlCheckAndComplete: string;
}

export function buildTrainingGuideSnippets({
  apiBaseUrl,
  cliKey,
}: {
  apiBaseUrl: string;
  cliKey?: string | null;
}): TrainingGuideSnippets {
  const apiUrl = apiBaseUrl.replace(/\/+$/, '');
  const keyPlaceholder =
    cliKey && cliKey.trim() ? cliKey.trim() : '<YOUR_CLI_KEY>';

  const notebookPython = `import os, json, hashlib, pathlib, zipfile, urllib.request

# Authenticate with your Admin CLI key (store securely in Colab/Modal/env secrets)
CORPUS_URL = os.environ.get("CORPUS_URL", "${apiUrl}").rstrip("/")
CLI_KEY = os.environ.get("CLI_KEY", "${keyPlaceholder}")

OUT_DIR = pathlib.Path("./training_corpus")
ZIP_DIR = OUT_DIR / "zips"
DATA_DIR = OUT_DIR / "extracted"
ZIP_DIR.mkdir(parents=True, exist_ok=True)
DATA_DIR.mkdir(parents=True, exist_ok=True)

def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()

def api_get(qs):
    req = urllib.request.Request(
        f"{CORPUS_URL}?{qs}",
        headers={"Authorization": f"Bearer {CLI_KEY}"},
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode())

# Pull ONLY active archives explicitly queued in the Training Queue (?action=training_queue)
offset, trained_batch_ids = 0, []
while True:
    page = api_get(f"action=training_queue&limit=100&offset={offset}")
    items = page.get("corpora", [])
    if not items:
        break
    for item in items:
        bid, seq = item["batch_id"], item.get("corpus_seq")
        fname = f"corpus_{seq:06d}.zip" if isinstance(seq, int) and seq > 0 else f"corpus_{bid}.zip"
        zip_path = ZIP_DIR / fname
        meta = api_get(f"action=get&batch_id={bid}")
        part_path = zip_path.with_suffix(".zip.part")
        urllib.request.urlretrieve(meta["download_url"], part_path)
        actual_sha = sha256_file(part_path)
        if os.path.getsize(part_path) != item["file_size_bytes"] or (
            meta.get("sha256") and actual_sha != meta["sha256"]
        ):
            part_path.unlink(missing_ok=True)
            raise RuntimeError(f"Checksum/size mismatch for {bid}")
        with zipfile.ZipFile(part_path, "r") as zf:
            if zf.testzip() is not None:
                raise RuntimeError(f"Corrupt ZIP for {bid}")
            zf.extractall(DATA_DIR / zip_path.stem)
        os.replace(part_path, zip_path)
        trained_batch_ids.append(bid)
    offset += len(items)
    if not page.get("has_more"):
        break

print(f"Ready for training: {len(trained_batch_ids)} Training Queue archives extracted to {DATA_DIR}")`;

  const cliWorkflow = `# 1) Pull & extract ONLY archives currently in the Training Queue (excludes Active, Audit, Trash):
export CRAFTLY_CORPUS_URL="${apiUrl}"
export CRAFTLY_CLI_KEY="${keyPlaceholder}"

node scripts/craftly-corpus.mjs --training-queue --out-dir ./training_zips --extract --extract-dir ./training_data

# 2) Once your model training finishes, mark those exact batches Completed:
node scripts/craftly-corpus.mjs --complete --from-state ./training_zips/.craftly-training-queue.json

# Note: For dry-run testing across ALL non-trashed batches (separate from Training Queue), use:
# node scripts/craftly-corpus.mjs --all-batches --out-dir ./test_zips`;

  const curlCheckAndComplete = `# Pull Training Queue metadata (strictly in_training & not trashed):
curl -s -H "Authorization: Bearer $CLI_KEY" "${apiUrl}?action=training_queue&limit=100"

# Mark trained batches Completed when training succeeds:
curl -s -X POST -H "Authorization: Bearer $CLI_KEY" -H "Content-Type: application/json" \\
  -d '{"batch_ids":["<BATCH_UUID_1>","<BATCH_UUID_2>"]}' \\
  "${apiUrl}?action=complete"`;

  return {
    notebookPython,
    cliWorkflow,
    curlCheckAndComplete,
  };
}
