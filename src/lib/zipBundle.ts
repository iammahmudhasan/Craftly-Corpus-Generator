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

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipBundleEntry {
  name: string;
  bytes: Uint8Array;
}

/**
 * Bundles already-compressed corpus ZIPs into a single standard STORE (method 0) ZIP Blob
 * with UTF-8 filename flags and IEEE 802.3 CRC-32 checksums.
 */
export function buildStoreZipBlob(entries: ZipBundleEntry[]): Blob {
  if (entries.length > 0xffff) {
    throw new Error('Cannot bundle more than 65,535 entries in a standard ZIP archive.');
  }

  const encoder = new TextEncoder();
  const parts: BlobPart[] = [];
  const centralDirParts: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  let centralDirSize = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = entry.bytes;
    const checksum = crc32(data);
    const size = data.byteLength;

    if (offset + 30 + nameBytes.length + size > 0xffffffff) {
      throw new Error('Combined archive exceeds the 4 GiB standard ZIP limit.');
    }

    // Local File Header (30 bytes + filename)
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lfhView = new DataView(lfh.buffer);
    lfhView.setUint32(0, 0x04034b50, true); // signature
    lfhView.setUint16(4, 20, true); // version needed (2.0)
    lfhView.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lfhView.setUint16(8, 0, true); // compression method: 0 (STORE)
    lfhView.setUint16(10, 0, true); // mod time
    lfhView.setUint16(12, 0, true); // mod date
    lfhView.setUint32(14, checksum, true);
    lfhView.setUint32(18, size, true);
    lfhView.setUint32(22, size, true);
    lfhView.setUint16(26, nameBytes.length, true);
    lfhView.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    // Central Directory Header (46 bytes + filename)
    const cd = new Uint8Array(46 + nameBytes.length);
    const cdView = new DataView(cd.buffer);
    cdView.setUint32(0, 0x02014b50, true);
    cdView.setUint16(4, 20, true); // version made by
    cdView.setUint16(6, 20, true); // version needed
    cdView.setUint16(8, 0x0800, true); // UTF-8 filename flag
    cdView.setUint16(10, 0, true); // STORE
    cdView.setUint16(12, 0, true);
    cdView.setUint16(14, 0, true);
    cdView.setUint32(16, checksum, true);
    cdView.setUint32(20, size, true);
    cdView.setUint32(24, size, true);
    cdView.setUint16(28, nameBytes.length, true);
    cdView.setUint16(30, 0, true);
    cdView.setUint16(32, 0, true);
    cdView.setUint16(34, 0, true);
    cdView.setUint16(36, 0, true);
    cdView.setUint32(38, 0, true);
    cdView.setUint32(42, offset, true);
    cd.set(nameBytes, 46);

    parts.push(new Uint8Array(lfh), new Uint8Array(data));
    centralDirParts.push(cd);

    offset += lfh.byteLength + size;
    centralDirSize += cd.byteLength;
  }

  for (const cd of centralDirParts) {
    parts.push(cd);
  }

  // End of Central Directory (22 bytes)
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(4, 0, true);
  eocdView.setUint16(6, 0, true);
  eocdView.setUint16(8, entries.length, true);
  eocdView.setUint16(10, entries.length, true);
  eocdView.setUint32(12, centralDirSize, true);
  eocdView.setUint32(16, offset, true);
  eocdView.setUint16(20, 0, true);
  parts.push(eocd);

  return new Blob(parts, { type: 'application/zip' });
}

async function tryDeflateRawBytes(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream !== 'function' || data.byteLength === 0) return null;
  try {
    const cs = new CompressionStream('deflate-raw');
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    // Start draining cs.readable BEFORE writing to cs.writable so large/incompressible
    // entries never deadlock on Web Streams internal backpressure buffers.
    const readPromise = new Response(cs.readable).arrayBuffer();
    const writer = cs.writable.getWriter();
    const writePromise = (async () => {
      try {
        await writer.write(copy);
        await writer.close();
      } catch (err) {
        await writer.abort(err).catch(() => {});
        throw err;
      }
    })();
    const [, outBuf] = await Promise.all([writePromise, readPromise]);
    const compressed = new Uint8Array(outBuf);
    return compressed.byteLength < data.byteLength ? compressed : null;
  } catch {
    return null;
  }
}

/**
 * Builds a deterministic compressed (or stored when smaller) ZIP archive buffer.
 */
export async function buildDeflatedZipBytes(entries: ZipBundleEntry[]): Promise<Uint8Array<ArrayBuffer>> {
  if (entries.length > 0xffff) {
    throw new Error('Cannot bundle more than 65,535 entries in a standard ZIP archive.');
  }
  const encoder = new TextEncoder();
  const prepared = await Promise.all(
    entries.map(async (entry) => ({
      nameBytes: encoder.encode(entry.name),
      raw: entry.bytes,
      deflated: await tryDeflateRawBytes(entry.bytes),
    }))
  );
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const { nameBytes, raw, deflated } of prepared) {
    const method = deflated ? 8 : 0;
    const payload = deflated ?? raw;
    const checksum = crc32(raw);

    const lfh = new Uint8Array(30 + nameBytes.length);
    const lfhView = new DataView(lfh.buffer);
    lfhView.setUint32(0, 0x04034b50, true);
    lfhView.setUint16(4, 20, true);
    lfhView.setUint16(6, 0x0800, true);
    lfhView.setUint16(8, method, true);
    lfhView.setUint32(14, checksum, true);
    lfhView.setUint32(18, payload.byteLength, true);
    lfhView.setUint32(22, raw.byteLength, true);
    lfhView.setUint16(26, nameBytes.length, true);
    lfh.set(nameBytes, 30);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cdView = new DataView(cd.buffer);
    cdView.setUint32(0, 0x02014b50, true);
    cdView.setUint16(4, 20, true);
    cdView.setUint16(6, 20, true);
    cdView.setUint16(8, 0x0800, true);
    cdView.setUint16(10, method, true);
    cdView.setUint32(16, checksum, true);
    cdView.setUint32(20, payload.byteLength, true);
    cdView.setUint32(24, raw.byteLength, true);
    cdView.setUint16(28, nameBytes.length, true);
    cdView.setUint32(42, offset, true);
    cd.set(nameBytes, 46);

    localParts.push(lfh, payload);
    cdParts.push(cd);
    offset += lfh.byteLength + payload.byteLength;
  }

  const cdSize = cdParts.reduce((s, p) => s + p.byteLength, 0);
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(8, entries.length, true);
  eocdView.setUint16(10, entries.length, true);
  eocdView.setUint32(12, cdSize, true);
  eocdView.setUint32(16, offset, true);

  const out = new Uint8Array(offset + cdSize + eocd.byteLength);
  let pos = 0;
  for (const part of localParts) {
    out.set(part, pos);
    pos += part.byteLength;
  }
  for (const part of cdParts) {
    out.set(part, pos);
    pos += part.byteLength;
  }
  out.set(eocd, pos);
  return out;
}
