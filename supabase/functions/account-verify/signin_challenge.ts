/**
 * The question a passkey signs when nobody is signed in yet (docs/decisions/0076). There is no member to store it
 * with, and storing one for every visitor would let anybody fill the table. So it carries its own time and the
 * server's seal: 16 random bytes, 8 bytes of time, 32 bytes of HMAC.
 */
const LASTS_MS = 5 * 60_000;
const SEAL_AT = 24;
type Bytes = Uint8Array<ArrayBuffer>;

const sealed = (rpId: string, head: Bytes): Bytes => {
  const site = new TextEncoder().encode(rpId);
  const out = new Uint8Array(site.length + 1 + head.length);
  out.set(site);
  out.set(head, site.length + 1);
  return out;
};

/** Made from a secret the function has anyway, for this one purpose. */
async function sealKey(secret: string): Promise<CryptoKey> {
  return await crypto.subtle.importKey('raw', new TextEncoder().encode(`craftly passkey sign-in v1:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function newChallenge(secret: string, rpId: string, now = Date.now()): Promise<Bytes> {
  const out = new Uint8Array(SEAL_AT + 32);
  crypto.getRandomValues(out.subarray(0, 16));
  new DataView(out.buffer).setBigUint64(16, BigInt(now));
  out.set(new Uint8Array(await crypto.subtle.sign('HMAC', await sealKey(secret), sealed(rpId, out.slice(0, SEAL_AT)))), SEAL_AT);
  return out;
}

/** When the server made this challenge for this site; null when it did not, or too long ago. */
export async function challengeTime(secret: string, rpId: string, challenge: Bytes, now = Date.now()): Promise<number | null> {
  if (challenge.length !== SEAL_AT + 32) return null;
  if (!(await crypto.subtle.verify('HMAC', await sealKey(secret), challenge.slice(SEAL_AT), sealed(rpId, challenge.slice(0, SEAL_AT))))) return null;
  const at = Number(new DataView(challenge.buffer, challenge.byteOffset).getBigUint64(16));
  return at <= now && now - at <= LASTS_MS ? at : null;
}
