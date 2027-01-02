// The address a request came from. A request that was passed on to the region of the database (near_database.ts)
// arrives from our own first stop, so that one writes the address down and seals it: the header of somebody else
// counts for nothing.
const HEADER = 'x-craftly-address';
const ADDRESS = /^[0-9a-f:.]{3,45}$/i;

/** null without a secret: then no address is passed on, and none that arrives is believed. */
async function sealOf(address: string): Promise<string | null> {
  const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!secret) return null;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(`craftly passed-on address v1:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const seal = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(address)));
  return Array.from(seal, (b) => b.toString(16).padStart(2, '0')).join('');
}

function arrivedFrom(headers: Headers): string | null {
  const address = (headers.get('cf-connecting-ip') ?? headers.get('x-forwarded-for')?.split(',')[0] ?? '').trim();
  return ADDRESS.test(address) ? address : null;
}

/** Writes the address of `from` into the headers of the request that is sent on. */
export async function passAddressOn(from: Headers, to: Headers): Promise<void> {
  const address = arrivedFrom(from);
  const seal = address && await sealOf(address);
  if (seal) to.set(HEADER, `${address} ${seal}`);
}

/** null when it is not known, as in a local test. */
export async function clientAddress(headers: Headers): Promise<string | null> {
  const [address, seal] = (headers.get(HEADER) ?? '').split(' ');
  if (seal && ADDRESS.test(address) && seal === await sealOf(address)) return address;
  return arrivedFrom(headers);
}
