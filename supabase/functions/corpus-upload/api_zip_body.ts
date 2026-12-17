import { type RouteContext } from './route_context.ts';
import { jsonResponse } from './upload_http.ts';

/** Fields of a direct API ZIP upload, read and size-checked from the request body. */
export interface ApiZipBody {
  rawBytes: Uint8Array;
  originalFilename: string;
  datasetName: string;
  modelVersion: string;
}

export async function readApiZipBody(ctx: RouteContext): Promise<ApiZipBody | Response> {
  const { req, maxUploadBytes } = ctx;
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
    if (fileEntry.size > maxUploadBytes) {
      return jsonResponse(
        { code: 'upload_too_large', error: `Archive exceeds ${maxUploadBytes} bytes limit.`, training_authorized: false },
        413
      );
    }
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
    if (clHeader > maxUploadBytes) {
      return jsonResponse(
        { code: 'upload_too_large', error: `Archive exceeds ${maxUploadBytes} bytes limit.`, training_authorized: false },
        413
      );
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
  if (rawBytes.length > maxUploadBytes) {
    return jsonResponse(
      { code: 'upload_too_large', error: `Archive exceeds ${maxUploadBytes} bytes limit.`, training_authorized: false },
      413
    );
  }
  return { rawBytes, originalFilename, datasetName, modelVersion };
}
