const MAX_AUDIT_EXPANDED_BYTES = 32 << 20; // 32 MiB safety bound
const MAX_AUDIT_MEMBERS = 4096;

function readUInt16LE(buf, off) {
  return buf[off] | (buf[off + 1] << 8);
}

function readUInt32LE(buf, off) {
  return (
    (buf[off] |
      (buf[off + 1] << 8) |
      (buf[off + 2] << 16) |
      (buf[off + 3] << 24)) >>>
    0
  );
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32Bytes(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function inflateRawBytes(comp) {
  const ds = new DecompressionStream('deflate-raw');
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(comp));
      controller.close();
    },
  }).pipeThrough(ds);
  const reader = stream.getReader();
  const chunks = [];
  let totalLen = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value && value.length > 0) {
      chunks.push(value);
      totalLen += value.length;
    }
  }
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

async function sha256TextHex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function normalizeAuditText(raw) {
  return String(raw || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeWords(normalizedText) {
  if (!normalizedText) return [];
  return normalizedText.split(/[\s.,;:!?()"'[\]{}<>/\\|+=*_~`-]+/).filter(Boolean);
}

function buildWordShingles(tokens, size = 4) {
  const out = new Set();
  if (tokens.length === 0) return out;
  if (tokens.length <= size) {
    out.add(tokens.join(' '));
    return out;
  }
  for (let i = 0; i <= tokens.length - size; i++) {
    out.add(tokens.slice(i, i + size).join(' '));
  }
  return out;
}

function jaccardSet(a, b) {
  if (a.size === 0 || b.size === 0) return 0;
  let intersect = 0;
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of smaller) {
    if (larger.has(item)) intersect += 1;
  }
  const union = a.size + b.size - intersect;
  return union > 0 ? intersect / union : 0;
}

/**
 * Parses a ZIP buffer in pure Web Standards JS (safe for Deno Edge & Node 20+).
 * Unwraps a single shared outer directory if MANIFEST.json or CASES.jsonl sits inside it.
 */
export async function parseZipMembers(rawInput) {
  const raw = rawInput instanceof Uint8Array ? rawInput : new Uint8Array(rawInput);
  if (raw.length < 22) {
    throw new Error('Archive is smaller than minimum ZIP size (22 bytes)');
  }

  const minOff = Math.max(0, raw.length - 65557);
  let eocdOffset = -1;
  for (let pos = raw.length - 22; pos >= minOff; pos--) {
    if (readUInt32LE(raw, pos) === 0x06054b50) {
      const commentLen = readUInt16LE(raw, pos + 20);
      if (pos + 22 + commentLen === raw.length) {
        eocdOffset = pos;
        break;
      }
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP: End of Central Directory not found');
  }

  const totalEntries = readUInt16LE(raw, eocdOffset + 10);
  const cdSize = readUInt32LE(raw, eocdOffset + 12);
  const cdOffset = readUInt32LE(raw, eocdOffset + 16);

  if (totalEntries === 0 || totalEntries > MAX_AUDIT_MEMBERS || cdOffset + cdSize > eocdOffset) {
    throw new Error('ZIP member count or Central Directory outside bounds');
  }

  const decoder = new TextDecoder('utf-8', { fatal: false });
  let files = new Map();
  let totalExpanded = 0;
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > cdOffset + cdSize || readUInt32LE(raw, cursor) !== 0x02014b50) {
      throw new Error(`Corrupt ZIP Central Directory entry ${i}`);
    }

    const flags = readUInt16LE(raw, cursor + 8);
    const method = readUInt16LE(raw, cursor + 10);
    const expectedCrc = readUInt32LE(raw, cursor + 16);
    const compSize = readUInt32LE(raw, cursor + 20);
    const uncompSize = readUInt32LE(raw, cursor + 24);
    const nameLen = readUInt16LE(raw, cursor + 28);
    const extraLen = readUInt16LE(raw, cursor + 30);
    const commentLen = readUInt16LE(raw, cursor + 32);
    const localHeaderOff = readUInt32LE(raw, cursor + 42);

    if ((flags & 1) !== 0 || (method !== 0 && method !== 8)) {
      throw new Error(`Unsupported or encrypted ZIP entry encoding at index ${i}`);
    }

    const filename = decoder.decode(raw.subarray(cursor + 46, cursor + 46 + nameLen));
    const isDir = filename.endsWith('/');
    const cleanPath = isDir ? filename.slice(0, -1) : filename;
    cursor += 46 + nameLen + extraLen + commentLen;
    if (isDir) continue;

    totalExpanded += uncompSize;
    if (totalExpanded > MAX_AUDIT_EXPANDED_BYTES) {
      throw new Error('Expanded ZIP total exceeds 32 MiB safety ceiling');
    }

    if (localHeaderOff + 30 > cdOffset || readUInt32LE(raw, localHeaderOff) !== 0x04034b50) {
      throw new Error(`Corrupt Local File Header for ${cleanPath}`);
    }

    const lfhNameLen = readUInt16LE(raw, localHeaderOff + 26);
    const lfhExtraLen = readUInt16LE(raw, localHeaderOff + 28);
    const dataStart = localHeaderOff + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > cdOffset) {
      throw new Error(`Compressed entry out of bounds: ${cleanPath}`);
    }

    const compSlice = raw.subarray(dataStart, dataEnd);
    const data = method === 0 ? new Uint8Array(compSlice) : await inflateRawBytes(compSlice);
    if (data.length !== uncompSize || crc32Bytes(data) !== expectedCrc) {
      throw new Error(`Corrupt ZIP member checksum or length: ${cleanPath}`);
    }

    files.set(cleanPath, data);
  }

  // Unwrap single outer wrapper folder if present
  if (!files.has('CASES.jsonl') && !files.has('MANIFEST.json')) {
    const marker = Array.from(files.keys()).find(
      (k) => k.endsWith('/CASES.jsonl') || k.endsWith('/MANIFEST.json')
    );
    if (marker) {
      const prefix = marker.slice(0, marker.lastIndexOf('/') + 1);
      const keys = Array.from(files.keys());
      if (keys.every((k) => k.startsWith(prefix))) {
        const unwrapped = new Map();
        for (const [k, v] of files.entries()) {
          unwrapped.set(k.slice(prefix.length), v);
        }
        files = unwrapped;
      }
    }
  }

  return files;
}

function extractRecordFields(obj) {
  if (!obj || typeof obj !== 'object') {
    const rawStr = String(obj ?? '');
    return {
      cid: null,
      family: 'unspecified',
      domain: 'unspecified',
      language: 'unspecified',
      track: 'unspecified',
      difficulty: 'unspecified',
      promptText: rawStr,
      responseText: '',
    };
  }

  const pickString = (...keys) => {
    for (const k of keys) {
      const val = obj[k];
      if (typeof val === 'string' && val.trim()) return val.trim();
    }
    return '';
  };

  let promptText = pickString(
    'prompt',
    'request',
    'question',
    'query',
    'instruction',
    'input',
    'text'
  );
  if (!promptText && Array.isArray(obj.messages)) {
    const userMsg = obj.messages.find((m) => m && m.role === 'user');
    if (userMsg && typeof userMsg.content === 'string') promptText = userMsg.content.trim();
  }
  if (!promptText) {
    try {
      promptText = JSON.stringify(obj);
    } catch {
      promptText = '';
    }
  }

  let responseText = pickString(
    'response',
    'answer',
    'completion',
    'output',
    'ideal_answer',
    'reference_answer'
  );
  if (!responseText && Array.isArray(obj.messages)) {
    const asstMsg = obj.messages.find((m) => m && m.role === 'assistant');
    if (asstMsg && typeof asstMsg.content === 'string') responseText = asstMsg.content.trim();
  }

  return {
    cid: pickString('cid', 'case_id', 'id') || null,
    family: pickString('family', 'category') || 'unspecified',
    domain: pickString('domain', 'subject') || 'unspecified',
    language: pickString('language', 'lang') || 'unspecified',
    track: pickString('track') || 'unspecified',
    difficulty: pickString('difficulty', 'level') || 'unspecified',
    promptText,
    responseText,
  };
}

/**
 * Inspects a single .zip archive buffer and returns structural, diversity, and sample metrics.
 */
export async function inspectArchiveBytes(rawBytes, meta = {}, options = {}) {
  const sampleLimit = Math.min(Math.max(Number(options.sampleLimit ?? 3) || 3, 1), 10);
  const bytesLen = rawBytes?.length || 0;
  const decoder = new TextDecoder('utf-8', { fatal: false });

  let files;
  try {
    files = await parseZipMembers(rawBytes);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid ZIP archive',
      meta: {
        id: meta.id ?? null,
        corpus_seq: meta.corpus_seq ?? null,
        batch_id: meta.batch_id ?? null,
        original_filename: meta.original_filename ?? null,
        contributor_name: meta.contributor_name ?? null,
        contributor_email: meta.contributor_email ?? null,
        uploaded_by: meta.uploaded_by ?? null,
        file_size_bytes: meta.file_size_bytes ?? bytesLen,
        created_at: meta.created_at ?? null,
      },
      member_count: 0,
      member_names: [],
      has_v21_structure: false,
      record_count: 0,
      valid_record_count: 0,
      malformed_line_count: 0,
      avg_record_chars: 0,
      min_record_chars: 0,
      max_record_chars: 0,
      exact_duplicate_count: 0,
      unique_prefix_count: 0,
      vocabulary_ttr: 0,
      records: [],
      sample_records: [],
    };
  }

  const memberNames = Array.from(files.keys()).sort();
  const hasV21Structure =
    files.has('MANIFEST.json') &&
    files.has('CASES.jsonl') &&
    files.has('ROLE-CANDIDATES.jsonl') &&
    files.has('coverage.json');

  const parsedObjects = [];
  let malformedLineCount = 0;

  if (files.has('CASES.jsonl')) {
    const text = decoder.decode(files.get('CASES.jsonl')).replace(/^\uFEFF/, '');
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        parsedObjects.push(JSON.parse(trimmed));
      } catch {
        malformedLineCount += 1;
      }
    }
  } else {
    // Fallback: inspect any .jsonl or .json data files inside archive
    for (const name of memberNames) {
      if (name === 'MANIFEST.json' || name === 'coverage.json') continue;
      if (name.endsWith('.jsonl')) {
        const text = decoder.decode(files.get(name)).replace(/^\uFEFF/, '');
        for (const line of text.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            parsedObjects.push(JSON.parse(trimmed));
          } catch {
            malformedLineCount += 1;
          }
        }
      } else if (name.endsWith('.json')) {
        try {
          const parsed = JSON.parse(decoder.decode(files.get(name)).replace(/^\uFEFF/, ''));
          if (Array.isArray(parsed)) {
            parsedObjects.push(...parsed);
          } else if (parsed && typeof parsed === 'object') {
            parsedObjects.push(parsed);
          }
        } catch {
          malformedLineCount += 1;
        }
      }
    }
  }

  const records = [];
  const seenHashes = new Set();
  const prefixSet = new Set();
  const tokenSet = new Set();
  let totalTokens = 0;
  let exactDupCount = 0;
  let sumChars = 0;
  let minChars = Number.POSITIVE_INFINITY;
  let maxChars = 0;

  for (const obj of parsedObjects) {
    const f = extractRecordFields(obj);
    const combined = f.responseText ? `${f.promptText}\n${f.responseText}` : f.promptText;
    const charLen = combined.length;
    const normPrompt = normalizeAuditText(f.promptText);
    const normCombined = normalizeAuditText(combined);
    const normHash = await sha256TextHex(normCombined);
    const prefix48 = normPrompt.slice(0, 48);
    const tokens = tokenizeWords(normCombined);

    if (seenHashes.has(normHash)) exactDupCount += 1;
    seenHashes.add(normHash);
    if (prefix48) prefixSet.add(prefix48);

    totalTokens += tokens.length;
    for (const tok of tokens) tokenSet.add(tok);

    sumChars += charLen;
    if (charLen < minChars) minChars = charLen;
    if (charLen > maxChars) maxChars = charLen;

    records.push({
      cid: f.cid,
      family: f.family,
      domain: f.domain,
      language: f.language,
      track: f.track,
      difficulty: f.difficulty,
      char_len: charLen,
      prompt_len: f.promptText.length,
      response_len: f.responseText.length,
      norm_hash: normHash,
      prefix48,
      tokens,
      prompt_preview: f.promptText.slice(0, 220),
      response_preview: f.responseText.slice(0, 180),
      corpus_seq: meta.corpus_seq ?? null,
      original_filename: meta.original_filename ?? null,
    });
  }

  const recordCount = records.length;
  return {
    ok: true,
    error: null,
    meta: {
      id: meta.id ?? null,
      corpus_seq: meta.corpus_seq ?? null,
      batch_id: meta.batch_id ?? null,
      original_filename: meta.original_filename ?? null,
      contributor_name: meta.contributor_name ?? null,
      contributor_email: meta.contributor_email ?? null,
      uploaded_by: meta.uploaded_by ?? null,
      file_size_bytes: meta.file_size_bytes ?? bytesLen,
      created_at: meta.created_at ?? null,
    },
    member_count: memberNames.length,
    member_names: memberNames.slice(0, 30),
    has_v21_structure: hasV21Structure,
    record_count: recordCount + malformedLineCount,
    valid_record_count: recordCount,
    malformed_line_count: malformedLineCount,
    avg_record_chars: recordCount > 0 ? Math.round(sumChars / recordCount) : 0,
    min_record_chars: recordCount > 0 ? minChars : 0,
    max_record_chars: maxChars,
    exact_duplicate_count: exactDupCount,
    unique_prefix_count: prefixSet.size,
    vocabulary_ttr: totalTokens > 0 ? Number((tokenSet.size / totalTokens).toFixed(4)) : 0,
    records,
    sample_records: records.slice(0, sampleLimit).map((r) => ({
      corpus_seq: r.corpus_seq,
      original_filename: r.original_filename,
      cid: r.cid,
      family: r.family,
      domain: r.domain,
      language: r.language,
      char_len: r.char_len,
      prompt_preview: r.prompt_preview,
      response_preview: r.response_preview,
    })),
  };
}

export function summarizeArchiveGroup(inspectedArchives, options = {}) {
  const sampleLimit = Math.min(Math.max(Number(options.sampleLimit ?? 5) || 5, 1), 20);
  const validArchives = inspectedArchives.filter((a) => a.ok);
  const corruptArchives = inspectedArchives.filter((a) => !a.ok);
  const totalBytes = inspectedArchives.reduce(
    (sum, a) => sum + Number(a.meta?.file_size_bytes || 0),
    0
  );

  const allRecords = [];
  for (const arch of validArchives) {
    for (const r of arch.records) allRecords.push(r);
  }

  const totalRecords = allRecords.length;
  const seenHashes = new Set();
  const prefixCounts = new Map();
  const familyCounts = new Map();
  const languageCounts = new Map();
  const domainCounts = new Map();
  const vocab = new Set();
  let totalTokens = 0;
  let exactDuplicates = 0;
  let sumChars = 0;
  let minChars = Number.POSITIVE_INFINITY;
  let maxChars = 0;

  for (const r of allRecords) {
    if (seenHashes.has(r.norm_hash)) exactDuplicates += 1;
    seenHashes.add(r.norm_hash);
    if (r.prefix48) prefixCounts.set(r.prefix48, (prefixCounts.get(r.prefix48) || 0) + 1);
    familyCounts.set(r.family, (familyCounts.get(r.family) || 0) + 1);
    languageCounts.set(r.language, (languageCounts.get(r.language) || 0) + 1);
    domainCounts.set(r.domain, (domainCounts.get(r.domain) || 0) + 1);

    totalTokens += r.tokens.length;
    for (const tok of r.tokens) vocab.add(tok);

    sumChars += r.char_len;
    if (r.char_len < minChars) minChars = r.char_len;
    if (r.char_len > maxChars) maxChars = r.char_len;
  }

  const avgChars = totalRecords > 0 ? sumChars / totalRecords : 0;
  let varianceSum = 0;
  for (const r of allRecords) {
    const diff = r.char_len - avgChars;
    varianceSum += diff * diff;
  }
  const stdDevChars = totalRecords > 0 ? Math.sqrt(varianceSum / totalRecords) : 0;

  // Near-duplicate check via 4-word shingle Jaccard (>= 0.72) bounded to 400 records for speed
  const shingleWindow = allRecords.slice(0, 400).map((r) => buildWordShingles(r.tokens, 4));
  let nearDuplicates = 0;
  for (let i = 1; i < shingleWindow.length; i++) {
    const cur = shingleWindow[i];
    if (cur.size === 0) continue;
    for (let j = 0; j < i; j++) {
      if (allRecords[i].norm_hash === allRecords[j].norm_hash || jaccardSet(cur, shingleWindow[j]) >= 0.72) {
        nearDuplicates += 1;
        break;
      }
    }
  }

  const sortedPrefixes = Array.from(prefixCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([prefix, count]) => ({ prefix, count }));
  const topPrefixCount = sortedPrefixes.length > 0 ? sortedPrefixes[0].count : 0;

  const mapToSortedObj = (m) =>
    Object.fromEntries(Array.from(m.entries()).sort((a, b) => b[1] - a[1]));

  return {
    archives_inspected: inspectedArchives.length,
    valid_zip_count: validArchives.length,
    corrupt_zip_count: corruptArchives.length,
    v21_valid_rate:
      validArchives.length > 0
        ? Number(
            (validArchives.filter((a) => a.has_v21_structure).length / validArchives.length).toFixed(4)
          )
        : 0,
    total_bytes: totalBytes,
    avg_archive_bytes:
      inspectedArchives.length > 0 ? Math.round(totalBytes / inspectedArchives.length) : 0,
    total_records: totalRecords,
    malformed_lines_total: validArchives.reduce((s, a) => s + a.malformed_line_count, 0),
    avg_records_per_archive:
      validArchives.length > 0 ? Number((totalRecords / validArchives.length).toFixed(2)) : 0,
    avg_record_chars: Math.round(avgChars),
    min_record_chars: totalRecords > 0 ? minChars : 0,
    max_record_chars: maxChars,
    record_chars_stddev: Math.round(stdDevChars),
    exact_duplicate_count: exactDuplicates,
    exact_duplicate_rate: totalRecords > 0 ? Number((exactDuplicates / totalRecords).toFixed(4)) : 0,
    near_duplicate_sample_size: shingleWindow.length,
    near_duplicate_count: nearDuplicates,
    near_duplicate_rate:
      shingleWindow.length > 0 ? Number((nearDuplicates / shingleWindow.length).toFixed(4)) : 0,
    top_prefix_concentration:
      totalRecords > 0 ? Number((topPrefixCount / totalRecords).toFixed(4)) : 0,
    top_prefixes: sortedPrefixes,
    vocabulary_diversity_ttr: totalTokens > 0 ? Number((vocab.size / totalTokens).toFixed(4)) : 0,
    families: mapToSortedObj(familyCounts),
    languages: mapToSortedObj(languageCounts),
    domains: mapToSortedObj(domainCounts),
    record_hashes: seenHashes,
    sample_records: allRecords.slice(0, sampleLimit).map((r) => ({
      corpus_seq: r.corpus_seq,
      original_filename: r.original_filename,
      cid: r.cid,
      family: r.family,
      domain: r.domain,
      language: r.language,
      char_len: r.char_len,
      prompt_preview: r.prompt_preview,
      response_preview: r.response_preview,
    })),
  };
}

export function compareArchiveGroups(targetInspected, baselineInspected, options = {}) {
  const targetSummary = summarizeArchiveGroup(targetInspected, options);
  const baselineSummary = summarizeArchiveGroup(baselineInspected, options);

  let crossOverlapCount = 0;
  for (const arch of targetInspected) {
    if (!arch.ok) continue;
    for (const r of arch.records) {
      if (baselineSummary.record_hashes.has(r.norm_hash)) {
        crossOverlapCount += 1;
      }
    }
  }

  const ratio = (num, den) => (den > 0 ? Number((num / den).toFixed(3)) : null);
  const sizeBytesRatio = ratio(targetSummary.avg_archive_bytes, baselineSummary.avg_archive_bytes);
  const recordCountRatio = ratio(
    targetSummary.avg_records_per_archive,
    baselineSummary.avg_records_per_archive
  );
  const recordCharsRatio = ratio(targetSummary.avg_record_chars, baselineSummary.avg_record_chars);
  const ttrRatio = ratio(
    targetSummary.vocabulary_diversity_ttr,
    baselineSummary.vocabulary_diversity_ttr
  );

  const lengthCv =
    targetSummary.avg_record_chars > 0
      ? targetSummary.record_chars_stddev / targetSummary.avg_record_chars
      : 0;

  const signals = {
    high_exact_duplication: targetSummary.exact_duplicate_rate >= 0.15,
    high_near_duplication: targetSummary.near_duplicate_rate >= 0.25,
    template_prefix_repetition:
      targetSummary.total_records >= 5 && targetSummary.top_prefix_concentration >= 0.3,
    cross_overlap_with_baseline: crossOverlapCount > 0,
    size_or_length_inflation:
      (sizeBytesRatio !== null && sizeBytesRatio >= 1.6) ||
      (recordCharsRatio !== null && recordCharsRatio >= 1.6),
    low_vocabulary_diversity: ttrRatio !== null && ttrRatio <= 0.65,
    low_length_variance:
      targetSummary.total_records >= 10 &&
      targetSummary.avg_record_chars > 200 &&
      lengthCv < 0.08,
    malformed_or_non_v21:
      targetSummary.corrupt_zip_count > 0 ||
      (targetSummary.archives_inspected > 0 && targetSummary.v21_valid_rate < 1),
  };

  const findings = [];
  if (signals.high_exact_duplication) {
    findings.push(
      `High exact duplicate rate inside target archives (${(targetSummary.exact_duplicate_rate * 100).toFixed(1)}%).`
    );
  }
  if (signals.high_near_duplication) {
    findings.push(
      `High near-duplicate / paraphrased template rate (${(targetSummary.near_duplicate_rate * 100).toFixed(1)}% of sampled records share >=72% 4-gram overlap).`
    );
  }
  if (signals.template_prefix_repetition) {
    findings.push(
      `Repeated prompt template opening detected (${(targetSummary.top_prefix_concentration * 100).toFixed(1)}% share the top 48-char prefix).`
    );
  }
  if (signals.cross_overlap_with_baseline) {
    findings.push(
      `Found ${crossOverlapCount} target record(s) with exact normalized text identical to baseline archives.`
    );
  }
  if (signals.size_or_length_inflation) {
    findings.push(
      `Target archive/record size is substantially inflated vs. baseline (size ratio=${sizeBytesRatio ?? 'n/a'}x, record chars ratio=${recordCharsRatio ?? 'n/a'}x).`
    );
  }
  if (signals.low_vocabulary_diversity) {
    findings.push(
      `Vocabulary diversity (TTR ${targetSummary.vocabulary_diversity_ttr}) dropped significantly vs. baseline (${baselineSummary.vocabulary_diversity_ttr}).`
    );
  }
  if (signals.low_length_variance) {
    findings.push(
      `Record lengths show suspiciously low variance (CV=${lengthCv.toFixed(3)}), typical of templated generation.`
    );
  }
  if (signals.malformed_or_non_v21) {
    findings.push(
      `Structural anomalies detected (corrupt ZIPs=${targetSummary.corrupt_zip_count}, V21 valid rate=${(targetSummary.v21_valid_rate * 100).toFixed(1)}%).`
    );
  }

  const triggeredCount = Object.values(signals).filter(Boolean).length;
  let riskLevel = 'low';
  if (
    triggeredCount >= 3 ||
    targetSummary.near_duplicate_rate >= 0.35 ||
    targetSummary.exact_duplicate_rate >= 0.25
  ) {
    riskLevel = 'high';
  } else if (triggeredCount >= 1) {
    riskLevel = 'moderate';
  }

  if (findings.length === 0) {
    findings.push('No major augmentation, template-repetition, or structural anomalies detected vs. baseline.');
  }

  const stripHashes = (summary) => {
    const { record_hashes: _ignored, ...rest } = summary;
    return rest;
  };

  return {
    risk_level: riskLevel,
    triggered_signals_count: triggeredCount,
    signals,
    findings,
    baseline_summary: stripHashes(baselineSummary),
    target_summary: stripHashes(targetSummary),
    comparison: {
      avg_archive_bytes_ratio: sizeBytesRatio,
      avg_records_per_archive_ratio: recordCountRatio,
      avg_record_chars_ratio: recordCharsRatio,
      vocabulary_ttr_ratio: ttrRatio,
      exact_duplicate_rate_delta: Number(
        (targetSummary.exact_duplicate_rate - baselineSummary.exact_duplicate_rate).toFixed(4)
      ),
      near_duplicate_rate_delta: Number(
        (targetSummary.near_duplicate_rate - baselineSummary.near_duplicate_rate).toFixed(4)
      ),
      cross_exact_overlap_count: crossOverlapCount,
    },
    per_archive: targetInspected.map((a) => ({
      id: a.meta.id,
      corpus_seq: a.meta.corpus_seq,
      original_filename: a.meta.original_filename,
      file_size_bytes: a.meta.file_size_bytes,
      ok: a.ok,
      error: a.error,
      has_v21_structure: a.has_v21_structure,
      member_count: a.member_count,
      valid_record_count: a.valid_record_count,
      malformed_line_count: a.malformed_line_count,
      avg_record_chars: a.avg_record_chars,
      exact_duplicate_count: a.exact_duplicate_count,
      unique_prefix_count: a.unique_prefix_count,
      vocabulary_ttr: a.vocabulary_ttr,
    })),
    sample_comparison: {
      baseline_samples: baselineSummary.sample_records,
      target_samples: targetSummary.sample_records,
    },
  };
}
