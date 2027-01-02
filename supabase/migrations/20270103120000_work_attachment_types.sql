-- What may be attached to work (docs/decisions/0083): nothing that runs by itself on the computer of whoever checks it.
-- The list is WORK_ATTACHMENT_TYPES in src/features/workspace/workAttachment.model.ts. Safe to run twice.
SET lock_timeout = '3s';

-- HTML, SVG and scripts have no type here, so even a link to one shows nothing in a browser.
UPDATE storage.buckets SET allowed_mime_types = ARRAY[
  'application/octet-stream',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/zip',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/wav',
  'image/gif',
  'image/heic',
  'image/heif',
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/csv',
  'text/plain',
  'video/mp4',
  'video/quicktime',
  'video/webm'
] WHERE id = 'work-attachments';

DROP POLICY IF EXISTS "Users upload own work attachments" ON storage.objects;
CREATE POLICY "Users upload own work attachments" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'work-attachments'
    AND name !~ '(^|/)\.\.(/|$)'
    AND lower((storage.foldername(name))[1]) = lower((SELECT auth.uid())::TEXT)
    AND name ~* '\.(pdf|png|jpg|jpeg|gif|webp|heic|heif|mp4|mov|webm|mp3|m4a|wav|ogg|docx|xlsx|pptx|txt|csv|zip|odt|ods|odp|rtf|epub|md|log|tsv|json|jsonl|ndjson|yaml|yml|toml|ini|srt|vtt|tex|bmp|tif|tiff|avif|psd|ai|eps|fig|sketch|xd|stl|step|stp|obj|glb|3mf|dxf|dwg|py|ipynb|ts|tsx|jsx|css|scss|sql|java|kt|swift|dart|go|rs|c|h|cpp|hpp|cs|rb|ino|r|m|patch|diff|gz|tar|tgz|7z|rar|parquet)$'
  );
RESET lock_timeout;
