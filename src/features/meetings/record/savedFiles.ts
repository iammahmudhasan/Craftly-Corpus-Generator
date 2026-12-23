import { FOLDER } from './record.types';

const KEEP_MS = 24 * 3_600_000;

/** Every person has a folder of their own on a device that several people use. */
async function folder(user: string): Promise<FileSystemDirectoryHandle> {
  return (await (await navigator.storage.getDirectory()).getDirectoryHandle(FOLDER, { create: true })).getDirectoryHandle(user, { create: true });
}

/** Hands a finished recording to the downloads of this device. The browser copies it from the disk, not through memory. */
export async function download(user: string, name: string): Promise<void> {
  const file = await (await (await folder(user)).getFileHandle(name)).getFile();
  const url = URL.createObjectURL(new File([file], name, { type: 'video/mp4' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name.replace('.part.mp4', '.mp4');
  document.body.append(a);
  a.click();
  a.remove();
  // A large file is still being copied for a while.
  window.setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
}

export const removeSaved = async (user: string, name: string): Promise<void> => (await folder(user)).removeEntry(name);

/** Our own copy of a recording that was downloaded goes after a day. What is not finished yet stays. */
export async function sweepSaved(user: string): Promise<{ unfinished: boolean }> {
  const dir = await folder(user);
  let unfinished = false;
  for await (const [name, handle] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemFileHandle]> }).entries()) {
    if (name.endsWith('.part.mp4')) unfinished = true;
    else if (Date.now() - (await handle.getFile()).lastModified > KEEP_MS) await dir.removeEntry(name);
  }
  return { unfinished };
}
