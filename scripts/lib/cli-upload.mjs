import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { reportCliUploadFailure } from './cli-bug-report.mjs';
import { fetchWithBusyRetry } from './cli-busy-retry.mjs';

export const MAX_CLI_SIGNED_UPLOAD_BYTES = 209_715_200; // 200 MB
const DIRECT_HTTP_MAX_BYTES = 5_242_880; // 5 MB direct POST limit

export function deriveUploadEndpointUrl(apiUrl) {
  const cleaned = String(apiUrl || '').trim().replace(/\/+$/, '');
  if (!cleaned) throw new Error('Missing CRAFTLY_CORPUS_URL or VITE_SUPABASE_URL');
  if (cleaned.endsWith('/corpus-upload')) return cleaned;
  return cleaned.replace(/\/corpus-api(?:\/.*)?$/, '/corpus-upload');
}

function sha256FileStream(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const rs = fs.createReadStream(filePath);
    rs.on('data', (chunk) => hash.update(chunk));
    rs.on('error', reject);
    rs.on('end', () => resolve(hash.digest('hex')));
  });
}

const PY_EXTRACT_META = `
import hashlib, json, sys, zipfile
from pathlib import Path

sys.path.insert(0, sys.argv[2])
import r12_validator as r12

zip_path = Path(sys.argv[1])
res = r12.validate_r12_zip_bytes(zip_path.read_bytes())
if not res.get("ok"):
    raise SystemExit("\\n".join(res.get("defects") or ["r12 validation failed"]))

content_h = hashlib.sha256()
projections = []
raw_hashes = []
with zipfile.ZipFile(zip_path, "r") as zf:
    for entry in sorted(zf.namelist()):
        info = zf.getinfo(entry)
        content_h.update(f"{entry}\\0{info.file_size}\\0".encode("utf-8"))
        with zf.open(entry) as f:
            while chunk := f.read(65536):
                content_h.update(chunk)
    cases_text = zf.read("cases.jsonl").decode("utf-8")
    for line in cases_text.splitlines():
        if not line.strip():
            continue
        c = json.loads(line)
        cid = c["case_id"].strip()
        task = c["task"].strip()
        lang = c["language"].strip()
        diff = c["difficulty"]
        ex_hashes = []
        for ex in c.get("exhibits", []):
            raw_b = zf.read(ex["path"])
            ex_hashes.append(hashlib.sha256(raw_b).hexdigest())
        ex_hashes.sort()
        vis = [
            [m["role"], m.get("content") if m.get("content") is not None else "", m.get("tool_calls"), m["reasoning_content"]]
            if isinstance(m.get("reasoning_content"), str) and m.get("reasoning_content")
            else [m["role"], m.get("content") if m.get("content") is not None else "", m.get("tool_calls")]
            for m in c["messages"]
        ]
        raw_sha = hashlib.sha256(json.dumps([task, vis, ex_hashes, c["answer"]], separators=(",", ":"), ensure_ascii=False).encode("utf-8")).hexdigest()
        raw_hashes.append(raw_sha)
        root_cid = str(c.get("variant_of") or "").strip() or cid
        projections.append({
            "cid": cid,
            "root_cid": root_cid,
            "is_root": root_cid == cid,
            "variant_relation": "primary" if root_cid == cid else "equivalent_request",
            "track": "r12.1",
            "language": lang,
            "difficulty": f"d{diff}",
            "family": task,
            "domain": task.split(".")[0] or "general",
            "keywords": [task],
            "novelty_signals": {
                "check_type": c["check"]["type"],
                "has_tools": any(bool(m.get("tool_calls")) for m in c["messages"]),
                "citation_count": len(c.get("citations", [])),
            },
            "raw_sha256": raw_sha,
            "norm_sha256": raw_sha,
            "view_json": {"user": [], "sources": [], "work": [], "history": [], "mechanism": []},
            "keys": [task, lang],
        })

proj_hash = hashlib.sha256(json.dumps({"format": "r12.1-zip/1", "cases": [[p["cid"], p["raw_sha256"]] for p in projections]}, separators=(",", ":"), ensure_ascii=False).encode("utf-8")).hexdigest()
print(json.dumps({
    "format_version": "r12.1-zip/1",
    "batch_id": res["batch_id"],
    "content_sha256": content_h.hexdigest(),
    "projection_hash": proj_hash,
    "case_raw_hashes": sorted(set(raw_hashes)),
    "r12_summary": res["summary"],
    "cases": projections,
}, ensure_ascii=False))
`;

/** A failure the server never saw (local check): the CLI reports it itself, as a content problem. */
function localCheckError(message) {
  const err = new Error(message);
  err.diagnosticKind = 'content';
  return err;
}

/** An error response from corpus-upload: the server already recorded it in upload diagnostics. */
export function serverResponseError(message, res) {
  const err = new Error(message);
  // corpus-upload sets this header on every upload failure it recorded; a gateway error has none.
  err.serverRecorded = res?.headers?.get?.('x-craftly-diagnostic') === 'recorded';
  return err;
}

/** True when the Python R12 validator is here (a clone of the repo); the single-file craftly.mjs has none. */
export function hasLocalR12Validator() {
  return fs.existsSync(path.join(path.resolve(process.cwd(), 'static-suite'), 'r12_validator.py'));
}

export function inspectLocalR12Archive(zipPath, skipValidator = false) {
  const staticSuiteDir = path.resolve(process.cwd(), 'static-suite');
  if (!fs.existsSync(path.join(staticSuiteDir, 'r12_validator.py'))) {
    throw localCheckError(
      `Archives over 5 MB need the R12 validator (static-suite/r12_validator.py), which the single-file craftly.mjs does not carry. ` +
      `Run the upload from a clone of the repository, or split the batch into ZIPs of 5 MB or less.`
    );
  }
  if (!skipValidator) {
    try {
      execFileSync('python3', [path.join(staticSuiteDir, 'r12_validator.py'), zipPath], {
        stdio: ['ignore', 'ignore', 'pipe'],
        maxBuffer: 16 * 1024 * 1024,
      });
    } catch (err) {
      const stderr = String(err?.stderr || '').trim();
      if (stderr) process.stderr.write(`${stderr}\n`);
      throw localCheckError(`Local R12 validator refused the archive: ${stderr.split('\n').slice(-12).join('\n') || err?.message || err}`);
    }
  }
  const out = execFileSync('python3', ['-c', PY_EXTRACT_META, zipPath, staticSuiteDir], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  return JSON.parse(out);
}

export function sanitizeLocalR12ArchiveToTemp(zipPath) {
  const staticSuiteDir = path.resolve(process.cwd(), 'static-suite');
  const sanitizerPy = path.join(staticSuiteDir, 'r12_attribution.py');
  if (!fs.existsSync(sanitizerPy)) return { uploadPath: zipPath, tempPath: null };
  const tmpOut = path.join(os.tmpdir(), `craftly_sanitized_${process.pid}_${Date.now()}.zip`);
  const script = `
import sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
try:
    from r12_attribution import prepare_r12_upload_bytes as prepare
except ImportError:  # a clone from before January 2027
    from r12_attribution import sanitize_r12_attribution_bytes as prepare
raw = Path(sys.argv[2]).read_bytes()
cleaned = prepare(raw)
if cleaned is not None:
    Path(sys.argv[3]).write_bytes(cleaned)
    print("SANITIZED")
`;
  const res = execFileSync('python3', ['-c', script, staticSuiteDir, zipPath, tmpOut], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  }).trim();
  if (res === 'SANITIZED' && fs.existsSync(tmpOut)) {
    return { uploadPath: tmpOut, tempPath: tmpOut };
  }
  return { uploadPath: zipPath, tempPath: null };
}

export async function uploadCorpusArchiveViaCli({
  apiUrl,
  apiKey,
  filePath,
  datasetName = 'default-corpus',
  modelVersion = 'v1.0',
  skipValidator = false,
  forceSigned = false,
  fetchImpl = fetch,
  busyOptions = {},
}) {
  const resolvedPath = path.resolve(filePath);
  if (!fs.existsSync(resolvedPath)) {
    const err = localCheckError(`File not found: ${resolvedPath}`);
    await reportCliUploadFailure({ apiUrl, apiKey, fileName: path.basename(resolvedPath), stage: 'preflight', errorCode: 'file_not_found', errorMessage: err.message, kind: 'content', fetchImpl });
    throw err;
  }
  const { uploadPath, tempPath } = sanitizeLocalR12ArchiveToTemp(resolvedPath);
  let capturedFileSize = null;
  let capturedSha = null;
  let capturedBatchId = null;
  let capturedStage = 'cli_upload';
  try {
    const stat = fs.statSync(uploadPath);
    capturedFileSize = stat.size;
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_CLI_SIGNED_UPLOAD_BYTES) {
      throw new Error(`Archive size (${stat.size} bytes) must be between 1 and ${MAX_CLI_SIGNED_UPLOAD_BYTES} bytes (200 MB).`);
    }

    const uploadUrl = deriveUploadEndpointUrl(apiUrl);
    const originalFilename = path.basename(resolvedPath);

    if (stat.size <= DIRECT_HTTP_MAX_BYTES && !forceSigned) {
      // The server screens every archive with the same rules, so without a local validator
      // (the single-file craftly.mjs) the upload goes straight to it.
      if (!skipValidator && !hasLocalR12Validator()) {
        console.error('[craftly] No local R12 validator here; the server checks the archive and reports any problem.');
      } else if (!skipValidator) {
        capturedStage = 'preflight';
        inspectLocalR12Archive(uploadPath, false);
      }
      capturedStage = 'cli_upload';
      const rawBuf = fs.readFileSync(uploadPath);
      const res = await fetchWithBusyRetry(fetchImpl, uploadUrl, () => ({
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/zip',
          'X-Original-Filename': originalFilename,
          'X-Dataset-Name': datasetName,
          'X-Model-Version': modelVersion,
        },
        body: rawBuf,
      }), busyOptions);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw serverResponseError(`CLI upload failed (${res.status}): ${JSON.stringify(body)}`, res);
      }
      return body;
    }

    // Signed Storage Upload pipeline (> 5 MB up to 200 MB)
    capturedStage = 'preflight';
    const [sourceSha, meta] = await Promise.all([
      sha256FileStream(uploadPath),
      Promise.resolve(inspectLocalR12Archive(uploadPath, skipValidator)),
    ]);
    meta.source_sha256 = sourceSha;
    capturedSha = sourceSha;
    capturedBatchId = meta.batch_id;

    capturedStage = 'cli_upload';
    const prepRes = await fetchWithBusyRetry(fetchImpl, `${uploadUrl}?action=cli_prepare_signed_upload`, () => ({
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        original_filename: originalFilename,
        file_size_bytes: stat.size,
        batch_id: meta.batch_id,
        source_sha256: sourceSha,
        content_sha256: meta.content_sha256,
        case_raw_hashes: meta.case_raw_hashes,
      }),
    }), busyOptions);
    const prepBody = await prepRes.json().catch(() => ({}));
    if (prepRes.status === 200 && prepBody.idempotent) {
      return prepBody;
    }
    if (!prepRes.ok || !prepBody.signed_url || !prepBody.pending_path) {
      throw serverResponseError(`Signed upload prepare failed (${prepRes.status}): ${JSON.stringify(prepBody)}`, prepRes);
    }

    capturedStage = 'storage';
    const stream = Readable.toWeb(fs.createReadStream(uploadPath));
    const putRes = await fetchImpl(prepBody.signed_url, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/zip',
        'Content-Length': String(stat.size),
      },
      body: stream,
      duplex: 'half',
    });
    if (!putRes.ok) {
      const errTxt = await putRes.text().catch(() => '');
      throw new Error(`Signed storage PUT failed (${putRes.status}): ${errTxt}`);
    }

    capturedStage = 'db_commit';
    const commitRes = await fetchWithBusyRetry(fetchImpl, `${uploadUrl}?action=cli_commit_signed_upload`, () => ({
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pending_path: prepBody.pending_path,
        original_filename: originalFilename,
        dataset_name: datasetName,
        model_version: modelVersion,
        source_sha256: sourceSha,
        screened_metadata: meta,
      }),
    }), busyOptions);
    const commitBody = await commitRes.json().catch(() => ({}));
    if (!commitRes.ok) {
      throw serverResponseError(`Signed upload commit failed (${commitRes.status}): ${JSON.stringify(commitBody)}`, commitRes);
    }
    return commitBody;
  } catch (err) {
    // Network errors, storage PUT failures, local checks and gateway errors: the server never saw these.
    if (!err?.serverRecorded) await reportCliUploadFailure({
      apiUrl,
      apiKey,
      fileName: path.basename(resolvedPath),
      fileSizeBytes: capturedFileSize,
      fileSha256: capturedSha,
      batchId: capturedBatchId,
      stage: capturedStage,
      errorMessage: err instanceof Error ? err.message : String(err),
      kind: err?.diagnosticKind === 'content' ? 'content' : 'system',
      fetchImpl,
    });
    throw err;
  } finally {
    if (tempPath && fs.existsSync(tempPath)) {
      fs.rmSync(tempPath, { force: true });
    }
  }
}
