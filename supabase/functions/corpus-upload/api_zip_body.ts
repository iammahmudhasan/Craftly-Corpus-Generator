import { type RouteContext } from './route_context.ts';
import { jsonResponse } from './upload_http.ts';
import { corpusSizeError, MAX_CORPUS_ZIP_BYTES } from './upload_size.ts';

/** Fields of a direct API ZIP upload, read and size-checked from the request body. */
export interface ApiZipBody {
  rawBytes: Uint8Array;
  originalFilename: string;
  datasetName: string;
  modelVersion: string;
}

const DRAIN_MAX_BYTES = 32 * 1024 * 1024;

/**
 * Reads and drops a body that is refused by its declared size. Answering before the body is
 * read makes the gateway replace the 413 with a bare 503, which scripts take as "try again".
 */
async function drainBody(req: Request): Promise<void> {
  const reader = req.body?.getReader();
  if (!reader) return;
  try {
    for (let read = 0; read <= DRAIN_MAX_BYTES; ) {
      const { done, value } = await reader.read();
      if (done) return;
      read += value.byteLength;
    }
    await reader.cancel();
  } catch {
    // The sender went away; the refusal stands.
  }
}

export async function readApiZipBody(ctx: RouteContext): Promise<ApiZipBody | Response> {
  const { req } = ctx;
  const contentType = (req.headers.get('Content-Type') || '').toLowerCase();
  let rawBytes: Uint8Array;
  let originalFilename = req.headers.get('X-Original-Filename')?.trim() || 'corpus.zip';
  let datasetName = req.headers.get('X-Dataset-Name')?.trim() || 'default-corpus';
  let modelVersion = req.headers.get('X-Model-Version')?.trim() || 'v1.0';

  if (contentType.includes('multipart/form-data')) {
    const form = await req.formData();
    const fileEntry = form.get('file');
    if (!(fileEntry instanceof File)) {
      return jsonResponse(
        { code: 'zip_body_required', error: 'Multipart upload must include a .zip file field.', training_authorized: false },
        400
      );
    }
    // Refused early; the size of the bytes is checked again below.
    const tooLarge = fileEntry.size > MAX_CORPUS_ZIP_BYTES ? corpusSizeError(fileEntry.size) : null;
    if (tooLarge) return jsonResponse(tooLarge.body, tooLarge.httpStatus);
    originalFilename = String(form.get('original_filename') || fileEntry.name || originalFilename);
    datasetName = String(form.get('dataset_name') || datasetName);
    modelVersion = String(form.get('model_version') || modelVersion);
    rawBytes = new Uint8Array(await fileEntry.arrayBuffer());
  } else if (
    contentType.includes('application/zip') ||
    contentType.includes('application/x-zip-compressed') ||
    contentType.includes('application/octet-stream') ||
    contentType === ''
  ) {
    const clHeader = Number(req.headers.get('Content-Length') || '0');
    // Refused early; the size of the bytes is checked again below.
    const tooLarge = clHeader > MAX_CORPUS_ZIP_BYTES ? corpusSizeError(clHeader) : null;
    if (tooLarge) {
      await drainBody(req);
      return jsonResponse(tooLarge.body, tooLarge.httpStatus);
    }
    rawBytes = new Uint8Array(await req.arrayBuffer());
  } else {
    return jsonResponse(
      { code: 'unsupported_media_type', error: 'Expected application/zip or multipart/form-data body.', training_authorized: false },
      415
    );
  }

  originalFilename = originalFilename.trim().slice(0, 180) || 'corpus.zip';
  datasetName = datasetName.trim().slice(0, 80) || 'default-corpus';
  modelVersion = modelVersion.trim().slice(0, 40) || 'v1.0';
  if (!originalFilename.toLowerCase().endsWith('.zip')) {
    return jsonResponse(
      { code: 'invalid_extension', error: 'Only .zip corpus archives are accepted.', training_authorized: false },
      400
    );
  }

  if (rawBytes.length === 0) {
    return jsonResponse(
      { code: 'zip_body_required', error: 'Send one nonempty application/zip archive.', training_authorized: false },
      400
    );
  }
  const sizeError = corpusSizeError(rawBytes.length);
  if (sizeError) return jsonResponse(sizeError.body, sizeError.httpStatus);
  return { rawBytes, originalFilename, datasetName, modelVersion };
}
