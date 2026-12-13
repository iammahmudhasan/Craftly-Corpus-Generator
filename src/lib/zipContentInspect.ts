export interface ZipContentFingerprint {
  contentSha256: string | null;
  v21BatchId: string | null;
  v21CaseIds: string[];
  v21CaseRawHashes: string[];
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

function crc32Bytes(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function readUInt16LE(b: Uint8Array, off: number): number {
  return b[off] | (b[off + 1] << 8);
}

function readUInt32LE(b: Uint8Array, off: number): number {
  return (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0;
}

async function sha256HexBytes(data: Uint8Array | string): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null;
  const bytes =
    typeof data === 'string'
      ? new TextEncoder().encode(data)
      : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function inflateRawBytes(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream unavailable');
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const stream = new DecompressionStream('deflate-raw');
  const readPromise = new Response(stream.readable).arrayBuffer();
  const writer = stream.writable.getWriter();
  const writePromise = (async () => {
    try {
      await writer.write(copy);
      await writer.close();
    } catch (err) {
      await writer.abort(err).catch(() => {});
      throw err;
    }
  })();
  const [, ab] = await Promise.all([writePromise, readPromise]);
  return new Uint8Array(ab);
}

/**
 * Extracts normalized non-directory entries from any standard ZIP archive (stored or deflate-raw).
 * Unwraps a shared outer folder when MANIFEST.json resides inside a single top folder.
 */
export async function extractNormalizedZipEntries(
  raw: Uint8Array,
  maxExpandedBytes: number = 64 << 20
): Promise<Map<string, Uint8Array> | null> {
  if (raw.length < 22) return null;

  const minOffset = Math.max(0, raw.length - 65557);
  let eocdOffset = -1;
  for (let pos = raw.length - 22; pos >= minOffset; pos--) {
    if (readUInt32LE(raw, pos) === 0x06054b50) {
      const commentLen = readUInt16LE(raw, pos + 20);
      if (pos + 22 + commentLen === raw.length) {
        eocdOffset = pos;
        break;
      }
    }
  }
  if (eocdOffset === -1) return null;

  const totalEntries = readUInt16LE(raw, eocdOffset + 10);
  const cdSize = readUInt32LE(raw, eocdOffset + 12);
  const cdOffset = readUInt32LE(raw, eocdOffset + 16);
  if (totalEntries === 0 || totalEntries > 4096 || cdOffset + cdSize > eocdOffset) {
    return null;
  }

  const decoder = new TextDecoder('utf-8', { fatal: true });
  let files = new Map<string, Uint8Array>();
  let totalExpanded = 0;
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > cdOffset + cdSize || readUInt32LE(raw, cursor) !== 0x02014b50) {
      return null;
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
      return null;
    }
    if (uncompSize > 8 << 20) return null;
    totalExpanded += uncompSize;
    if (totalExpanded > maxExpandedBytes) return null;

    const filename = decoder.decode(raw.subarray(cursor + 46, cursor + 46 + nameLen));
    const isDir = filename.endsWith('/');
    const cleanPath = (isDir ? filename.slice(0, -1) : filename).replace(/^\/+/, '');
    cursor += 46 + nameLen + extraLen + commentLen;

    if (isDir || !cleanPath) {
      continue;
    }

    const parts = cleanPath.split('/');
    if (parts.some((p) => p === '' || p === '.' || p === '..' || p.includes('\\'))) {
      return null;
    }

    if (localHeaderOff + 30 > cdOffset || readUInt32LE(raw, localHeaderOff) !== 0x04034b50) {
      return null;
    }
    const lfhNameLen = readUInt16LE(raw, localHeaderOff + 26);
    const lfhExtraLen = readUInt16LE(raw, localHeaderOff + 28);
    const dataStart = localHeaderOff + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > cdOffset) return null;

    const compSlice = raw.subarray(dataStart, dataEnd);
    const data = method === 0 ? new Uint8Array(compSlice) : await inflateRawBytes(compSlice);
    if (data.length !== uncompSize || crc32Bytes(data) !== expectedCrc) {
      return null;
    }

    files.set(cleanPath, data);
  }

  if (!files.has('MANIFEST.json') && !files.has('manifest.json')) {
    const candidates = Array.from(files.keys())
      .filter((k) => k.endsWith('/MANIFEST.json') || k.endsWith('/manifest.json'))
      .map((k) => k.slice(0, k.endsWith('/MANIFEST.json') ? -'MANIFEST.json'.length : -'manifest.json'.length));
    if (candidates.length === 1) {
      const prefix = candidates[0];
      const keys = Array.from(files.keys());
      if (keys.every((k) => k.startsWith(prefix))) {
        const unwrapped = new Map<string, Uint8Array>();
        for (const [k, v] of files.entries()) {
          unwrapped.set(k.slice(prefix.length), v);
        }
        files = unwrapped;
      }
    }
  }

  return files;
}

/**
 * Computes a deterministic canonical inner-content SHA-256 across all sorted non-directory
 * entries of a ZIP archive, plus V21 batch/case fingerprints when present.
 */
export async function inspectZipContentBytes(
  raw: Uint8Array,
  preExtracted?: Map<string, Uint8Array> | null
): Promise<ZipContentFingerprint> {
  const empty: ZipContentFingerprint = {
    contentSha256: null,
    v21BatchId: null,
    v21CaseIds: [],
    v21CaseRawHashes: [],
  };

  try {
    const members = preExtracted ?? (await extractNormalizedZipEntries(raw));
    if (!members || members.size === 0) {
      return empty;
    }

    const encoder = new TextEncoder();
    const sortedPaths = Array.from(members.keys()).sort();
    const chunks: Uint8Array[] = [];
    let totalLen = 0;

    for (const entryPath of sortedPaths) {
      const data = members.get(entryPath)!;
      const header = encoder.encode(`${entryPath}\0${data.byteLength}\0`);
      chunks.push(header, data);
      totalLen += header.byteLength + data.byteLength;
    }

    const combined = new Uint8Array(totalLen);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const contentSha256 = await sha256HexBytes(combined);

    let v21BatchId: string | null = null;
    const v21CaseIds: string[] = [];
    const v21CaseRawHashes: string[] = [];
    const textDecoder = new TextDecoder('utf-8', { fatal: false });

    const manifestBytes = members.get('manifest.json') ?? members.get('MANIFEST.json');
    if (manifestBytes) {
      try {
        const manifestText = textDecoder
          .decode(manifestBytes)
          .replace(/^\uFEFF/, '')
          .replace(/\r\n/g, '\n');
        const manifest = JSON.parse(manifestText) as Record<string, unknown>;
        if (typeof manifest.batch_id === 'string' && manifest.batch_id.trim()) {
          v21BatchId = manifest.batch_id.trim();
        }
      } catch {
        // Ignore malformed manifest JSON during client inspection
      }
    }

    const r12CasesBytes = members.get('cases.jsonl');
    if (r12CasesBytes) {
      try {
        const casesText = textDecoder
          .decode(r12CasesBytes)
          .replace(/^\uFEFF/, '')
          .replace(/\r\n/g, '\n');
        const lines = casesText.split('\n').filter((l) => l.trim().length > 0);
        for (const line of lines) {
          const c = JSON.parse(line) as Record<string, unknown>;
          const cid = typeof c.case_id === 'string' ? c.case_id.trim() : '';
          if (cid) v21CaseIds.push(cid);
          const msgs = Array.isArray(c.messages)
            ? (c.messages as { role?: string; content?: string; tool_calls?: unknown; reasoning_content?: string }[])
            : [];
          const exhibits = Array.isArray(c.exhibits) ? (c.exhibits as Record<string, unknown>[]) : [];
          const exHashes: string[] = [];
          for (const ex of exhibits) {
            const exPath = String(ex.path || '');
            const exBytes = members.get(exPath);
            if (exBytes) {
              const exSha = await sha256HexBytes(exBytes);
              if (exSha) exHashes.push(exSha);
            }
          }
          exHashes.sort();
          const rawSha = await sha256HexBytes(
            JSON.stringify([
              c.task ?? null,
              msgs.map((m) =>
                typeof m.reasoning_content === 'string' && m.reasoning_content
                  ? [m.role ?? null, m.content ?? '', m.tool_calls ?? null, m.reasoning_content]
                  : [m.role ?? null, m.content ?? '', m.tool_calls ?? null]
              ),
              exHashes,
              c.answer ?? null,
            ])
          );
          if (rawSha) v21CaseRawHashes.push(rawSha);
        }
      } catch {
        // Fallback silently; validateR12ArchiveBytes reports exact defect details
      }
    }

    const casesBytes = members.get('CASES.jsonl');
    if (casesBytes) {
      try {
        const casesText = textDecoder
          .decode(casesBytes)
          .replace(/^\uFEFF/, '')
          .replace(/\r\n/g, '\n');
        const lines = casesText.split('\n').filter((l) => l.trim().length > 0);
        for (const line of lines) {
          const c = JSON.parse(line) as Record<string, unknown>;
          if (typeof c.id === 'string' && c.id.trim()) {
            v21CaseIds.push(c.id.trim());
          }
          const msgs = Array.isArray(c.messages)
            ? (c.messages as { role?: string; content?: string }[])
            : [];
          if (msgs.length > 0) {
            const visible =
              msgs[msgs.length - 1]?.role === 'assistant' ? msgs.slice(0, -1) : msgs;
            const exhibits = Array.isArray(c.exhibits)
              ? (c.exhibits as Record<string, unknown>[])
              : [];
            const docs: unknown[][] = [];
            let exhibitsValid = true;
            for (const ex of exhibits) {
              const exPath = String(ex.path || '');
              const exBytes = members.get(exPath);
              if (!exBytes) {
                exhibitsValid = false;
                break;
              }
              const exSha = await sha256HexBytes(exBytes);
              if (!exSha) {
                exhibitsValid = false;
                break;
              }
              docs.push([
                ex.id,
                exSha,
                ex.authority ?? null,
                ex.first_visible_turn ?? null,
                ex.title ?? null,
                ex.kind ?? null,
              ]);
            }
            if (exhibitsValid) {
              docs.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
              const rawSha = await sha256HexBytes(
                JSON.stringify([visible.map((m) => [m.role, m.content]), docs])
              );
              if (rawSha) {
                v21CaseRawHashes.push(rawSha);
              }
            }
          }
        }
      } catch {
        // Ignore non-V21 CASES.jsonl parse failures; contentSha256 still protects the archive
      }
    }

    return {
      contentSha256,
      v21BatchId,
      v21CaseIds: Array.from(new Set(v21CaseIds)),
      v21CaseRawHashes: Array.from(new Set(v21CaseRawHashes)),
    };
  } catch {
    return empty;
  }
}
