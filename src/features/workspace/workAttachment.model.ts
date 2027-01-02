/**
 * What a member may attach to their work (docs/decisions/0083). Whoever checks the work opens these files on their own
 * computer, so nothing is taken that runs by itself. The same list is the insert policy and the bucket setting of the
 * `work_attachment_types` migration; a check compares them.
 */
const PLAIN = 'application/octet-stream';
const OFFICE = 'application/vnd.openxmlformats-officedocument';

/** With a type of their own: the formats a browser shows without running anything. The rest is stored as plain bytes. */
const SHOWN: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif',
  mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg',
  docx: `${OFFICE}.wordprocessingml.document`, xlsx: `${OFFICE}.spreadsheetml.sheet`, pptx: `${OFFICE}.presentationml.presentation`,
  txt: 'text/plain', csv: 'text/csv', zip: 'application/zip',
};
const AS_BYTES = [
  'odt', 'ods', 'odp', 'rtf', 'epub', 'md', 'log', 'tsv', 'json', 'jsonl', 'ndjson', 'yaml', 'yml', 'toml', 'ini', 'srt', 'vtt', 'tex',
  'bmp', 'tif', 'tiff', 'avif', 'psd', 'ai', 'eps', 'fig', 'sketch', 'xd', 'stl', 'step', 'stp', 'obj', 'glb', '3mf', 'dxf', 'dwg',
  'py', 'ipynb', 'ts', 'tsx', 'jsx', 'css', 'scss', 'sql', 'java', 'kt', 'swift', 'dart', 'go', 'rs', 'c', 'h', 'cpp', 'hpp', 'cs', 'rb', 'ino', 'r', 'm', 'patch', 'diff',
  'gz', 'tar', 'tgz', '7z', 'rar', 'parquet',
];

export const WORK_ATTACHMENT_TYPES: Readonly<Record<string, string>> = { ...Object.fromEntries(AS_BYTES.map((e) => [e, PLAIN])), ...SHOWN };

const extensionOf = (name: string): string => /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? '';

/** null: this file may be attached. */
export function workAttachmentRefusal(name: string): string | null {
  if (Object.hasOwn(WORK_ATTACHMENT_TYPES, extensionOf(name))) return null;
  return `"${name}" cannot be attached. Send a PDF, a picture, a video, a Word, Excel or PowerPoint file, text or code. Put anything else in a ZIP.`;
}

/** Never what the browser says: that follows from the computer of the member. */
export const workAttachmentMime = (name: string): string => WORK_ATTACHMENT_TYPES[extensionOf(name)] ?? PLAIN;

/** Sanitizes attachment filenames before constructing storage object paths. A long name keeps its ending. */
export function sanitizeWorkAttachmentFilename(name: string): string {
  const cleaned = String(name || 'attachment')
    .replace(/[/\\]+/g, '_')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const end = /\.[A-Za-z0-9]{1,10}$/.exec(cleaned)?.[0] ?? '';
  return cleaned.slice(0, cleaned.length - end.length).slice(0, 120 - end.length) + end || 'attachment';
}

/** Builds a user/task-scoped storage object path for work attachments. */
export const buildWorkAttachmentStoragePath = (userId: string, taskId: string, filename: string): string => `${userId}/${taskId}/${sanitizeWorkAttachmentFilename(filename)}`;

/** The name a download gets. The member wrote it, so it must not turn "report.pdf" into a program on the way. */
export function workAttachmentDownloadName(storagePath: string, name: string): string {
  const end = extensionOf(storagePath);
  return extensionOf(name) === end ? name : `${name.replace(/\.[^.]*$/, '') || 'attachment'}${end ? `.${end}` : '.txt'}`;
}
