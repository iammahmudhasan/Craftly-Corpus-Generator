import { supabase, supabaseUrl } from '../../../lib/supabase';

interface FileLink {
  id: string;
  url: string;
}

const LINK_FRESH_MS = 13 * 60_000;
const GATHER_MS = 25;

async function call(action: 'upload' | 'open', body: Record<string, unknown>): Promise<FileLink[]> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Your session has expired. Sign in again.');
  const res = await fetch(`${supabaseUrl}/functions/v1/chat-files?action=${action}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => {
    throw new Error('No connection.');
  });
  const answer = (await res.json().catch(() => ({}))) as { files?: FileLink[]; error?: string };
  if (!res.ok || !answer.files) throw new Error(answer.error || `The server answered ${res.status}.`);
  return answer.files;
}

export const uploadLinks = (unitKey: string, sizes: number[]) => call('upload', { unit_key: unitKey, sizes });

const links = new Map<string, { url: Promise<string>; at: number }>();
let gathering: Map<string, { done: (url: string) => void; fail: (err: Error) => void }> | null = null;

/** A download link. Files asked for together, such as the photos on the screen, are one request. */
export function openLink(id: string): Promise<string> {
  const have = links.get(id);
  if (have && Date.now() - have.at < LINK_FRESH_MS) return have.url;
  const url = new Promise<string>((done, fail) => {
    if (!gathering) {
      const batch = (gathering = new Map());
      setTimeout(() => {
        gathering = null;
        const ids = [...batch.keys()];
        for (let i = 0; i < ids.length; i += 50) {
          const some = ids.slice(i, i + 50);
          call('open', { ids: some }).then(
            (files) => {
              const found = new Map(files.map((f) => [f.id, f.url]));
              for (const one of some) {
                const link = found.get(one);
                if (link) batch.get(one).done(link);
                else batch.get(one).fail(new Error('This file is no longer here.'));
              }
            },
            (err: Error) => some.forEach((one) => batch.get(one).fail(err))
          );
        }
      }, GATHER_MS);
    }
    gathering.set(id, { done, fail });
  });
  links.set(id, { url, at: Date.now() });
  url.catch(() => links.delete(id));
  return url;
}
export const forgetLink = (id: string) => void links.delete(id);

/** Sends the locked file to its place, with progress. */
function putOnce(url: string, sealed: Blob, onSent: (bytes: number) => void, signal: AbortSignal): Promise<number> {
  return new Promise((done, fail) => {
    const xhr = new XMLHttpRequest();
    const stop = () => xhr.abort();
    signal.addEventListener('abort', stop);
    xhr.open('PUT', url);
    xhr.upload.onprogress = (e) => onSent(e.loaded);
    xhr.onload = () => done(xhr.status);
    xhr.onerror = () => done(0);
    xhr.onabort = () => fail(new DOMException('Stopped', 'AbortError'));
    xhr.onloadend = () => signal.removeEventListener('abort', stop);
    xhr.send(sealed);
  });
}

export async function putFile(url: string, sealed: Blob, onSent: (bytes: number) => void, signal: AbortSignal): Promise<void> {
  for (let turn = 0; ; turn++) {
    signal.throwIfAborted();
    const status = await putOnce(url, sealed, onSent, signal);
    if (status >= 200 && status < 300) return;
    onSent(0);
    // A lost connection or a busy server is tried again; a refusal is not.
    if (turn === 3 || (status >= 400 && status < 500 && status !== 429)) throw new Error('The file could not be sent. Check your connection.');
    await new Promise((r) => setTimeout(r, 1_000 * 2 ** turn));
  }
}
